# Design Document: Vehicle Map Tracker

## Overview

A single-page web application that displays an interactive map with vehicle markers, a geofence boundary, and a vehicle data table. The frontend is a plain HTML/CSS/JS page (no framework) that uses MapLibre GL JS with Amazon Location Service for map rendering and route calculation. A Node.js backend proxies route calculation requests to Amazon Location's `CalculateRoutes` API.

The page is split into two panels: a 70% map panel on the left and a 30% table panel on the right. Users can click a vehicle marker to select it, then click anywhere on the map to animate that vehicle along a calculated route to the destination.

### Key Design Decisions

- **No frontend framework**: Plain HTML + vanilla JS keeps the demo simple and dependency-light.
- **MapLibre GL JS via CDN**: The standard rendering engine for Amazon Location maps, loaded from CDN to avoid build tooling.
- **Backend route proxy**: Route calculation uses AWS SDK credentials, so the Node.js backend handles `CalculateRoutes` calls and returns geometry to the frontend. This avoids exposing AWS credentials in the browser.
- **`requestAnimationFrame` for animation**: Smooth vehicle movement along route geometry using the browser's native animation loop, with timing based on route distance (~1s per 500m).

## Architecture

```mermaid
graph LR
    subgraph Browser
        A[index.html] --> B[MapLibre GL JS]
        A --> C[Vehicle Table]
        A --> D[Animation Loop]
        B --> E[Amazon Location Map Tiles]
    end

    subgraph Node.js Backend
        F[Express Server]
        F --> G[Static File Serving]
        F --> H[POST /api/route]
    end

    H --> I[Amazon Location CalculateRoutes API]
    A -- fetch /api/route --> F
    G -- serves --> A
```

### Request Flow

1. Browser loads `index.html` from the Express static server.
2. MapLibre GL JS initializes the map using an Amazon Location API key for tile authentication.
3. User clicks a vehicle marker → JS sets it as `activeVehicle`.
4. User clicks a map point → JS sends `POST /api/route` with origin/destination coordinates.
5. Backend calls `CalculateRoutes` via `@aws-sdk/client-geo-routes` and returns the route geometry.
6. Frontend draws the route line on the map and animates the vehicle marker along the geometry points using `requestAnimationFrame`.
7. During animation, the vehicle marker moves smoothly along the route.

## Components and Interfaces

### Frontend Files

| File | Purpose |
|------|---------|
| `public/index.html` | Main page structure, script/style includes |
| `public/style.css` | Layout (70/30 split), color palette, table styling |
| `public/app.js` | Map initialization, vehicle markers, click handlers, animation logic, table updates |

### Backend Files

| File | Purpose |
|------|---------|
| `server.js` | Express server: static file serving, `/api/config` (serves API key + region to frontend), `/api/route` endpoint |

### API Interface

**`POST /api/route`**

Request body:
```json
{
  "origin": [longitude, latitude],
  "destination": [longitude, latitude]
}
```

Response body:
```json
{
  "geometry": [[lng, lat], [lng, lat], ...]
}
```

The backend extracts the route leg geometry from the `CalculateRoutes` response and returns it as a flat array of coordinate pairs.

### Frontend Components (Logical)

**Map Initialization**
- Creates a `maplibregl.Map` centered at `[106.80362, -6.24469]` (note: MapLibre uses `[lng, lat]` order).
- Uses Amazon Location map style URL authenticated via API key fetched from `GET /api/config` (no secrets in frontend code).
- Sets zoom level to ~15 to make the 1km×1km geofence fully visible.

**Geofence Layer**
- A GeoJSON polygon source added to the map on load.
- The square is computed by offsetting ~500m in each cardinal direction from the center point using approximate degree conversions at the given latitude.
- Rendered as a fill layer (`#00ED64` with ~0.15 opacity) and a line layer (`#00ED64` stroke).

**Vehicle Markers**
- 3 `maplibregl.Marker` instances, each with a custom car icon element and a label.
- Initial positions are hardcoded within the geofence boundary.
- Click handler on each marker toggles `activeVehicle` state.
- Active marker gets a visual highlight (e.g., CSS class with a colored border or scale transform).

