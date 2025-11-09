# Instrument Procedure Visualization

This document describes potential approaches for visualizing instrument procedures (SIDs, STARs, approaches) in the Airspace Visualizer.

## Current Status

The current implementation focuses on:
- ✅ Airspace structures (control zones, restricted areas, etc.)
- ✅ Airports and runways
- ✅ Navigation aids (VOR, NDB, etc.)
- ✅ Aircraft trajectories

Instrument procedures are **not yet implemented**, but the architecture is designed to support them.

## Data Sources for Instrument Procedures

### 1. X-Plane Navigation Data

**Source**: X-Plane 11/12 navigation database
- **Format**: `earth_fix.dat`, `earth_nav.dat`, `CIFP` files
- **Content**: SIDs, STARs, approaches, airways
- **License**: Free with X-Plane, check redistribution terms
- **Python Library**: No official parser, would need custom implementation

**Pros**:
- Comprehensive global coverage
- Regularly updated
- Detailed procedure definitions

**Cons**:
- Requires X-Plane installation or data extraction
- Complex ARINC 424 format
- Legal restrictions on redistribution

### 2. FlightGear Navigation Data

**Source**: FlightGear project (open-source flight simulator)
- **Format**: XML files in `$FG_ROOT/Airports/` directories
- **Content**: Procedures in XML format
- **License**: GPL (open source)
- **Access**: https://sourceforge.net/projects/flightgear/

**Pros**:
- Open source and freely distributable
- XML format easier to parse
- Good coverage of major airports

**Cons**:
- Less comprehensive than commercial sources
- May not be as up-to-date
- Variable quality

### 3. OpenFlightMaps / OpenAIP

**Source**: OpenAIP extended data
- **Format**: May include procedure data (check current offerings)
- **Content**: Some procedures for European airports
- **License**: Various (check per dataset)
- **Access**: https://www.openaip.net/

**Pros**:
- Already integrated for airspace data
- Community-driven
- European focus

**Cons**:
- Limited coverage
- Not all airports have procedures
- Quality varies

### 4. FAA Digital Products (USA only)

**Source**: FAA CIFP data
- **Format**: ARINC 424
- **Content**: USA procedures (SIDs, STARs, approaches)
- **License**: Public domain (USA government)
- **Access**: https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/

**Pros**:
- Official and authoritative
- Complete USA coverage
- Free and public domain

**Cons**:
- USA only
- Complex format (ARINC 424)
- Requires parsing expertise

### 5. Eurocontrol AIXM Data (Europe)

**Source**: Eurocontrol Aeronautical Information Exchange Model
- **Format**: AIXM (XML-based)
- **Content**: Complete aeronautical data including procedures
- **License**: Restricted, requires registration
- **Access**: https://www.eurocontrol.int/

**Pros**:
- Official European data
- Comprehensive
- Standardized format

**Cons**:
- Restricted access
- Complex registration process
- May not be free for all uses

## Recommended Python Libraries

### 1. aerofiles (Recommended)

```python
# https://github.com/Turbo87/aerofiles
pip install aerofiles
```

**Features**:
- Parses OpenAir airspace format
- Handles IGC files
- Can be extended for procedure parsing

**Example**:
```python
from aerofiles import openair

with open('airspace.txt', 'r') as f:
    airspace = openair.parse(f)
```

### 2. pyairports

```python
# https://github.com/sobester/pyairports
pip install pyairports
```

**Features**:
- Airport database access
- Runway information
- Some procedure metadata

### 3. Custom ARINC 424 Parser

For professional use, you may need to implement a custom ARINC 424 parser:

```python
# Example structure
class ARINC424Parser:
    def parse_sid(self, data):
        """Parse Standard Instrument Departure."""
        pass
    
    def parse_star(self, data):
        """Parse Standard Terminal Arrival Route."""
        pass
    
    def parse_approach(self, data):
        """Parse approach procedure."""
        pass
```

## Implementation Plan

