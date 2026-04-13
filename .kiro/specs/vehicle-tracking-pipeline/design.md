# Design Document: Vehicle Tracking Pipeline

## Overview

Extends the existing vehicle-map-tracker app with a real-time tracking pipeline. When the user clicks "Start Tracking," the frontend sends each vehicle's current map position to the backend every 5 seconds. The backend enriches the position data with random metadata (speed, heading, engine status) and sends events to an Amazon Kinesis stream. MongoDB Atlas Stream Processing consumes from Kinesis and writes to a time series collection. The frontend also polls a `GET /api/positions` endpoint every 5 seconds and renders the latest records per vehicle in the table panel.

### Key Design Decisions

- **Frontend-driven positions**: Vehicle coordinates come from the actual marker positions on the map, not simulated server-side. This ensures the tracking data matches what the user sees. The backend only adds random metadata (speed, heading, engine status).
- **Frontend sends positions via `POST /api/tracking/send`**: Every 5s, the frontend collects all vehicle marker positions and POSTs them to the backend, which enriches and forwards to Kinesis.
- **Individual `PutRecord` calls per vehicle**: With only 3 vehicles at 5s intervals, throughput is trivial. No need for `PutRecords` batching.
- **Frontend polling over WebSockets**: Polling every 5s matches the event production rate and avoids the complexity of socket connections for a demo.
- **Atlas Stream Processing configured externally**: The Kinesis-to-MongoDB pipeline is set up in the Atlas UI/CLI, not in application code. The app only writes to Kinesis and reads from MongoDB.
- **MongoDB connection via native driver**: Use `mongodb` npm package directly — no Mongoose, keeping it simple.

## Architecture

```mermaid
graph LR
    subgraph Browser
        A[app.js] --> B[Start/Stop Buttons]
        A --> C[Polling Loop - 5s]
        A --> S[Send Positions - 5s]
        C --> D[Vehicle Table]
    end

    subgraph Node.js Backend
        E[Express Server]
        E --> F[POST /api/tracking/start]
        E --> G[POST /api/tracking/stop]
        E --> T[POST /api/tracking/send]
        E --> H[GET /api/positions]
    end

    S -->|vehicle positions| T
    T -->|enrich + PutRecord| J[Amazon Kinesis Stream]
    J --> K[Atlas Stream Processing]
    K --> L[MongoDB Time Series Collection]
    H -->|find + sort + limit| L

    A -- fetch start/stop --> E
    C -- fetch /api/positions --> E
```

### Event Flow

1. User clicks "Start Tracking" → frontend calls `POST /api/tracking/start`.
2. Frontend starts a `setInterval` (5s) that collects current vehicle marker positions from the map and sends them via `POST /api/tracking/send`.
3. Backend receives positions, enriches each with random speed/heading/engine status + timestamp, and calls `KinesisClient.PutRecord` for each vehicle.
4. Atlas Stream Processing (pre-configured) consumes from the Kinesis stream and inserts documents into the `vehicle_positions` time series collection.
5. Frontend also starts polling `GET /api/positions` every 5s.
6. Backend queries MongoDB for the 20 most recent records per vehicle and returns them.
7. Frontend renders the data in the vehicle table.
8. User clicks "Stop Tracking" → frontend calls `POST /api/tracking/stop` → frontend stops sending positions and polling.

## Components and Interfaces

### Files Changed

| File | Changes |
|------|---------|
| `server.js` | Add Kinesis client, MongoDB client, `sendToKinesis` function, 4 new endpoints |
| `public/app.js` | Add start/stop button handlers, position sending loop, polling loop, table rendering |
| `public/index.html` | Add start/stop buttons in table panel |
| `public/style.css` | Add button styles, expanded table styles with alternating rows |
| `package.json` | Add `@aws-sdk/client-kinesis` and `mongodb` dependencies |
| `.env.example` | Add `KINESIS_STREAM_NAME` and `MONGODB_URI` variables |

### New API Endpoints

**`POST /api/tracking/start`**

Marks tracking as active. No request body needed.

Response:
```json
{ "status": "started" }
```

**`POST /api/tracking/stop`**

Marks tracking as inactive.

Response:
```json
{ "status": "stopped" }
```

**`POST /api/tracking/send`**

Receives vehicle positions from the frontend, enriches with random metadata, and sends to Kinesis.

Request body:
```json
{
  "vehicles": [
    { "vehicleId": "V-001", "latitude": -6.2437, "longitude": 106.8026 },
    { "vehicleId": "V-002", "latitude": -6.2457, "longitude": 106.8046 },
    { "vehicleId": "V-003", "latitude": -6.2430, "longitude": 106.8036 }
  ]
}
```

Response:
```json
{ "status": "sent" }
```

If tracking is not active:
```json
{ "status": "not_tracking" }
```

**`GET /api/positions`**

Returns the 20 most recent position records per vehicle from the time series collection.

Response:
```json
{
  "vehicles": {
    "V-001": [
      {
        "timestamp": "2025-01-15T10:30:00.000Z",
        "latitude": -6.2437,
        "longitude": 106.8026,
        "speed": 45.2,
        "heading": 180,
        "engineStatus": "on"
      }
    ],
    "V-002": [...],
    "V-003": [...]
  }
}
```

Each vehicle array is sorted newest-first, max 20 records.

### Backend Components

