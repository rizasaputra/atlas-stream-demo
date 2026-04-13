# Requirements Document

## Introduction

A simple single-page web application that displays a map with vehicle markers, a geofence boundary, and a vehicle data table. Users can select a vehicle on the map and click a destination point to animate the vehicle moving along a calculated route. The map uses Amazon Location services and follows the project's established color palette. This page serves as a visual demo for vehicle tracking with route animation capabilities.

## Glossary

- **Map_Panel**: The left section of the page layout occupying 70% of the viewport width, displaying the interactive map powered by Amazon Location.
- **Table_Panel**: The right section of the page layout occupying 30% of the viewport width, displaying vehicle information in a tabular format.
- **Geofence**: A square geographic boundary centered at coordinates -6.24469, 106.80362, extending 500 meters from the center point in each cardinal direction.
- **Vehicle_Marker**: A visual marker on the Map_Panel representing one of the three tracked vehicles.
- **Active_Vehicle**: The currently selected Vehicle_Marker that will respond to route destination clicks.
- **Route**: A calculated path from the Active_Vehicle's current position to a user-clicked destination point on the map, obtained via Amazon Location route calculation.
- **Route_Animation**: A visual animation that moves the Active_Vehicle along the calculated Route from its current position to the destination point.
- **Center_Point**: The geographic coordinate -6.24469 (latitude), 106.80362 (longitude) used as the center of the map and the Geofence.

## Requirements

### Requirement 1: Basic Visualization

**User Story:** As a user, I want to see a page with a map showing vehicle markers inside a geofence and a table listing vehicle positions, so that I can monitor all vehicles at a glance.

#### Acceptance Criteria

1. THE Map_Panel SHALL occupy 70% of the viewport width on the left side and THE Table_Panel SHALL occupy 30% on the right side, displayed side by side filling the full viewport height.
2. THE Table_Panel SHALL use the primary color #001E2B as the background color and #FFFFFF for text content.
3. WHEN the page loads, THE Map_Panel SHALL display an Amazon Location map centered at latitude -6.24469 and longitude 106.80362 with a zoom level that makes the Geofence fully visible.
4. WHEN the page loads, THE Map_Panel SHALL display the Geofence as a square boundary centered at the Center_Point, extending 500 meters in each cardinal direction, rendered with #00ED64 as the stroke color and a semi-transparent fill.
5. WHEN the page loads, THE Map_Panel SHALL display exactly 3 Vehicle_Markers at positions within the Geofence boundary, each with a distinct label and a car icon.
6. THE Table_Panel SHALL display a table listing all 3 vehicles with their identifier.

### Requirement 2: Move Vehicles and Animation

**User Story:** As a user, I want to click a vehicle to select it and then click a map destination to animate the vehicle along a calculated route, so that I can simulate vehicle movement.

#### Acceptance Criteria

1. WHEN a user clicks on a Vehicle_Marker that is not the Active_Vehicle, THE Map_Panel SHALL set that vehicle as the Active_Vehicle and visually highlight it to distinguish it from non-active markers.
2. WHEN a user clicks on the Vehicle_Marker that is already the Active_Vehicle, THE Map_Panel SHALL deactivate it so that no vehicle is selected.
3. WHEN a new Vehicle_Marker is clicked while another vehicle is already active, THE Map_Panel SHALL deactivate the previous Active_Vehicle and activate the newly clicked one.
3. WHILE a Vehicle_Marker is the Active_Vehicle, WHEN the user clicks on any point on the Map_Panel, THE system SHALL calculate a Route from the Active_Vehicle's current position to the clicked point using Amazon Location route calculation and display the Route as a visible path line.
4. IF no Vehicle_Marker is the Active_Vehicle when the user clicks on the map, THEN THE system SHALL ignore the click.
5. WHEN a Route is successfully calculated, THE Map_Panel SHALL animate the Active_Vehicle moving along the Route at approximately 1 second per 500 meters of route length.
6. WHEN the Route_Animation completes, THE Vehicle_Marker SHALL remain at the destination point as its new current position.
7. WHEN a Vehicle_Marker becomes the Active_Vehicle, THE Table_Panel SHALL visually highlight the corresponding row using the accent color #00ED64.
