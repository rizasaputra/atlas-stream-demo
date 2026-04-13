# Design Document: Risk Analysis

## Overview

Adds a "Risk Analysis" mode to the vehicle-map-tracker. When active, clicking the map queries `GET /api/breaches/nearby?lat=X&lng=Y` for geofence breaches within 1 km and the last 1 hour. Results appear as blue markers on the map and in a sortable table in the right panel.

This feature **replaces** the existing "Breach Alerts" section. The old breach polling mechanism (`pollBreaches`, `breachPollInterval`, `renderBreachAlerts`) is removed entirely — breaches are now fetched on-demand by clicking the map in risk analysis mode.

### Key Design Decisions

- **Replace, not extend**: The existing breach alerts section (polling all breaches every 10s) is removed. The new risk analysis mode provides location-specific breach data on demand, which is more useful for fleet operators.
- **MongoDB `$geoNear` aggregation**: Uses the aggregation pipeline `$geoNear` stage (requires a `2dsphere` index) to find nearby breaches and compute distance in one query. This requires breach documents to have a GeoJSON `location` field.
- **GeoJSON `location` field on breach documents**: The existing breach records have flat `latitude`/`longitude` fields. The stream processor pipeline (already configured in setup.md Section 6) writes a `location: { type: "Point", coordinates: [lng, lat] }` field. The `2dsphere` index (setup.md Section 5) is already created on this field. No migration needed.
- **Mutual exclusivity via state variable**: A single `riskAnalysisActive` boolean controls mode. Activating it clears `activeVehicleId` and vice versa. Simple and avoids complex state machines.
- **Breach markers as a MapLibre source/layer**: Uses a GeoJSON source + circle layer for breach markers instead of DOM markers. This is more performant for potentially many points and allows easy bulk removal by clearing the source data.
- **No polling**: Breach data is fetched only when the user clicks the map. No intervals, no background requests.

## Architecture

```mermaid
graph LR
    subgraph Browser
        A[app.js] --> B[Risk Analysis Toggle]
        A --> C[Map Click Handler]
        C -->|lat, lng| D[GET /api/breaches/nearby]
        D --> E[Breach Markers on Map]
        D --> F[Breach Location Table]
    end

    subgraph Node.js Backend
        G[Express Server]
        G --> H[GET /api/breaches/nearby]
        H -->|$geoNear aggregation| I[geofence_breaches collection]
    end

    C -->|fetch| G
```

### Event Flow

1. User clicks the "Risk Analysis" toggle button in the table panel.
2. `riskAnalysisActive` is set to `true`. Any active vehicle selection is cleared. Vehicle marker click handlers are disabled.
3. User clicks a point on the map.
4. Frontend sends `GET /api/breaches/nearby?lat={lat}&lng={lng}` to the backend.
5. Backend runs a `$geoNear` aggregation on `geofence_breaches` with `maxDistance: 1000` (meters) and a `windowEnd` filter for the last 1 hour.
6. Backend returns matching breaches with `vehicleId`, `windowEnd`, `latitude`, `longitude`, and `distance` (meters).
7. Frontend clears any previous breach markers and table rows.
8. Frontend adds new breach markers to the map (blue circles, `#006EFF`) and populates the breach location table sorted by distance ascending.
9. If the user clicks another point, steps 4–8 repeat.
10. If the user deactivates risk analysis mode, breach markers are removed, the table is cleared, and vehicle interactions are re-enabled.

## Components and Interfaces

### Files Changed

| File | Changes |
|------|---------|
| `server.js` | Add `GET /api/breaches/nearby` endpoint; keep existing `GET /api/breaches` (used by stream processor verification) |
| `public/app.js` | Remove `pollBreaches()`, `renderBreachAlerts()`, `breachPollInterval`. Add risk analysis toggle state, map click handler branch, `fetchNearbyBreaches()`, `renderBreachMarkers()`, `renderBreachTable()`, `clearBreachResults()` |
| `public/index.html` | Replace "Breach Alerts" `<h2>` with risk analysis toggle button + breach location table markup |
| `public/style.css` | Add risk analysis button styles, breach table styles, active state indicator |
| `setup.md` | Add note about `2dsphere` index requirement (already documented in Section 5) |

### New API Endpoint

**`GET /api/breaches/nearby?lat={lat}&lng={lng}`**

Returns breach records within 1 km of the given coordinates, with `windowEnd` within the last 1 hour, sorted by distance ascending.

Query parameters:
- `lat` (required): Latitude of the click point
- `lng` (required): Longitude of the click point

Response:
```json
{
  "breaches": [
    {
      "vehicleId": "V-001",
      "windowEnd": "2025-01-15T10:31:00.000Z",
      "latitude": -6.2510,
      "longitude": 106.8120,
      "distance": 342.5
    }
  ]
}
```

If no breaches match:
```json
{
  "breaches": []
}
```

If `lat` or `lng` is missing:
```json
{ "error": "lat and lng query parameters are required" }
```
(HTTP 400)