### Phase 1: Data Acquisition (Manual)

1. Choose a data source (recommendation: Start with FlightGear for testing)
2. Download procedure data for your region
3. Convert to GeoJSON format manually for testing

### Phase 2: Parser Development

Create parser in `backend/data/procedure_parser.py`:

```python
class ProcedureParser:
    """Parse instrument procedure data."""
    
    def load_procedures(self, airport_icao: str):
        """Load all procedures for an airport."""
        sids = self.load_sids(airport_icao)
        stars = self.load_stars(airport_icao)
        approaches = self.load_approaches(airport_icao)
        return {
            'sids': sids,
            'stars': stars,
            'approaches': approaches
        }
    
    def to_geojson(self, procedure):
        """Convert procedure to GeoJSON LineString."""
        return {
            'type': 'Feature',
            'geometry': {
                'type': 'LineString',
                'coordinates': procedure.waypoints
            },
            'properties': {
                'name': procedure.name,
                'type': procedure.type,
                'runway': procedure.runway
            }
        }
```

### Phase 3: Frontend Visualization

Add to Cesium viewer:

```javascript
// In frontend/js/app.js
handleProcedures(data) {
    data.features.forEach(procedure => {
        const positions = procedure.geometry.coordinates.map(coord =>
            Cesium.Cartesian3.fromDegrees(coord[0], coord[1], coord[2] || 0)
        );
        
        this.procedureDataSource.entities.add({
            polyline: {
                positions: positions,
                width: 3,
                material: this.getProcedureColor(procedure.properties.type),
                clampToGround: false
            },
            properties: procedure.properties
        });
    });
}

getProcedureColor(type) {
    switch(type) {
        case 'SID': return Cesium.Color.GREEN;
        case 'STAR': return Cesium.Color.BLUE;
        case 'APPROACH': return Cesium.Color.ORANGE;
        default: return Cesium.Color.WHITE;
    }
}
```

### Phase 4: Integration

1. Add configuration in `config.yaml`:
```yaml
procedures:
  enabled: true
  data_source: "flightgear"  # or "xplane", "faa", etc.
  data_dir: "data/procedures"
  cache_enabled: true
```

2. Update WebSocket handler to send procedure data
3. Add UI controls to filter procedures by type/runway

## Quick Test with Manual Data

To test procedure visualization without a parser:

1. Create a sample procedure GeoJSON file:

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "geometry": {
        "type": "LineString",
        "coordinates": [
          [13.5000, 52.3500, 3000],
          [13.4500, 52.4000, 4000],
          [13.4000, 52.4500, 5000]
        ]
      },
      "properties": {
        "name": "BERLI1A",
        "type": "SID",
        "airport": "EDDB",
        "runway": "25L"
      }
    }
  ]
}
```

2. Load in OpenAIP loader as a special case
3. Visualize like airspace data

## Resources

- **ARINC 424 Specification**: Contact ARINC for official spec
- **FlightGear Data**: https://sourceforge.net/projects/flightgear/
- **FAA CIFP**: https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/
- **OpenAIP**: https://www.openaip.net/
- **Eurocontrol AIXM**: https://www.eurocontrol.int/

## Next Steps

1. **Evaluate data sources** based on your needs (region, accuracy, licensing)
2. **Start small**: Test with manual GeoJSON for 1-2 procedures
3. **Choose a parser strategy** based on your data source
4. **Extend the data model** in `backend/models/` to include procedures
5. **Update the UI** to display and filter procedures

## Legal Considerations

⚠️ **Important**: Always check licensing and usage restrictions for aeronautical data:
- Some data cannot be redistributed
- Some data is for simulation/training only
- Commercial use may require different licensing
- Always cite your data sources

For academic/research use, most sources are accessible with proper attribution.

---

**Note**: If you have specific requirements for instrument procedures, consider reaching out to:
- National aviation authorities
- Commercial providers (Jeppesen, Navigraph)
- Open-source flight simulation communities
