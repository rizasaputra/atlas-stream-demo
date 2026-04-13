# Requirements Document

## Introduction

Add a "Risk Analysis" mode to the vehicle-map-tracker app. When activated, clicking anywhere on the map queries for all geofence breaches within 1 km of the clicked point that occurred in the last 1 hour. Results are displayed as markers on the map and in a table in the right panel showing each breach's vehicle ID, time, and distance from the clicked point. This feature replaces the existing "Breach Alerts" section (which shows all recent breaches) with the new location-based breach view.

## Glossary

- **Risk_Analysis_Mode**: A toggleable UI mode that, when active, changes the map click behavior from route calculation to nearby breach querying. Risk_Analysis_Mode and vehicle route calculation are mutually exclusive — activating Risk_Analysis_Mode deactivates any Active_Vehicle selection, and selecting a vehicle deactivates Risk_Analysis_Mode.
- **Click_Point**: The geographic coordinate on the map where the user clicks while Risk_Analysis_Mode is active.
- **Nearby_Breach**: A geofence breach record from the `geofence_breaches` collection that has a valid latitude and longitude within 1 km of the Click_Point and a `windowEnd` timestamp within the last 1 hour.
- **Breach_Marker**: A visual marker placed on the Map_Panel at the latitude and longitude of a Nearby_Breach.
- **Nearby_Breaches_Endpoint**: A backend `GET /api/breaches/nearby` endpoint that accepts `lat`, `lng` query parameters and returns all Nearby_Breach records using a MongoDB geospatial query.
- **Breach_Location_Table**: A table displayed in the Table_Panel (replacing the former "Breach Alerts" section) that lists Nearby_Breach records with vehicle ID, breach time, and distance from the Click_Point.
- **Geospatial_Index**: A MongoDB `2dsphere` index on the `geofence_breaches` collection enabling efficient geospatial queries. This index must be created manually in Atlas.

## Requirements

### Requirement 1: Risk Analysis Mode Toggle and Nearby Breach Query

**User Story:** As a fleet operator, I want to toggle into a Risk Analysis mode and click anywhere on the map to find all geofence breaches within 1 km of that point in the last hour, so that I can assess risk at specific locations.

#### Acceptance Criteria

1. THE Table_Panel SHALL display a "Risk Analysis" toggle button above the existing "Breach Alerts" section heading.
2. WHEN the user activates Risk_Analysis_Mode, THE system SHALL deactivate any Active_Vehicle selection and disable vehicle marker click handlers.
3. WHEN the user deactivates Risk_Analysis_Mode, THE system SHALL re-enable vehicle marker click handlers, remove all Breach_Markers from the Map_Panel, and clear the Breach_Location_Table.
4. WHILE Risk_Analysis_Mode is active, WHEN the user clicks on the Map_Panel, THE system SHALL send a request to the Nearby_Breaches_Endpoint with the Click_Point latitude and longitude.
5. THE Nearby_Breaches_Endpoint SHALL query the `geofence_breaches` collection for all breach records with valid latitude and longitude within 1 km of the provided coordinates and with a `windowEnd` within the last 1 hour.
6. THE Nearby_Breaches_Endpoint SHALL return each matching breach record with the vehicle ID, window end time, latitude, longitude, and the calculated distance in meters from the provided coordinates.
7. IF no breach records match the query criteria, THEN THE Nearby_Breaches_Endpoint SHALL return an empty array.
8. IF a breach record has no latitude or longitude, THEN THE Nearby_Breaches_Endpoint SHALL exclude that record from the results.

### Requirement 2: Nearby Breach Visualization and Table Display

**User Story:** As a fleet operator, I want to see nearby breaches displayed as markers on the map and listed in a table with distance information, so that I can visually assess the risk density around a location.

#### Acceptance Criteria

1. WHEN Nearby_Breach results are received, THE Map_Panel SHALL display a Breach_Marker at the latitude and longitude of each Nearby_Breach.
2. WHEN Nearby_Breach results are received, THE Breach_Location_Table SHALL replace the content of the former "Breach Alerts" section and display each Nearby_Breach with the vehicle ID, breach time (formatted as HH:MM), and distance from the Click_Point in meters.
3. THE Breach_Location_Table SHALL sort results by distance from the Click_Point in ascending order.
4. WHEN the user clicks a new point on the Map_Panel while Risk_Analysis_Mode is active, THE system SHALL remove all previous Breach_Markers and replace the Breach_Location_Table content with the new results.
5. IF no Nearby_Breach records are found, THEN THE Breach_Location_Table SHALL display "No breaches found within 1 km".
6. THE Breach_Location_Table rows SHALL use #E3FCF7 as the background color and #001E2B as the text color.
7. THE Breach_Markers SHALL use a visually distinct style from Vehicle_Markers, using the accent color #006EFF.