### Backend Component

**Nearby Breaches Query** (added to `server.js`)

Uses MongoDB `$geoNear` aggregation stage which requires the `2dsphere` index on the `location` field.

```javascript
app.get("/api/breaches/nearby", async (req, res) => {
  try {
    const lat = parseFloat(req.query.lat);
    const lng = parseFloat(req.query.lng);
    if (isNaN(lat) || isNaN(lng)) {
      return res.status(400).json({ error: "lat and lng query parameters are required" });
    }

    const db = mongoClient.db(process.env.MONGODB_DATABASE || "vehicle_tracker");
    const collection = db.collection("geofence_breaches");
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    const breaches = await collection.aggregate([
      {
        $geoNear: {
          near: { type: "Point", coordinates: [lng, lat] },
          distanceField: "distance",
          maxDistance: 1000,
          spherical: true,
          query: { windowEnd: { $gte: oneHourAgo } }
        }
      },
      { $sort: { distance: 1 } },
      {
        $project: {
          _id: 0,
          vehicleId: 1,
          windowEnd: 1,
          latitude: { $arrayElemAt: ["$location.coordinates", 1] },
          longitude: { $arrayElemAt: ["$location.coordinates", 0] },
          distance: { $round: ["$distance", 1] }
        }
      }
    ]).toArray();

    res.json({ breaches });
  } catch (err) {
    console.error("Failed to fetch nearby breaches:", err.message);
    res.status(500).json({ error: "Failed to fetch nearby breaches" });
  }
});
```

Key details:
- `$geoNear` must be the first stage in the aggregation pipeline.
- `near` uses GeoJSON Point format: `[longitude, latitude]` (GeoJSON order).
- `maxDistance: 1000` is in meters (when using GeoJSON).
- `distanceField: "distance"` adds the computed distance to each result document.
- `query` filter restricts to breaches with `windowEnd` in the last hour.
- The `$project` stage extracts lat/lng from the GeoJSON `location.coordinates` array for the frontend.

### Frontend Components

**State Variables** (replace breach polling vars)

```javascript
// Remove these:
// let breachPollInterval = null;

// Add these:
let riskAnalysisActive = false;
let breachMarkers = [];  // track DOM markers for cleanup (if using DOM markers)
```

**Risk Analysis Toggle**

A button in the table panel that toggles `riskAnalysisActive`. When activated:
1. Set `riskAnalysisActive = true`.
2. If `activeVehicleId` is set, deactivate it (remove `.active` class from marker and table row, set `activeVehicleId = null`).
3. Update button appearance to show active state.

When deactivated:
1. Set `riskAnalysisActive = false`.
2. Call `clearBreachResults()` to remove markers and clear the table.
3. Update button appearance.

**Map Click Handler Update**

The existing map click handler currently checks `if (!activeVehicleId || animating) return;` before doing route calculation. Add a branch before that:

```javascript
map.on("click", async (e) => {
  // Risk analysis mode: query nearby breaches
  if (riskAnalysisActive) {
    await fetchNearbyBreaches(e.lngLat.lat, e.lngLat.lng);
    return;
  }

  // Existing route calculation logic
  if (!activeVehicleId || animating) return;
  // ... existing code ...
});
```

**Vehicle Marker Click Handler Update**

When a vehicle marker is clicked, if `riskAnalysisActive` is true, deactivate risk analysis mode first:

```javascript
el.addEventListener("click", (e) => {
  e.stopPropagation();
  if (animating) return;

  // Deactivate risk analysis if active
  if (riskAnalysisActive) {
    deactivateRiskAnalysis();
  }

  // ... existing vehicle selection logic ...
});
```

**`fetchNearbyBreaches(lat, lng)`**

```javascript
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
```

**`renderBreachMarkers(breaches)`**

Uses a MapLibre GeoJSON source + circle layer for breach points:

1. On first call, add a `breach-points` GeoJSON source and a `breach-circles` circle layer (color `#006EFF`, radius 7).
2. On subsequent calls, update the source data with the new breach coordinates.
3. This approach allows clearing all markers by setting the source data to an empty FeatureCollection.

```javascript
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
```

**`renderBreachTable(breaches)`**

Populates the breach location table in the panel. Replaces the old `renderBreachAlerts` function.

```javascript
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
```

**`clearBreachResults()`**

```javascript
function clearBreachResults() {
  // Clear map markers
  const source = map.getSource("breach-points");
  if (source) {
    source.setData({ type: "FeatureCollection", features: [] });
  }
  // Clear table
  const container = document.getElementById("breach-alerts");
  container.innerHTML = "";
}
```

**Removed Code**

The following are removed from `app.js`:
- `breachPollInterval` variable
- `pollBreaches()` function
- `renderBreachAlerts()` function
- `pollBreaches()` call on page load
- `pollBreaches()` call in start tracking handler
- `setInterval(pollBreaches, 10000)` in start tracking handler
- `clearInterval(breachPollInterval)` in stop tracking handler

