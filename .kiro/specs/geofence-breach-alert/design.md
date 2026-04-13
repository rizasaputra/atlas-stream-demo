# Design Document: Geofence Breach Alert

## Overview

Adds geofence breach detection and email alerting to the existing vehicle tracking pipeline. The system detects when a vehicle stays continuously outside the geofence for 1 minute using a second Atlas Stream Processor, writes breach records to a `geofence_breaches` collection, triggers an email notification via Atlas change stream + Atlas Function + Amazon SES, and displays breach alerts in the frontend.

Most of this feature is manual Atlas/AWS configuration. The only code changes are:
- **Backend**: Add `GET /api/breaches` endpoint that queries the `geofence_breaches` collection.
- **Frontend**: Add a "Breach Alerts" section below the position table, polling `/api/breaches` every 10 seconds while tracking is active.

### Key Design Decisions

- **Second Stream Processor, same Kinesis stream**: The breach detection processor reads from the same Kinesis stream as the existing position pipeline. Atlas Stream Processing supports multiple consumers on one stream.
- **1-minute tumbling window**: The processor groups events by vehicleId in 1-minute windows. If ALL events in a window are outside the geofence, it emits a breach record. If any event is inside, no breach is recorded.
- **Geofence check in pipeline**: The inside/outside check uses simple lat/lng boundary comparison (the geofence is an axis-aligned rectangle), implemented as `$match` conditions in the stream processor pipeline.
- **Standard collection for breaches**: `geofence_breaches` is a regular collection (not time series) since breach records are infrequent events, not high-frequency time series data.
- **Change stream + Atlas Function for email**: Atlas watches for inserts on `geofence_breaches` and triggers a function that calls SES. This is fully serverless — no application code needed.
- **Frontend polling over WebSockets**: Consistent with the existing pattern. Polls every 10s (slower than position polling) since breaches are infrequent.
- **Simple breach query**: The backend returns the 20 most recent breaches sorted newest-first. No pagination needed for a demo.

## Architecture

```mermaid
graph LR
    subgraph Existing Pipeline
        A[Kinesis Stream] --> B[Stream Processor 1]
        B --> C[vehicle_positions collection]
    end

    subgraph Breach Detection - New
        A --> D[Stream Processor 2 - Breach Detector]
        D -->|1-min tumbling window| E[geofence_breaches collection]
        E -->|Change Stream| F[Atlas Function]
        F -->|SendEmail| G[Amazon SES]
        G --> H["Email to [email]"]
    end

    subgraph Application - New Code
        I[Frontend] -->|GET /api/breaches every 10s| J[Express Backend]
        J -->|find + sort + limit| E
    end
```

### Event Flow

1. Vehicle position events flow into the Kinesis stream (existing).
2. **Breach Processor** (Stream Processor 2) consumes from the same Kinesis stream.
3. For each 1-minute tumbling window, the processor groups events by `vehicleId`.
4. For each vehicle in the window, it checks if ALL positions are outside the geofence boundary.
5. If all positions are outside → writes a breach record to `geofence_breaches`.
6. If any position is inside → no breach record for that vehicle/window.
7. **Atlas Change Stream** detects the new insert on `geofence_breaches`.
8. **Atlas Function** fires, reads the breach document, and sends an email via Amazon SES.
9. **Frontend** polls `GET /api/breaches` every 10 seconds and renders alerts in the Breach Alerts section.

## Components and Interfaces

### Manual Configuration (Atlas UI / CLI)

| Component | Setup Location | Purpose |
|-----------|---------------|---------|
| `geofence_breaches` collection | Atlas UI | Standard collection to store breach records |
| Stream Processor 2 (Breach Detector) | Atlas Stream Processing UI | Tumbling window breach detection pipeline |
| Atlas Trigger (Change Stream) | Atlas UI → Triggers | Watches `geofence_breaches` for inserts |
| Atlas Function (`sendBreachEmail`) | Atlas UI → Functions | Sends email via SES on breach insert |
| Amazon SES verified identity | AWS SES Console | Email sender/recipient verification |

### Files Changed (Code)

| File | Changes |
|------|---------|
| `server.js` | Add `GET /api/breaches` endpoint |
| `public/app.js` | Add breach polling loop (10s), breach alert rendering |
| `public/index.html` | Add Breach Alerts section markup below position table |
| `public/style.css` | Add breach alert styles |
| `setup.md` | Add manual setup instructions for breach processor, trigger, function, SES |

### New API Endpoint

**`GET /api/breaches`**

