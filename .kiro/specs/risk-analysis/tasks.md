# Implementation Plan: Risk Analysis

## Overview

Replace the existing breach alerts polling mechanism with an on-demand "Risk Analysis" mode. Users toggle the mode, click the map, and see nearby breaches (within 1 km / last 1 hour) as map markers and a table. Involves a new backend endpoint using MongoDB `$geoNear`, frontend state management, and UI updates.

## Tasks

- [x] 1. 🔧 MANUAL — MongoDB and Stream Processor Setup
  - [x] 1.1 🔧 MANUAL — Create `2dsphere` index on `geofence_breaches.location`
    - In Atlas Data Explorer or `mongosh`, run: `db.geofence_breaches.createIndex({ location: "2dsphere" })`
    - This index is required for the `$geoNear` aggregation stage
    - _Requirements: 1.5_
  - [x] 1.2 🔧 MANUAL — Verify Stream Processor 2 writes GeoJSON `location` field
    - Check that breach documents in `geofence_breaches` have `location: { type: "Point", coordinates: [lng, lat] }`
    - If missing, update the Stream Processor 2 `$project` stage to include the `location` field (see setup.md Section 6 pipeline)
    - _Requirements: 1.5, 1.8_

- [x] 2. Add `GET /api/breaches/nearby` endpoint to `server.js`
  - Add the endpoint using `$geoNear` aggregation on `geofence_breaches` collection
  - Accept `lat` and `lng` query parameters; return 400 if missing or non-numeric
  - Query with `maxDistance: 1000` (meters) and `windowEnd >= 1 hour ago`
  - Project `vehicleId`, `windowEnd`, `latitude`, `longitude`, `distance` (rounded to 1 decimal)
  - Sort results by distance ascending
  - Keep existing `GET /api/breaches` endpoint unchanged
  - _Requirements: 1.5, 1.6, 1.7, 1.8_

- [x] 3. Remove old breach polling code from `public/app.js`
  - Remove `pollBreaches()` function and `renderBreachAlerts()` function
  - Remove `breachPollInterval` variable declaration
  - Remove initial `pollBreaches()` call on page load
  - Remove `pollBreaches()` call and `setInterval(pollBreaches, 10000)` from start tracking handler
  - Remove `clearInterval(breachPollInterval)` from stop tracking handler
  - _Requirements: 1.1, 2.2_

- [x] 4. Update `public/index.html` with risk analysis UI
  - Replace `<h2>Breach Alerts</h2>` with risk analysis toggle button + "Nearby Breaches" heading
  - Add `<div class="risk-analysis-controls"><button id="btn-risk-analysis">⚠ Risk Analysis</button></div>`
  - Add `<h2 id="breach-heading">Nearby Breaches</h2>`
  - Keep `<div id="breach-alerts"></div>` as the container for the new breach table
  - _Requirements: 1.1, 2.2_

- [x] 5. Add risk analysis logic to `public/app.js`
  - [x] 5.1 Add risk analysis state and toggle handler
    - Add `riskAnalysisActive` state variable (initially `false`)
    - Add click handler for `#btn-risk-analysis` that toggles the state
    - On activate: set `riskAnalysisActive = true`, deactivate any `activeVehicleId`, toggle `.active` class on button
    - On deactivate: set `riskAnalysisActive = false`, call `clearBreachResults()`, remove `.active` class
    - _Requirements: 1.1, 1.2, 1.3_
  - [x] 5.2 Update map click handler to branch on risk analysis mode
    - At the top of the existing `map.on("click")` handler, add: if `riskAnalysisActive`, call `fetchNearbyBreaches(lat, lng)` and return
    - Existing route calculation logic remains unchanged for non-risk-analysis clicks
    - _Requirements: 1.4_
  - [x] 5.3 Update vehicle marker click handler for mutual exclusivity
    - When a vehicle marker is clicked while `riskAnalysisActive` is true, deactivate risk analysis first (set state to false, clear results, update button)
    - Then proceed with normal vehicle selection logic
    - _Requirements: 1.2, 1.3_
  - [x] 5.4 Add `fetchNearbyBreaches()`, `renderBreachMarkers()`, `renderBreachTable()`, `clearBreachResults()`
    - `fetchNearbyBreaches(lat, lng)`: fetch from `/api/breaches/nearby?lat=&lng=`, then call render functions
    - `renderBreachMarkers(breaches)`: add/update `breach-points` GeoJSON source + `breach-circles` circle layer (color `#006EFF`, radius 7, white stroke)
    - `renderBreachTable(breaches)`: populate `#breach-alerts` with a table (Vehicle, Time HH:MM, Distance in meters), or "No breaches found within 1 km" if empty
    - `clearBreachResults()`: clear the `breach-points` source data and empty `#breach-alerts`
    - _Requirements: 1.4, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_

- [x] 6. Add risk analysis and breach table styles to `public/style.css`
  - Add `.risk-analysis-controls` margin styles
  - Add `#btn-risk-analysis` base styles (border `#006EFF`, transparent background, `#006EFF` text)
  - Add `#btn-risk-analysis.active` styles (filled `#006EFF` background, white text)
  - Add `#breach-table` styles: full width, collapse borders, `#006EFF` header background, `#E3FCF7` row background, `#001E2B` text
  - _Requirements: 2.6, 2.7_

- [ ] 7. Checkpoint — Manual verification
  - Ensure all code changes are consistent and the app runs without errors
  - Ask the user if questions arise

- [ ] 8. 🔧 MANUAL — Append setup instructions to `setup.md`
  - Add a new section documenting the `2dsphere` index requirement and Stream Processor 2 `location` field verification
  - Reference the existing Section 5 (index) and Section 6 (stream processor) for context
  - _Requirements: 1.5_

## Notes

- Tasks 1.1 and 1.2 are manual MongoDB Atlas tasks — they cannot be performed by a coding agent
- Task 8 is a manual documentation update to `setup.md`
- No automated tests per project development principles (YOLO mode)
- The existing `GET /api/breaches` endpoint is kept for stream processor verification
