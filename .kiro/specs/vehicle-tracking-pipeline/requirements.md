# Requirements Document

## Introduction

Add a real-time tracking pipeline to the vehicle-map-tracker app. Start/stop buttons trigger backend event production that flows through Kinesis → Atlas Stream Processing → MongoDB time series collection. The frontend polls and displays the latest data.

## Glossary

- **Tracking_Toggle**: Start Tracking and Stop Tracking buttons in the table panel.
- **Event_Producer**: Backend component that generates simulated vehicle location events every 5 seconds and sends them to Kinesis.
- **Kinesis_Stream**: Amazon Kinesis data stream that receives location events.
- **Atlas_Stream_Processor**: MongoDB Atlas Stream Processing instance that consumes from Kinesis and writes to the time series collection.
- **TimeSeries_Collection**: MongoDB Atlas time series collection storing vehicle location events.
- **Vehicle_Table**: The table in the right panel showing recent location data per vehicle.

## Requirements

### Requirement 1: Start/Stop Tracking and Event Pipeline

**User Story:** As a user, I want to start and stop vehicle tracking so that the system produces location events, streams them through Kinesis, and stores them in a time series collection.

#### Acceptance Criteria

1. THE Table_Panel SHALL display a Start Tracking button (#00ED64 background) and a Stop Tracking button (#FFFFFF background) above the Vehicle_Table.
2. WHEN the user clicks Start Tracking, THE backend SHALL begin producing one location event per vehicle every 5 seconds, containing vehicle ID, coordinates, speed, heading, engine status, and UTC timestamp.
3. THE Event_Producer SHALL send each event as a JSON record to the Kinesis_Stream, using the vehicle ID as the partition key.
4. THE Atlas_Stream_Processor SHALL consume records from the Kinesis_Stream and write them into the TimeSeries_Collection (timeField: timestamp, metaField: vehicle ID, granularity: seconds).
5. WHEN the user clicks Stop Tracking, THE backend SHALL stop producing events and THE frontend SHALL stop polling.
6. IF the Kinesis_Stream rejects a record, THEN THE Event_Producer SHALL log the error and continue producing subsequent events.

### Requirement 2: Update Visualization

**User Story:** As a user, I want the vehicle table to automatically refresh with the latest tracking data so that I can monitor vehicle positions in near real time.

#### Acceptance Criteria

1. WHILE tracking is active, THE frontend SHALL poll GET /api/positions every 5 seconds.
2. WHEN the frontend receives position data, THE Vehicle_Table SHALL display it organized per vehicle, showing the 20 most recent records per vehicle (newest first) with columns: timestamp, latitude, longitude, speed, heading, and engine status.
3. THE Vehicle_Table SHALL use #00684A as the vehicle section header background and alternating row backgrounds of #001E2B and #023430.
4. IF the polling request fails, THEN THE frontend SHALL log the error to the console and retry on the next 5-second interval.
