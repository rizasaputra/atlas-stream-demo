# Implementation Plan: Vehicle Map Tracker

## Overview

Build a single-page vehicle tracking demo with a 70/30 map-table layout. The map uses Amazon Location via MapLibre GL JS, displays a geofence and 3 vehicle markers, and supports click-to-route animation. A Node.js/Express backend proxies route calculation requests to Amazon Location's CalculateRoutes API.

## Tasks

- [x] 1. 🔧 MANUAL — Set up Amazon Location resources and AWS credentials
  - Create an Amazon Location API key for map tile authentication
  - Note the map style ARN and API key for use in frontend code
  - Configure AWS credentials (e.g., `~/.aws/credentials` or environment variables) with permissions for `geo-routes:CalculateRoutes`
  - The coding agent will use placeholder values that you replace with real ones
  - _Requirements: 1.3, 2.3_

- [x] 2. Initialize project and backend server
  - [x] 2.1 Create `package.json` with Express and `@aws-sdk/client-geo-routes` dependencies
    - Initialize with `npm init` style config
    - Add `"dev": "node server.js"` script
    - _Requirements: 1.1_

  - [x] 2.2 Create `server.js` with Express static serving and route proxy endpoint
    - Serve static files from `public/` directory
    - Implement `POST /api/route` endpoint that accepts `{ origin: [lng, lat], destination: [lng, lat] }`
    - Call `CalculateRoutes` via `@aws-sdk/client-geo-routes` with `TravelMode: "Car"`
    - Extract `Legs[0].Geometry.LineString` from response and return as `{ geometry: [[lng, lat], ...] }`
    - Include basic error handling (console log + 500 response on failure)
    - _Requirements: 2.3_

- [x] 3. Build page layout and styling
  - [x] 3.1 Create `public/index.html` with 70/30 split layout structure
    - Left div for map panel (70% width), right div for table panel (30% width)
    - Include MapLibre GL JS and CSS via CDN
    - Include `style.css` and `app.js` references
    - Add a simple vehicle table with header row (Vehicle ID column)
    - _Requirements: 1.1, 1.6_

  - [x] 3.2 Create `public/style.css` with layout and color palette
    - Full viewport height, side-by-side flex layout
    - Map panel: 70% width, full height
    - Table panel: 30% width, background `#001E2B`, text `#FFFFFF`
    - Page background: `#023430`
    - Active row highlight style using `#00ED64`
    - Vehicle table styling (clean, simple)
    - _Requirements: 1.1, 1.2, 2.7_

- [x] 4. Implement map initialization, geofence, and vehicle markers
  - [x] 4.1 Create `public/app.js` — map setup and geofence
    - Initialize MapLibre GL map centered at `[106.80362, -6.24469]` with zoom ~15
    - Use Amazon Location map style URL with API key placeholder
    - On map load, add geofence as a GeoJSON polygon source
    - Compute square geofence corners using ~500m offset in degrees from center
    - Render geofence with `#00ED64` fill (~0.15 opacity) and `#00ED64` stroke line
    - _Requirements: 1.3, 1.4_

  - [x] 4.2 Add vehicle markers and table rows
    - Define 3 vehicles: V-001 (106.8026, -6.2437), V-002 (106.8046, -6.2457), V-003 (106.8036, -6.2430)
    - Create custom marker elements with car icon and label for each vehicle
    - Add markers to the map using `maplibregl.Marker`
    - Populate the vehicle table with 3 rows showing Vehicle ID
    - _Requirements: 1.5, 1.6_

- [x] 5. Checkpoint — Verify basic visualization
  - Ensure the page loads with the map centered correctly, geofence visible, 3 markers inside the fence, and table showing all vehicles. Ask the user if questions arise.

- [x] 6. Implement vehicle selection and route animation
  - [x] 6.1 Add vehicle marker click handlers for active/deactive toggle
    - Click inactive marker → set as `activeVehicleId`, add highlight CSS class, highlight table row with `#00ED64`
    - Click active marker → deactivate (set `activeVehicleId = null`), remove highlights
    - Click different marker while one is active → deactivate previous, activate new one
    - _Requirements: 2.1, 2.2, 2.3, 2.7_

  - [x] 6.2 Add map click handler for route calculation
    - If no active vehicle, ignore click (no-op)
    - If active vehicle exists, send `POST /api/route` with origin (vehicle's current position) and destination (clicked point)
    - On response, draw route line on map as GeoJSON line layer with `#00D2FF` color
    - _Requirements: 2.3, 2.4_

  - [x] 6.3 Implement route animation engine
    - Calculate total route distance from geometry points
    - Compute animation duration: `(totalDistanceMeters / 500) * 1000` ms
    - Use `requestAnimationFrame` to interpolate marker position along geometry over time
    - Update marker via `setLngLat()` each frame
    - On completion, marker stays at final position as new current position
    - Ignore map clicks during animation
    - _Requirements: 2.5, 2.6_

- [x] 7. Final checkpoint — Full integration verification
  - Ensure all interactions work end-to-end: vehicle selection/deselection, route calculation, animation, and table highlighting. Ask the user if questions arise.

## Notes

- Task 1 is a MANUAL task — the user handles AWS resource setup and credential configuration
- No automated tests per project development principles (YOLO mode)
- All code uses vanilla JavaScript, no frameworks
- MapLibre GL JS loaded via CDN, no build tooling required
- The API key placeholder in `app.js` must be replaced with a real Amazon Location API key (from Task 1)