Returns the 20 most recent breach records, sorted newest-first.

Response:
```json
{
  "breaches": [
    {
      "vehicleId": "V-001",
      "windowStart": "2025-01-15T10:30:00.000Z",
      "windowEnd": "2025-01-15T10:31:00.000Z",
      "latitude": -6.2510,
      "longitude": 106.8120
    }
  ]
}
```

If no breaches exist:
```json
{
  "breaches": []
}
```

### Backend Component

**Breach Query** (added to `server.js`)

```javascript
app.get("/api/breaches", async (req, res) => {
  try {
    const db = mongoClient.db(process.env.MONGODB_DATABASE || "vehicle_tracker");
    const collection = db.collection("geofence_breaches");
    const breaches = await collection
      .find({})
      .sort({ windowEnd: -1 })
      .limit(20)
      .toArray();

    res.json({
      breaches: breaches.map((doc) => ({
        vehicleId: doc.vehicleId,
        windowStart: doc.windowStart,
        windowEnd: doc.windowEnd,
        latitude: doc.latitude,
        longitude: doc.longitude,
      })),
    });
  } catch (err) {
    console.error("Failed to fetch breaches:", err.message);
    res.status(500).json({ error: "Failed to fetch breaches" });
  }
});
```

### Frontend Components

**Breach Polling Loop**
- `let breachPollInterval = null;`
- Started when "Start Tracking" is clicked: `setInterval(pollBreaches, 10000)` (10s).
- Stopped when "Stop Tracking" is clicked: `clearInterval(breachPollInterval)`.
- Also fires once immediately on start.

**Breach Alert Rendering**
- A `renderBreachAlerts(breaches)` function that populates the Breach Alerts section.
- Each breach row shows: Vehicle ID, breach time (formatted as `HH:MM`), and coordinates.
- If `breaches` array is empty, shows "No breaches detected".

### Atlas Stream Processor 2 — Breach Detection Pipeline

The pipeline uses a 1-minute tumbling window to detect vehicles continuously outside the geofence.

**Pipeline Logic:**
1. `$source` — Read from the Kinesis connection.
2. `$addFields` — Convert timestamp string to Date, add `outsideGeofence` boolean field.
3. `$tumblingWindow` — Group by `vehicleId` over 1-minute intervals. Collect count of events and count of events outside the geofence.
4. `$match` — Only pass through windows where ALL events are outside (outsideCount == totalCount AND totalCount > 0).
5. `$emit` — Write breach record to `geofence_breaches` collection.

**Geofence boundary check** (axis-aligned rectangle):
```
outside = latitude < -6.24918 OR latitude > -6.24020
        OR longitude < 106.79911 OR longitude > 106.80813
```

**Conceptual pipeline:**
```javascript
[
  { $source: { connectionName: "kinesis-vehicle-stream", ... } },
  {
    $addFields: {
      timestamp: { $toDate: "$timestamp" },
      outsideGeofence: {
        $or: [
          { $lt: ["$latitude", -6.24918] },
          { $gt: ["$latitude", -6.24020] },
          { $lt: ["$longitude", 106.79911] },
          { $gt: ["$longitude", 106.80813] }
        ]
      }
    }
  },
  {
    $tumblingWindow: {
      interval: { size: 1, unit: "minute" },
      pipeline: [
        {
          $group: {
            _id: "$vehicleId",
            totalCount: { $sum: 1 },
            outsideCount: {
              $sum: { $cond: [{ $eq: ["$outsideGeofence", true] }, 1, 0] }
            },
            lastLat: { $last: "$latitude" },
            lastLng: { $last: "$longitude" },
            windowStart: { $min: "$timestamp" },
            windowEnd: { $max: "$timestamp" }
          }
        }
      ]
    }
  },
  { $match: { $expr: { $and: [
    { $eq: ["$totalCount", "$outsideCount"] },
    { $gt: ["$totalCount", 0] }
  ] } } },
  {
    $project: {
      vehicleId: "$_id",
      windowStart: 1,
      windowEnd: 1,
      latitude: "$lastLat",
      longitude: "$lastLng"
    }
  },
  {
    $emit: {
      connectionName: "timeseries-conn",
      db: "vehicle_tracker",
      coll: "geofence_breaches"
    }
  }
]
```

