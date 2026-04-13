# Implementation Plan: Vehicle Tracking Pipeline

## Overview

Add a real-time vehicle tracking pipeline to the existing app. Backend produces simulated location events to Kinesis, Atlas Stream Processing writes them to a MongoDB time series collection, and the frontend polls and displays the data. Manual infrastructure setup is handled separately via `setup.md`.

## Tasks

- [x] 1. 🔧 MANUAL — Set up Amazon Kinesis data stream
  - Follow instructions in `setup.md` to create the Kinesis stream
  - _Requirements: 1.3_

- [x] 2. 🔧 MANUAL — Set up MongoDB Atlas time series collection and Stream Processing
  - Follow instructions in `setup.md` to create the `vehicle_positions` time series collection and configure Atlas Stream Processing to consume from Kinesis
  - _Requirements: 1.4_

- [x] 3. 🔧 MANUAL — Set environment variables
  - Add `KINESIS_STREAM_NAME`, `MONGODB_URI`, and `MONGODB_DATABASE` to `.env`
  - Follow instructions in `setup.md`
  - _Requirements: 1.3, 1.4_

- [x] 4. Add dependencies and backend tracking logic
  - [x] 4.1 Add `@aws-sdk/client-kinesis` and `mongodb` to `package.json` and update `.env.example`
    - Add both packages as dependencies
    - Add `KINESIS_STREAM_NAME`, `MONGODB_URI`, and `MONGODB_DATABASE` to `.env.example`
    - _Requirements: 1.3, 1.4_

  - [x] 4.2 Add Kinesis client, MongoDB client, and event producer to `server.js`
    - Import and initialize `KinesisClient` and `MongoClient` at the top of `server.js`
    - Connect to MongoDB on server start
    - Add module-level `producerInterval` variable and server-side vehicle position tracking array
    - Implement event producer: every 5s, generate a simulated location event per vehicle (random drift ±0.0001–0.0005°, random speed 0–80, random heading 0–359, engine "on", ISO timestamp) and send via `PutRecordCommand` with vehicleId as partition key
    - Log and continue on Kinesis errors (requirement 1.6)
    - _Requirements: 1.2, 1.3, 1.6_

  - [x] 4.3 Add `POST /api/tracking/start` and `POST /api/tracking/stop` endpoints to `server.js`
    - `/api/tracking/start`: start the producer interval if not already running, return `{ "status": "started" }` or `{ "status": "already_running" }`
    - `/api/tracking/stop`: clear the interval, return `{ "status": "stopped" }`
    - _Requirements: 1.2, 1.5_

  - [x] 4.4 Add `GET /api/positions` endpoint to `server.js`
    - Query MongoDB `vehicle_positions` collection: for each of the 3 vehicles, find the 20 most recent records sorted by timestamp descending
    - Return response grouped by vehicleId as specified in the design
    - Return 500 on MongoDB errors
    - _Requirements: 2.1, 2.2_

- [ ] 5. Checkpoint — Verify backend
  - Ensure the server starts without errors. If manual setup (tasks 1–3) is done, test the endpoints with curl. Ask the user if questions arise.

- [x] 6. Add frontend tracking UI
  - [x] 6.1 Add Start/Stop buttons to `index.html` and style them in `style.css`
    - Add two buttons above the vehicle table in `#table-panel`: "Start Tracking" (`#00ED64` bg, `#001E2B` text) and "Stop Tracking" (`#FFFFFF` bg, `#001E2B` text)
    - Style buttons to match the design color scheme
    - _Requirements: 1.1_

  - [x] 6.2 Add button handlers, polling loop, and table rendering to `app.js`
    - On "Start Tracking" click: call `POST /api/tracking/start`, then start a 5s polling interval calling `GET /api/positions`
    - On "Stop Tracking" click: call `POST /api/tracking/stop`, clear the polling interval
    - Render position data grouped by vehicle: vehicle header row (`#00684A` bg), up to 20 data rows per vehicle (newest first) with columns: Timestamp (HH:MM:SS), Lat, Lng, Speed, Heading, Engine
    - Alternating row backgrounds: `#001E2B` and `#023430`
    - Log polling errors to console and retry next interval
    - _Requirements: 1.1, 1.5, 2.1, 2.2, 2.3, 2.4_

  - [x] 6.3 Add expanded table styles to `style.css`
    - Style the vehicle section headers, data columns, and alternating row colors
    - Ensure the table is compact and readable
    - _Requirements: 2.3_

- [ ] 7. Final checkpoint — End-to-end verification
  - Ensure the server starts without errors and the full pipeline works: Start Tracking → events flow to Kinesis → Atlas Stream Processing writes to MongoDB → frontend polls and displays data. Ask the user if questions arise.

## Notes

- Tasks 1–3 are manual infrastructure setup — see `setup.md` for detailed instructions.
- No automated tests per project principles (YOLO mode).
- Each coding task references specific requirements for traceability.
