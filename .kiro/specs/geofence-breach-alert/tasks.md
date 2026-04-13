# Implementation Plan: Geofence Breach Alert

## Overview

Add geofence breach detection and email alerting. Most work is manual Atlas/AWS configuration. Code changes are minimal: one new API endpoint, frontend breach alerts section with polling, and styles.

## Tasks

- [x] 1. 🔧 MANUAL — Create `geofence_breaches` collection and Stream Processor 2
  - [x] 1.1 🔧 MANUAL — Create `geofence_breaches` standard collection in Atlas
    - Create a standard (not time series) collection named `geofence_breaches` in the `vehicle_tracker` database
    - Follow instructions in `setup.md` Section 5
    - _Requirements: 1.3, 1.4_
  - [x] 1.2 🔧 MANUAL — Create Stream Processor 2 (Breach Detector)
    - Create a second Atlas Stream Processor that reads from the same Kinesis stream
    - Uses 1-minute tumbling window, groups by vehicleId, checks if ALL positions are outside the geofence
    - Writes breach records to `geofence_breaches` when all events in a window are outside
    - Follow instructions in `setup.md` Section 6
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

- [x] 2. 🔧 MANUAL — Set up Amazon SES and Atlas email trigger
  - [x] 2.1 🔧 MANUAL — Set up Amazon SES (verify sender/recipient email)
    - Verify the sender and recipient email identity in the SES console
    - Ensure IAM permissions for `ses:SendEmail`
    - Follow instructions in `setup.md` Section 7
    - _Requirements: 2.2_
  - [x] 2.2 🔧 MANUAL — Create Atlas Trigger (change stream on `geofence_breaches`)
    - Create a trigger that watches `geofence_breaches` for insert operations
    - Link it to the `sendBreachEmail` Atlas Function
    - Follow instructions in `setup.md` Section 8
    - _Requirements: 2.1_
  - [x] 2.3 🔧 MANUAL — Create Atlas Function (`sendBreachEmail`)
    - Create an Atlas Function that reads the breach document from the change event and sends an email via SES
    - Email includes vehicle ID, breach window time, and last known coordinates
    - Logs errors if SES call fails
    - Follow instructions in `setup.md` Section 9
    - _Requirements: 2.2, 2.3, 2.4_

- [x] 3. Checkpoint — Verify manual infrastructure
  - Ensure all manual steps are complete: collection exists, Stream Processor 2 is running, SES is verified, trigger and function are configured. Ask the user if questions arise.

- [x] 4. Add GET /api/breaches endpoint to server.js
  - Add a `GET /api/breaches` route that queries the `geofence_breaches` collection
  - Return the 20 most recent breaches sorted by `windowEnd` descending
  - Map each document to `{ vehicleId, windowStart, windowEnd, latitude, longitude }`
  - Return `{ "breaches": [] }` if no breaches exist
  - Return 500 with error message on failure
  - _Requirements: 3.2, 3.3, 3.5_

- [x] 5. Add breach alerts UI to frontend
  - [x] 5.1 Add Breach Alerts section markup to `public/index.html`
    - Add a "Breach Alerts" heading and container below the vehicle position table in the table-panel
    - _Requirements: 3.1_
  - [x] 5.2 Add breach polling loop and render function to `public/app.js`
    - Add `pollBreaches()` function that fetches `GET /api/breaches`
    - Add `renderBreachAlerts(breaches)` function that populates the breach alerts section
    - Each breach row shows: vehicle ID, breach time (HH:MM), and coordinates
    - Show "No breaches detected" when breaches array is empty
    - Start polling every 10 seconds when "Start Tracking" is clicked (also fire once immediately)
    - Stop polling when "Stop Tracking" is clicked
    - _Requirements: 3.2, 3.3, 3.5_
  - [x] 5.3 Add breach alert styles to `public/style.css`
    - Style the breach alerts section with `#E3FCF7` background for breach rows and `#001E2B` text
    - Keep styling consistent with the existing table panel design
    - _Requirements: 3.4_

- [x] 6. Final checkpoint — Verify end-to-end
  - Ensure all code changes work together. Ask the user if questions arise.

## Notes

- Tasks 1, 2, and 7 are manual Atlas/AWS configuration — follow `setup.md` instructions
- No automated tests per project principles (YOLO mode)
- The existing codebase uses plain JavaScript (Node.js + Express backend, vanilla JS frontend)
- Breach polling uses the same start/stop pattern as position tracking