> Note: The exact `$source` config (consumerARN, stream name) should match the existing Stream Processor 1 pattern. The `$tumblingWindow` syntax follows [Atlas Stream Processing documentation](https://www.mongodb.com/docs/atlas/atlas-stream-processing/). Adjust field names if the actual pipeline syntax differs.

### Atlas Function — `sendBreachEmail`

Triggered by a change stream on `geofence_breaches` (insert operations only).

**Conceptual function:**
```javascript
exports = async function(changeEvent) {
  const breach = changeEvent.fullDocument;
  const ses = context.services.get("aws").ses();

  await ses.SendEmail({
    Source: "[email]",
    Destination: { ToAddresses: ["[email]"] },
    Message: {
      Subject: { Data: `Geofence Breach Alert: ${breach.vehicleId}` },
      Body: {
        Text: {
          Data: `Vehicle ${breach.vehicleId} was outside the geofence from ${breach.windowStart} to ${breach.windowEnd}.\nLast known position: ${breach.latitude}, ${breach.longitude}`
        }
      }
    }
  });
};
```

> Note: Atlas Functions can call AWS services via the built-in AWS service integration, or use `context.http.post()` to call the SES API directly. The exact approach depends on how the Atlas project is configured.

## Data Models

### Breach Record (`geofence_breaches` collection)

```json
{
  "_id": ObjectId("..."),
  "vehicleId": "V-001",
  "windowStart": ISODate("2025-01-15T10:30:00.000Z"),
  "windowEnd": ISODate("2025-01-15T10:31:00.000Z"),
  "latitude": -6.2510,
  "longitude": 106.8120
}
```

| Field | Type | Description |
|-------|------|-------------|
| `vehicleId` | String | The vehicle that breached the geofence |
| `windowStart` | Date | Start of the 1-minute tumbling window |
| `windowEnd` | Date | End of the 1-minute tumbling window |
| `latitude` | Number | Last known latitude during the breach window |
| `longitude` | Number | Last known longitude during the breach window |

### Geofence Boundary Constants

```
SW: (-6.24918, 106.79911)
SE: (-6.24918, 106.80813)
NE: (-6.24020, 106.80813)
NW: (-6.24020, 106.79911)
```

A position is **outside** the geofence if:
- `latitude < -6.24918` OR `latitude > -6.24020` OR
- `longitude < 106.79911` OR `longitude > 106.80813`

## Error Handling

| Scenario | Handling |
|----------|----------|
| `GET /api/breaches` query fails | Return 500 with error message; frontend logs and retries next 10s interval |
| No breaches in collection | Return `{ "breaches": [] }`; frontend shows "No breaches detected" |
| Atlas Function SES call fails | Log error in Atlas Function logs (per requirement 2.4); breach record remains in collection |
| Stream Processor 2 fails | Atlas Stream Processing handles retries internally; check Atlas UI for processor status |
| Frontend breach poll fails | `console.error`, retry on next 10s tick |
| SES identity not verified | Email will bounce; verify sender/recipient in SES console before testing |

## Testing Strategy

Per the project's development principles, this demo uses **manual testing only** — no automated tests.

Property-based testing is not applicable for this feature: the project explicitly opts out of automated testing ("No testing — YOLO mode"), and the feature consists of manual infrastructure configuration (Atlas Stream Processor, Atlas Function, change stream trigger, SES), a simple CRUD read endpoint, and UI rendering — none of which involve pure functions or data transformations suitable for PBT.

**Manual test scenarios:**

1. **Breach detection**: Move a vehicle outside the geofence, start tracking, wait >1 minute. Verify a breach record appears in the `geofence_breaches` collection in Atlas.
2. **No false breach**: Keep all vehicles inside the geofence, start tracking for >1 minute. Verify no breach records are created.
3. **Mixed window**: Move a vehicle outside, then back inside within 1 minute. Verify no breach record is created for that window.
4. **Email notification**: After a breach record is inserted, verify an email is received at the configured address with correct vehicle ID, time, and coordinates.
5. **SES failure**: Temporarily misconfigure SES. Verify the Atlas Function logs the error and the breach record still exists in the collection.
6. **GET /api/breaches**: Call the endpoint directly. Verify it returns breach records sorted newest-first, max 20.
7. **Frontend display**: Start tracking with a vehicle outside the geofence. After >1 minute, verify the Breach Alerts section shows the breach with vehicle ID, time, and coordinates.
8. **No breaches display**: With no breach records, verify the section shows "No breaches detected".
9. **Polling starts/stops**: Verify breach polling starts on "Start Tracking" and stops on "Stop Tracking" (check network tab).
10. **Styling**: Verify breach rows use `#E3FCF7` background and `#001E2B` text color.