**Kinesis Client Setup**
```javascript
const { KinesisClient, PutRecordCommand } = require("@aws-sdk/client-kinesis");
const kinesisClient = new KinesisClient({ region: process.env.AWS_REGION || "ap-southeast-1" });
```

**MongoDB Client Setup**
```javascript
const { MongoClient } = require("mongodb");
const mongoClient = new MongoClient(process.env.MONGODB_URI);
// Connect on server start, reuse connection
```

**Event Enrichment & Kinesis Sender**
- `sendToKinesis(vehicles)` function receives vehicle positions from the frontend.
- For each vehicle, adds random speed (0–80 km/h), heading (0–359°), engine status ("on"), and ISO timestamp.
- Sends each enriched event via `PutRecord` to Kinesis with vehicleId as partition key.
- Tracking state tracked via `let trackingActive = false;` — the `/send` endpoint checks this before processing.

**Position Query**
- Uses MongoDB aggregation: `$sort` by timestamp descending, `$group` by vehicleId to collect the first 20 records per vehicle. Alternatively, runs 3 parallel `find()` queries (one per vehicle) with `.sort({ timestamp: -1 }).limit(20)` — simpler for a demo.

### Frontend Components

**Start/Stop Buttons**
- Two buttons added above the vehicle table in `#table-panel`.
- "Start Tracking" button: `#00ED64` background, `#001E2B` text.
- "Stop Tracking" button: `#FFFFFF` background, `#001E2B` text.
- On click, calls the respective backend endpoint and toggles the polling loop.

**Polling Loop**
- `let pollInterval = null;`
- On start: `setInterval` every 5000ms calls `GET /api/positions`, then calls `renderTable(data)`.
- On stop: `clearInterval(pollInterval); pollInterval = null;`

**Position Sending Loop**
- `let sendInterval = null;`
- On start: `setInterval` every 5000ms collects current vehicle marker positions from the map and sends them via `POST /api/tracking/send`.
- On stop: `clearInterval(sendInterval); sendInterval = null;`

**Table Rendering**
- Replaces the current simple vehicle ID table with a richer layout.
- Groups records by vehicle. Each vehicle gets a header row (`#00684A` background) with the vehicle ID.
- Below each header: up to 20 data rows with columns: Timestamp, Lat, Lng, Speed, Heading, Engine.
- Alternating row backgrounds: `#001E2B` and `#023430`.
- Table columns are compact — timestamp formatted as `HH:MM:SS`, coordinates to 4 decimal places, speed rounded to 1 decimal.

## Data Models

### Kinesis Event Record (JSON)

```json
{
  "vehicleId": "V-001",
  "timestamp": "2025-01-15T10:30:00.000Z",
  "latitude": -6.2437,
  "longitude": 106.8026,
  "speed": 45.2,
  "heading": 180,
  "engineStatus": "on"
}
```

- **PartitionKey**: `vehicleId` (e.g., `"V-001"`)
- **Data**: JSON-encoded UTF-8 buffer of the event object

### MongoDB Time Series Collection: `vehicle_positions`

Created in Atlas with:
- `timeField`: `"timestamp"`
- `metaField`: `"vehicleId"`
- `granularity`: `"seconds"`

Document shape (after Atlas Stream Processing inserts):
```json
{
  "timestamp": ISODate("2025-01-15T10:30:00.000Z"),
  "vehicleId": "V-001",
  "latitude": -6.2437,
  "longitude": 106.8026,
  "speed": 45.2,
  "heading": 180,
  "engineStatus": "on"
}
```

### Event Enrichment Logic

When the frontend sends vehicle positions every 5s, the backend adds:
1. Random speed: `Math.random() * 80` (0–80 km/h).
2. Random heading: `Math.floor(Math.random() * 360)` (0–359°).
3. Engine status: always `"on"` while tracking is active.
4. Timestamp: `new Date().toISOString()`.

The latitude/longitude come directly from the frontend (actual marker positions on the map).

## Error Handling

| Scenario | Handling |
|----------|----------|
| Kinesis `PutRecord` fails | Log error to console, continue producing next events (per requirement 1.6) |
| MongoDB connection fails on startup | Log error, `/api/positions` returns 500 |
| `/api/positions` query fails | Return 500 with error message; frontend logs and retries next interval (per requirement 2.4) |
| Start tracking called twice | Return `{ "status": "already_running" }`, no-op |
| Stop tracking called when not running | Return `{ "status": "stopped" }`, no-op |
| Frontend poll fails | `console.error`, retry on next 5s tick |

## Testing Strategy

Per the project's development principles, this demo uses **manual testing only** — no automated tests.

Property-based testing is not applicable: the project explicitly opts out of automated testing ("No testing — YOLO mode"), and the feature is primarily side-effect-heavy I/O operations (Kinesis writes, MongoDB reads, timers, HTTP polling) with no pure data transformation logic suitable for PBT.

**Manual test scenarios:**

1. Click "Start Tracking" → verify backend logs show events being sent to Kinesis every 5s.
2. After ~15s, verify `GET /api/positions` returns records for all 3 vehicles.
3. Verify the vehicle table updates every 5s with new rows appearing at the top.
4. Verify table shows max 20 records per vehicle, newest first.
5. Click "Stop Tracking" → verify event production stops and polling stops.
6. Click "Start Tracking" again → verify it resumes correctly.
7. Verify table styling: vehicle headers use `#00684A`, rows alternate `#001E2B` / `#023430`.