**Route Display**
- A GeoJSON line source + layer that gets updated when a new route is calculated.
- Styled with a visible color (e.g., `#00D2FF`) and moderate line width.

**Animation Engine**
- On route received, calculates total route distance from the geometry points.
- Animation duration = `(totalDistanceMeters / 500) * 1000` ms.
- Uses `requestAnimationFrame` to interpolate the marker position along the geometry over time.
- At each frame, updates the marker's `setLngLat()`.
- On completion, the marker stays at the final position.

**Vehicle Table**
- A simple HTML `<table>` in the right panel.
- 3 rows (one per vehicle), column: Vehicle ID.
- Row for the active vehicle gets highlighted with `#00ED64` background.

### Color Usage

| Element | Color | Source |
|---------|-------|--------|
| Table panel background | `#001E2B` | Primary |
| Table text | `#FFFFFF` | Primary |
| Geofence stroke & fill | `#00ED64` | Primary |
| Active vehicle table row highlight | `#00ED64` | Primary |
| Active vehicle marker highlight | `#00ED64` | Primary |
| Route line | `#00D2FF` | Accent |
| Page background | `#023430` | Primary |

## Data Models

### Vehicle (Frontend State)

```javascript
const vehicles = [
  { id: "V-001", lng: 106.8026, lat: -6.2437, marker: null },
  { id: "V-002", lng: 106.8046, lat: -6.2457, marker: null },
  { id: "V-003", lng: 106.8036, lat: -6.2430, marker: null }
];

let activeVehicleId = null; // "V-001" | "V-002" | "V-003" | null
```

### Geofence (Computed Constants)

```javascript
const CENTER = { lng: 106.80362, lat: -6.24469 };
// ~500m offset in degrees at this latitude
const LAT_OFFSET = 500 / 111320;           // ~0.00449°
const LNG_OFFSET = 500 / (111320 * Math.cos(CENTER.lat * Math.PI / 180)); // ~0.00451°

const geofenceBounds = [
  [CENTER.lng - LNG_OFFSET, CENTER.lat - LAT_OFFSET], // SW
  [CENTER.lng + LNG_OFFSET, CENTER.lat - LAT_OFFSET], // SE
  [CENTER.lng + LNG_OFFSET, CENTER.lat + LAT_OFFSET], // NE
  [CENTER.lng - LNG_OFFSET, CENTER.lat + LAT_OFFSET], // NW
  [CENTER.lng - LNG_OFFSET, CENTER.lat - LAT_OFFSET]  // close polygon
];
```

### Route Calculation (Backend)

```javascript
// CalculateRoutes input
{
  Origin: [longitude, latitude],
  Destination: [longitude, latitude],
  TravelMode: "Car"
}

// Extracted from response: Legs[0].Geometry.LineString → [[lng, lat], ...]
```

## Error Handling

| Scenario | Handling |
|----------|----------|
| Route calculation API fails | Show a brief console error; do not move the vehicle. Optionally display a transient toast/alert. |
| Map tiles fail to load | MapLibre shows its default error state. No custom handling needed for a demo. |
| Click on map with no active vehicle | Ignored (no-op), per requirement 2.4. |
| Animation already in progress | Either ignore new clicks or cancel current animation and start new route. Simplest approach: ignore clicks during animation. |
| Invalid coordinates from API | Unlikely with Amazon Location, but guard with a basic array-length check before animating. |

## Testing Strategy

Per the project's development principles, this demo uses **manual testing only** — no automated tests.

**Manual test scenarios:**

1. Page loads with map centered correctly, geofence visible, 3 vehicle markers inside the fence, table showing all 3 vehicles.
2. Click a vehicle → it highlights on map and in table. Click again → deselects.
3. Click a different vehicle while one is active → previous deselects, new one activates.
4. With active vehicle, click a map point → route line appears, vehicle animates along it, table updates in real time.
5. Click map with no active vehicle → nothing happens.
6. After animation completes, vehicle stays at destination, table shows final coordinates.

Property-based testing is not applicable for this feature: the project explicitly opts out of automated testing ("No testing — we run YOLO mode"), and the feature is primarily UI rendering and interaction with external AWS services, neither of which are suitable for PBT.