### HTML Changes

Replace the "Breach Alerts" section in `index.html`:

**Before:**
```html
<h2>Breach Alerts</h2>
<div id="breach-alerts"></div>
```

**After:**
```html
<div class="risk-analysis-controls">
  <button id="btn-risk-analysis">⚠ Risk Analysis</button>
</div>
<h2 id="breach-heading">Nearby Breaches</h2>
<div id="breach-alerts"></div>
```

The `#breach-alerts` div is reused as the container for the new breach location table.

### CSS Changes

Add styles for the risk analysis toggle button and breach table:

```css
/* Risk Analysis toggle */
.risk-analysis-controls {
  margin-top: 16px;
  margin-bottom: 8px;
}

#btn-risk-analysis {
  width: 100%;
  padding: 8px 12px;
  border: 2px solid #006EFF;
  border-radius: 4px;
  background: transparent;
  color: #006EFF;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.2s, color 0.2s;
}

#btn-risk-analysis.active {
  background: #006EFF;
  color: #FFFFFF;
}

/* Breach location table */
#breach-table {
  width: 100%;
  border-collapse: collapse;
}

#breach-table thead th {
  background: #006EFF;
  color: #FFFFFF;
  padding: 6px 8px;
  text-align: left;
  font-weight: 600;
  font-size: 0.8rem;
}

#breach-table tbody tr {
  background: #E3FCF7;
  color: #001E2B;
}

#breach-table tbody td {
  padding: 6px 8px;
  border-bottom: 1px solid #FFFFFF;
  font-size: 0.8rem;
}
```

## Data Models

### Breach Record (`geofence_breaches` collection)

The existing breach documents already have a GeoJSON `location` field (written by Stream Processor 2, as configured in setup.md Section 6):

```json
{
  "_id": "ObjectId(...)",
  "vehicleId": "V-001",
  "windowStart": "2025-01-15T10:30:00.000Z",
  "windowEnd": "2025-01-15T10:31:00.000Z",
  "location": {
    "type": "Point",
    "coordinates": [106.8120, -6.2510]
  }
}
```

The `2dsphere` index on `location` (created in setup.md Section 5) enables the `$geoNear` query.

### Nearby Breach Response Shape

```json
{
  "vehicleId": "V-001",
  "windowEnd": "2025-01-15T10:31:00.000Z",
  "latitude": -6.2510,
  "longitude": 106.8120,
  "distance": 342.5
}
```

`distance` is in meters, rounded to 1 decimal place, computed by MongoDB's `$geoNear` stage.

## Error Handling

| Scenario | Handling |
|----------|----------|
| `GET /api/breaches/nearby` missing lat/lng | Return 400 with error message |
| `GET /api/breaches/nearby` query fails | Return 500 with error message; frontend logs to console |
| No `2dsphere` index exists | `$geoNear` will fail — must be created manually in Atlas (see setup.md Section 5) |
| No breaches within 1 km / 1 hour | Return `{ "breaches": [] }`; frontend shows "No breaches found within 1 km" |
| Breach record missing `location` field | `$geoNear` skips documents without the indexed field — they are excluded automatically |
| Frontend fetch fails | `console.error`, no retry (user can click again) |

## Testing Strategy

Per the project's development principles, this demo uses **manual testing only** — no automated tests.

Property-based testing is not applicable for this feature: the project explicitly opts out of automated testing ("No testing — YOLO mode"), and the feature consists of a MongoDB geospatial query endpoint, UI toggle state management, and map marker rendering — none of which involve pure functions or data transformations suitable for PBT.

**Manual test scenarios:**

1. **Toggle activation**: Click "Risk Analysis" button → verify it shows active state (`#006EFF` filled background), and any selected vehicle is deselected.
2. **Toggle deactivation**: Click the button again → verify breach markers are removed from map and table is cleared.
3. **Mutual exclusivity**: While risk analysis is active, click a vehicle marker → verify risk analysis deactivates and vehicle becomes selected. While a vehicle is selected, click risk analysis → verify vehicle is deselected.
4. **Map click — breaches found**: With risk analysis active, click near a known breach location → verify blue markers appear on map and table shows vehicle ID, time (HH:MM), and distance sorted ascending.
5. **Map click — no breaches**: Click in an area with no breaches → verify table shows "No breaches found within 1 km" and no markers appear.
6. **Subsequent clicks**: Click a second location → verify previous markers are removed and new results replace the table.
7. **Distance accuracy**: Verify the distance values in the table are reasonable (compare with map scale).
8. **Time filter**: Verify only breaches from the last hour appear (insert a breach with `windowEnd` > 1 hour ago and confirm it's excluded).
9. **Missing lat/lng**: Call `GET /api/breaches/nearby` without parameters → verify 400 response.
10. **Styling**: Verify breach table rows use `#E3FCF7` background and `#001E2B` text. Verify breach markers are `#006EFF` with white stroke.
