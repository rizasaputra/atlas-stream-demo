(async function () {
  // Fetch config from backend
  const configRes = await fetch("/api/config");
  const { apiKey, region } = await configRes.json();

  // Map center
  const CENTER = { lng: 106.80362, lat: -6.24469 };

  // Initialize MapLibre GL map
  const map = new maplibregl.Map({
    container: "map",
    style: `https://maps.geo.${region}.amazonaws.com/v2/styles/Standard/descriptor?key=${apiKey}`,
    center: [CENTER.lng, CENTER.lat],
    zoom: 15,
  });

  // Geofence: ~500m square offset in degrees
  const LAT_OFFSET = 500 / 111320;
  const LNG_OFFSET = 500 / (111320 * Math.cos(CENTER.lat * Math.PI / 180));

  const geofenceBounds = [
    [CENTER.lng - LNG_OFFSET, CENTER.lat - LAT_OFFSET], // SW
    [CENTER.lng + LNG_OFFSET, CENTER.lat - LAT_OFFSET], // SE
    [CENTER.lng + LNG_OFFSET, CENTER.lat + LAT_OFFSET], // NE
    [CENTER.lng - LNG_OFFSET, CENTER.lat + LAT_OFFSET], // NW
    [CENTER.lng - LNG_OFFSET, CENTER.lat - LAT_OFFSET], // close polygon
  ];

  // Vehicle icon files
  const vehicleIcons = ["/icons/car1.png", "/icons/car2.png", "/icons/car3.png"];

  // Vehicles
  const vehicles = [
    { id: "V-001", lng: 106.8026, lat: -6.2437, marker: null, icon: vehicleIcons[0] },
    { id: "V-002", lng: 106.8046, lat: -6.2457, marker: null, icon: vehicleIcons[1] },
    { id: "V-003", lng: 106.8036, lat: -6.2430, marker: null, icon: vehicleIcons[2] },
  ];

  let activeVehicleId = null;
  let animating = false;

  // --- Helper functions ---

  function haversineDistance(coord1, coord2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const [lng1, lat1] = coord1;
    const [lng2, lat2] = coord2;
    const R = 6371000; // Earth radius in meters
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function animateAlongRoute(vehicle, geometry) {
    // Calculate cumulative distances along the route
    const distances = [0];
    for (let i = 1; i < geometry.length; i++) {
      distances.push(distances[i - 1] + haversineDistance(geometry[i - 1], geometry[i]));
    }
    const totalDistance = distances[distances.length - 1];
    const duration = (totalDistance / 500) * 1000; // ~1s per 500m

    animating = true;
    const startTime = performance.now();

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1); // progress 0→1
      const targetDist = t * totalDistance;

      // Find the segment we're on
      let segIndex = 0;
      for (let i = 1; i < distances.length; i++) {
        if (distances[i] >= targetDist) {
          segIndex = i - 1;
          break;
        }
        if (i === distances.length - 1) segIndex = i - 1;
      }

      const segStart = distances[segIndex];
      const segEnd = distances[segIndex + 1];
      const segLen = segEnd - segStart;
      const segT = segLen > 0 ? (targetDist - segStart) / segLen : 0;

      const lng = geometry[segIndex][0] + segT * (geometry[segIndex + 1][0] - geometry[segIndex][0]);
      const lat = geometry[segIndex][1] + segT * (geometry[segIndex + 1][1] - geometry[segIndex][1]);

      vehicle.marker.setLngLat([lng, lat]);
      vehicle.lng = lng;
      vehicle.lat = lat;

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        // Animation complete — snap to final point
        const [fLng, fLat] = geometry[geometry.length - 1];
        vehicle.marker.setLngLat([fLng, fLat]);
        vehicle.lng = fLng;
        vehicle.lat = fLat;
        animating = false;

        // Clear route line
        const src = map.getSource("route");
        if (src) {
          src.setData({ type: "Feature", geometry: { type: "LineString", coordinates: [] } });
        }
      }
    }

    requestAnimationFrame(frame);
  }

  // On map load: add geofence + markers + table rows
  map.on("load", () => {
    // --- Geofence layers ---
    map.addSource("geofence", {
      type: "geojson",
      data: {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [geofenceBounds],
        },
      },
    });

    map.addLayer({
      id: "geofence-fill",
      type: "fill",
      source: "geofence",
      paint: {
        "fill-color": "#00ED64",
        "fill-opacity": 0.15,
      },
    });

    map.addLayer({
      id: "geofence-line",
      type: "line",
      source: "geofence",
      paint: {
        "line-color": "#00ED64",
        "line-width": 2,
      },
    });

    // --- Route source/layer (empty initially) ---
    map.addSource("route", {
      type: "geojson",
      data: { type: "Feature", geometry: { type: "LineString", coordinates: [] } },
    });

    map.addLayer({
      id: "route-line",
      type: "line",
      source: "route",
      paint: {
        "line-color": "#00D2FF",
        "line-width": 3,
      },
    });

    // --- Vehicle markers ---
    vehicles.forEach((v) => {
      // Create marker element with car icon
      const el = document.createElement("div");
      el.className = "vehicle-marker";
      const img = document.createElement("img");
      img.src = v.icon;
      img.alt = v.id;
      el.appendChild(img);

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([v.lng, v.lat])
        .addTo(map);

      // --- Marker click handler (Task 6.1) ---
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (animating) return;

        // Deactivate risk analysis if active
        if (riskAnalysisActive) {
          riskAnalysisActive = false;
          clearBreachResults();
          document.getElementById("btn-risk-analysis").classList.remove("active");
        }

        if (activeVehicleId === v.id) {
          // Deactivate current
          el.classList.remove("active");
          const row = document.querySelector(`tr[data-vehicle-id="${v.id}"]`);
          if (row) row.classList.remove("active");
          activeVehicleId = null;
        } else {
          // Deactivate previous if any
          if (activeVehicleId) {
            const prev = vehicles.find((veh) => veh.id === activeVehicleId);
            if (prev) {
              prev.marker.getElement().classList.remove("active");
              const prevRow = document.querySelector(`tr[data-vehicle-id="${prev.id}"]`);
              if (prevRow) prevRow.classList.remove("active");
            }
          }
          // Activate this one
          activeVehicleId = v.id;
          el.classList.add("active");
          const row = document.querySelector(`tr[data-vehicle-id="${v.id}"]`);
          if (row) row.classList.add("active");
        }
      });

      v.marker = marker;
    });

    // --- Map click handler for route calculation ---
    map.on("click", async (e) => {
      // Risk analysis mode: query nearby breaches
      if (riskAnalysisActive) {
        fetchNearbyBreaches(e.lngLat.lat, e.lngLat.lng);
        return;
      }

      if (!activeVehicleId || animating) return;

      const vehicle = vehicles.find((v) => v.id === activeVehicleId);
      if (!vehicle) return;

      try {
        const res = await fetch("/api/route", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin: [vehicle.lng, vehicle.lat],
            destination: [e.lngLat.lng, e.lngLat.lat],
          }),
        });

        const { geometry } = await res.json();
        if (!geometry || geometry.length < 2) return;

        // Draw route line
        map.getSource("route").setData({
          type: "Feature",
          geometry: { type: "LineString", coordinates: geometry },
        });

        // Animate vehicle along route (Task 6.3)
        animateAlongRoute(vehicle, geometry);
      } catch (err) {
        console.error("Route calculation failed:", err);
      }
    });
  });

  // --- Tracking controls ---
  const btnStart = document.getElementById("btn-start");
  const btnStop = document.getElementById("btn-stop");
  const vehicleFilter = document.getElementById("vehicle-filter");
  let sendInterval = null;
  let pollInterval = null;
  let lastVehiclesData = null; // cache for re-render on filter change

  vehicleFilter.addEventListener("change", () => {
    if (lastVehiclesData) renderPositionTable(lastVehiclesData);
  });

  // Load initial data on page load
  pollPositions();

  async function sendPositions() {
    try {
      const payload = vehicles.map(v => ({
        vehicleId: v.id,
        latitude: v.lat,
        longitude: v.lng,
      }));
      await fetch("/api/tracking/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vehicles: payload }),
      });
    } catch (err) {
      console.error("Failed to send positions:", err);
    }
  }

  async function pollPositions() {
    try {
      const res = await fetch("/api/positions");
      const data = await res.json();
      lastVehiclesData = data.vehicles;
      renderPositionTable(data.vehicles);
    } catch (err) {
      console.error("Failed to poll positions:", err);
    }
  }

  function renderPositionTable(vehiclesData) {
    const tbody = document.querySelector("#vehicle-table tbody");
    tbody.innerHTML = "";

    if (!vehiclesData || Object.keys(vehiclesData).length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:12px;">No tracking data yet</td></tr>';
      return;
    }

    const selected = vehicleFilter.value;
    const records = vehiclesData[selected] || [];

    if (records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:12px;">No data for ' + selected + '</td></tr>';
      return;
    }

    records.forEach((rec, i) => {
      const tr = document.createElement("tr");
      tr.style.background = i % 2 === 0 ? "#001E2B" : "#023430";

      const ts = new Date(rec.timestamp);
      const time = ts.toTimeString().slice(0, 8);

      tr.innerHTML =
        `<td>${time}</td>` +
        `<td>${rec.latitude.toFixed(4)}</td>` +
        `<td>${rec.longitude.toFixed(4)}</td>` +
        `<td>${rec.engineTemp.toFixed(1)}°C</td>`;
      tbody.appendChild(tr);
    });
  }

  btnStart.addEventListener("click", async () => {
    await fetch("/api/tracking/start", { method: "POST" });
    sendPositions();
    pollPositions();
    sendInterval = setInterval(sendPositions, 5000);
    pollInterval = setInterval(pollPositions, 5000);
    btnStart.disabled = true;
    btnStop.disabled = false;
  });

  btnStop.addEventListener("click", async () => {
    await fetch("/api/tracking/stop", { method: "POST" });
    clearInterval(sendInterval);
    clearInterval(pollInterval);
    sendInterval = null;
    pollInterval = null;
    btnStart.disabled = false;
    btnStop.disabled = true;
  });

  // --- Risk Analysis ---
  let riskAnalysisActive = false;
  const btnRiskAnalysis = document.getElementById("btn-risk-analysis");

  btnRiskAnalysis.addEventListener("click", () => {
    if (!riskAnalysisActive) {
      // Activate risk analysis
      riskAnalysisActive = true;
      btnRiskAnalysis.classList.add("active");

      // Deactivate any active vehicle
      if (activeVehicleId) {
        const prev = vehicles.find((v) => v.id === activeVehicleId);
        if (prev) {
          prev.marker.getElement().classList.remove("active");
          const prevRow = document.querySelector(`tr[data-vehicle-id="${prev.id}"]`);
          if (prevRow) prevRow.classList.remove("active");
        }
        activeVehicleId = null;
      }
    } else {
      // Deactivate risk analysis
      riskAnalysisActive = false;
      clearBreachResults();
      btnRiskAnalysis.classList.remove("active");
    }
  });

  async function fetchNearbyBreaches(lat, lng) {
    try {
      const res = await fetch(`/api/breaches/nearby?lat=${lat}&lng=${lng}`);
      const data = await res.json();
      renderBreachMarkers(data.breaches);
      renderBreachTable(data.breaches);
    } catch (err) {
      console.error("Failed to fetch nearby breaches:", err);
    }
  }

  function renderBreachMarkers(breaches) {
    const geojson = {
      type: "FeatureCollection",
      features: breaches.map(b => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [b.longitude, b.latitude] },
        properties: { vehicleId: b.vehicleId, distance: b.distance }
      }))
    };

    const source = map.getSource("breach-points");
    if (source) {
      source.setData(geojson);
    } else {
      map.addSource("breach-points", { type: "geojson", data: geojson });
      map.addLayer({
        id: "breach-circles",
        type: "circle",
        source: "breach-points",
        paint: {
          "circle-radius": 7,
          "circle-color": "#006EFF",
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 2
        }
      });
    }
  }

  function renderBreachTable(breaches) {
    const container = document.getElementById("breach-alerts");
    container.innerHTML = "";

    if (!breaches || breaches.length === 0) {
      container.innerHTML = '<div class="breach-empty">No breaches found within 1 km</div>';
      return;
    }

    const table = document.createElement("table");
    table.id = "breach-table";
    table.innerHTML = `
      <thead><tr><th>Vehicle</th><th>Time</th><th>Distance</th></tr></thead>
      <tbody></tbody>`;
    const tbody = table.querySelector("tbody");

    breaches.forEach(b => {
      const tr = document.createElement("tr");
      const time = new Date(b.windowEnd).toTimeString().slice(0, 5);
      tr.innerHTML = `<td>${b.vehicleId}</td><td>${time}</td><td>${Math.round(b.distance)} m</td>`;
      tbody.appendChild(tr);
    });

    container.appendChild(table);
  }

  function clearBreachResults() {
    const source = map.getSource("breach-points");
    if (source) {
      source.setData({ type: "FeatureCollection", features: [] });
    }
    document.getElementById("breach-alerts").innerHTML = "";
  }
})();
