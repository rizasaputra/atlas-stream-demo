# Requirements Document

## Introduction

Add geofence breach detection and email alerting to the vehicle-map-tracker app. A second Atlas Stream Processor analyzes vehicle position events and detects when a vehicle stays continuously outside the geofence for 1 minute. When a breach is detected, the processor writes a record to a `geofence_breaches` collection. A MongoDB Atlas change stream watches that collection and triggers an Atlas Function that sends an email notification via Amazon SES.

## Glossary

- **Breach_Processor**: A second MongoDB Atlas Stream Processing pipeline that reads from the same Kinesis stream, applies a 1-minute tumbling window, and detects vehicles continuously outside the geofence.
- **Geofence**: A square geographic boundary centered at latitude -6.24469, longitude 106.80362, extending approximately 500 meters from the center in each cardinal direction. The boundary coordinates are: SW (-6.24918, 106.79911), SE (-6.24918, 106.80813), NE (-6.24020, 106.80813), NW (-6.24020, 106.79911).
- **Breach_Record**: A document written to the `geofence_breaches` collection when a vehicle is detected outside the Geofence for 1 continuous minute.
- **Breaches_Collection**: A standard MongoDB collection (`geofence_breaches`) in the `vehicle_tracker` database that stores Breach_Records.
- **Breach_Change_Stream**: A MongoDB Atlas change stream configured to watch the Breaches_Collection for insert operations.
- **Breach_Alert_Function**: A MongoDB Atlas Function triggered by the Breach_Change_Stream that sends an email notification via Amazon SES.
- **SES_Service**: Amazon Simple Email Service used to deliver breach notification emails.

## Requirements

### Requirement 1: Geofence Breach Detection via Stream Processing

**User Story:** As a fleet operator, I want the system to automatically detect when a vehicle stays outside the geofence for 1 continuous minute, so that I am aware of unauthorized vehicle positions.

#### Acceptance Criteria

1. THE Breach_Processor SHALL consume vehicle position events from the same Kinesis stream used by the existing position pipeline.
2. THE Breach_Processor SHALL evaluate each vehicle position event against the Geofence boundary to determine whether the vehicle is inside or outside.
3. WHEN all position events for a given vehicle within a 1-minute tumbling window are outside the Geofence, THE Breach_Processor SHALL write a Breach_Record to the Breaches_Collection.
4. THE Breach_Record SHALL contain the vehicle ID, the window start time, the window end time, and the last known latitude and longitude of the vehicle.
5. IF a vehicle has at least one position event inside the Geofence within the 1-minute window, THEN THE Breach_Processor SHALL NOT write a Breach_Record for that vehicle in that window.

### Requirement 2: Email Notification on Breach Detection

**User Story:** As a fleet operator, I want to receive an email notification when a geofence breach is detected, so that I can take immediate action.

#### Acceptance Criteria

1. THE Breach_Change_Stream SHALL watch the Breaches_Collection for new insert operations.
2. WHEN a new Breach_Record is inserted, THE Breach_Alert_Function SHALL send an email to [email] via the SES_Service.
3. THE email SHALL contain the vehicle ID, the breach window start time, and the last known coordinates of the vehicle.
4. IF the SES_Service fails to send the email, THEN THE Breach_Alert_Function SHALL log the error in the Atlas Function logs.

### Requirement 3: Breach Alert Display in Frontend

**User Story:** As a user, I want to see geofence breach alerts in the application, so that I can visually monitor which vehicles have breached the geofence.

#### Acceptance Criteria

1. THE Table_Panel SHALL display a "Breach Alerts" section below the vehicle position table.
2. WHILE tracking is active, THE frontend SHALL poll a `GET /api/breaches` endpoint every 10 seconds.
3. WHEN breach data is received, THE Breach Alerts section SHALL display each breach showing the vehicle ID, breach time, and coordinates.
4. THE Breach Alerts section SHALL use #E3FCF7 as the background for breach rows and #001E2B for text, to visually distinguish alerts from position data.
5. IF no breaches exist, THEN THE Breach Alerts section SHALL display "No breaches detected".
