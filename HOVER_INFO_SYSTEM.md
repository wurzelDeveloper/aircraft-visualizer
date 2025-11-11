# Hover Information System

## Overview
The application now features an extensible hover information system that displays contextual information when users hover over entities in the 3D visualization.

## Current Features

### Airspace Hover Info
When hovering over an airspace, displays:
- ✈️ Airspace name
- Category/Type (with ICAO class if available)
- Lower Limit (value, unit, reference datum)
- Upper Limit (value, unit, reference datum)

### Trajectory Hover Info
When hovering over a trajectory track, displays:
- 🛩️ Callsign
- ICAO24 identifier
- Number of points
- Average altitude

When hovering over a specific trajectory point, displays:
- 🛩️ Callsign
- ICAO24 identifier
- Altitude at that point (in feet)
- Latitude and Longitude coordinates

### Aircraft Hover Info (Real-time positions)
When hovering over a live aircraft, displays:
- ✈️ Callsign
- ICAO24 identifier
- Current altitude

## Technical Implementation

### Architecture
The system uses a factory pattern with entity-type-specific formatters:

```
User hovers → Cesium picks entity → getEntityInfoHTML() 
   ↓
Detect/read entityType → Switch to appropriate formatter
   ↓
formatAirspaceInfo() / formatTrajectoryInfo() / formatAircraftInfo()
   ↓
Return HTML → Display tooltip near cursor
```

### Key Components

1. **Event Handler** (`setupEntitySelection()`)
   - Uses `MOUSE_MOVE` event from Cesium ScreenSpaceEventHandler
   - Detects entities under cursor using scene.pick()
   - Updates tooltip position in real-time

2. **Info Formatter** (`getEntityInfoHTML()`)
   - Central dispatcher that routes to type-specific formatters
   - Falls back to generic formatter for unknown types

3. **Type-Specific Formatters**
   - `formatAirspaceInfo()`: Handles airspace polygons
   - `formatTrajectoryInfo()`: Handles trajectory polylines and points
   - `formatAircraftInfo()`: Handles real-time aircraft positions
   - `formatGenericInfo()`: Fallback for unknown types

4. **Helper Methods**
   - `detectEntityType()`: Auto-detects entity type from structure
   - `getAltitudeUnitString()`: Converts unit codes to display strings
   - `getReferenceString()`: Converts reference datum codes to display strings

## Adding New Entity Types

To extend the system for a new entity type (e.g., waypoints, airports, navaids):

### Step 1: Tag entities with type
When creating entities, add `entityType` to properties:

```javascript
this.waypointDataSource.entities.add({
    id: waypointId,
    name: waypoint.name,
    point: { ... },
    properties: {
        entityType: 'waypoint',  // ← Add this
        name: waypoint.name,
        frequency: waypoint.frequency,
        // ... other properties
    }
});
```

### Step 2: Create a formatter method
Add a new formatter method in the `AirspaceVisualizer` class:

```javascript
/**
 * Format waypoint information
 */
formatWaypointInfo(entity, properties) {
    const name = properties.name?._value || 'Unknown Waypoint';
    const frequency = properties.frequency?._value || 'N/A';
    const type = properties.type?._value || 'N/A';
    
    return `
        <h4>📍 ${name}</h4>
        <div class="info-row">
            <span class="info-label">Type</span>
            <span class="info-value">${type}</span>
        </div>
        <div class="info-row">
            <span class="info-label">Frequency</span>
            <span class="info-value">${frequency}</span>
        </div>
    `;
}
```

### Step 3: Add to switch statement
Update `getEntityInfoHTML()` to handle the new type:

```javascript
switch(entityType) {
    case 'airspace':
        return this.formatAirspaceInfo(entity, properties);
    case 'trajectory':
        return this.formatTrajectoryInfo(entity, properties);
    case 'aircraft':
        return this.formatAircraftInfo(entity, properties);
    case 'waypoint':  // ← Add this
        return this.formatWaypointInfo(entity, properties);
    default:
        return this.formatGenericInfo(entity, properties);
}
```

## Styling

The hover tooltip uses these CSS classes (in `style.css`):
- `.info-panel`: Main container (positioned absolutely, follows cursor)
- `#infoContent h4`: Header with entity name and icon
- `.info-row`: Each data row
- `.info-label`: Left-side label (gray)
- `.info-value`: Right-side value (white, bold)

## Files Modified

- **frontend/index.html**: Already had `#infoPanel` div
- **frontend/css/style.css**: Updated tooltip styling for cursor-following behavior
- **frontend/js/app.js**: 
  - Added hover event handler (MOUSE_MOVE)
  - Added extensible formatter system
  - Tagged airspace and trajectory entities with `entityType`
  - Added helper methods for formatting

## User Experience

- Tooltip appears immediately when hovering over entities
- Follows cursor with small offset (15px) for visibility
- Disappears when moving away from entities
- No click required - purely hover-based
- Lightweight and non-intrusive
- Position-aware (stays near cursor)

## Future Enhancements

Potential additions:
- Airport information (runways, elevation, ICAO code)
- Navaid details (type, frequency, range)
- Weather information if available
- Click for "sticky" tooltip that stays open
- Configurable hover delay
- Rich formatting with images/diagrams
