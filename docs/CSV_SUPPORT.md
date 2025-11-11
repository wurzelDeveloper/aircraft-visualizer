# CSV Trajectory File Support

## Overview

The Aircraft Visualizer now supports loading trajectory data from both Parquet and CSV files. The system includes intelligent column name detection and flexible mapping to handle various CSV formats.

## Supported File Formats

- **Parquet** (`.parquet`) - Binary columnar format, most efficient
- **CSV** (`.csv`) - Text-based, widely compatible

## Required Columns

The system needs these data points to visualize trajectories. Column names are **case-insensitive** and multiple aliases are supported:

### 1. Timestamp
**Purpose**: Time of the position measurement

**Accepted column names** (any of these):
- `timestamp`
- `time`
- `datetime`
- `date_time`
- `t`

**Supported formats**:
- Unix timestamp (seconds since epoch): `1704110400`
- ISO 8601 datetime: `2024-01-01T12:00:00`
- ISO 8601 with timezone: `2024-01-01T12:00:00Z`
- Date string: `2024-01-01 12:00:00`

### 2. Aircraft Identifier
**Purpose**: Unique identifier for each aircraft

**Accepted column names** (any of these):
- `icao24` (ICAO 24-bit address, preferred)
- `icao`
- `hex`
- `callsign`
- `flight`
- `aircraft_id`
- `id`

**Note**: If both `icao24` and `callsign` are missing, the system will use whichever is available. If only one is present, it will be used for both purposes.

### 3. Position - Latitude
**Purpose**: Geographic latitude coordinate

**Accepted column names** (any of these):
- `latitude`
- `lat`

**Format**: Decimal degrees (e.g., `52.5200`)

### 4. Position - Longitude
**Purpose**: Geographic longitude coordinate

**Accepted column names** (any of these):
- `longitude`
- `lon`
- `long`
- `lng`

**Format**: Decimal degrees (e.g., `13.4050`)

### 5. Altitude
**Purpose**: Aircraft altitude for 3D visualization

**Accepted column names** (at least one required):
- `altitude` / `alt` - Usually barometric altitude
- `baro_altitude` / `baroaltitude`
- `geoaltitude` / `geo_altitude` / `geometric_altitude` / `geom_alt`

**Format**: Feet above sea level (e.g., `35000`)

**Note**: If only one altitude column exists, it will be used for both barometric and geometric altitude.

## Optional Columns

These columns enhance the visualization but are not required:

### Callsign
- **Column names**: `callsign`, `call_sign`, `flight`, `flight_id`
- **Format**: String (e.g., `"DLH123"`)
- **Purpose**: Display name for the aircraft

### Ground Speed
- **Column names**: `groundspeed`, `ground_speed`, `gs`, `speed`
- **Format**: Knots (e.g., `450`)
- **Purpose**: Aircraft speed over ground

### Track/Heading
- **Column names**: `track`, `heading`, `course`
- **Format**: Degrees (0-360) (e.g., `90`)
- **Purpose**: Direction of travel

### Vertical Rate
- **Column names**: `vertical_rate`, `vertrate`, `vert_rate`, `climb_rate`, `vs`
- **Format**: Feet per minute (e.g., `1500` for climb, `-500` for descent)
- **Purpose**: Rate of climb/descent

### On Ground
- **Column names**: `onground`, `on_ground`, `gnd`
- **Format**: Boolean (`true`/`false`, `1`/`0`)
- **Purpose**: Indicates if aircraft is on the ground

### Alert, SPI, Squawk
- **Column names**: `alert`, `spi`, `squawk` / `squawk_code`
- **Purpose**: ADS-B status flags and transponder code

## Example CSV Formats

### Minimal Format
```csv
timestamp,callsign,lat,lon,alt
1704110400,DLH123,52.5200,13.4050,35000
1704110410,DLH123,52.5210,13.4060,35100
1704110420,DLH123,52.5220,13.4070,35200
```

### Complete Format
```csv
timestamp,icao24,callsign,latitude,longitude,altitude,geoaltitude,groundspeed,track,vertical_rate,onground
1704110400,3c6444,DLH123,52.5200,13.4050,35000,35500,450,90,0,false
1704110410,3c6444,DLH123,52.5210,13.4060,35100,35600,452,91,100,false
1704110420,3c6444,DLH123,52.5220,13.4070,35200,35700,454,92,100,false
```

### Alternative Column Names
```csv
time,flight,lat,lon,alt,speed,heading
2024-01-01T12:00:00,AFR456,48.8566,2.3522,28000,480,270
2024-01-01T12:01:00,AFR456,48.8570,2.3400,28200,482,269
2024-01-01T12:02:00,AFR456,48.8574,2.3278,28400,484,268
```

## Custom Column Mapping

If your CSV uses non-standard column names, you can provide a custom mapping:

```python
from backend.data.trajectory_loader import TrajectoryLoader

# Define custom mapping
column_mapping = {
    'timestamp': 'my_time_column',
    'latitude': 'lat_deg',
    'longitude': 'lon_deg',
    'altitude': 'alt_ft',
    'callsign': 'flight_number'
}

# Create loader with custom mapping
loader = TrajectoryLoader('data/trajectories', column_mapping=column_mapping)

# Load CSV with custom columns
df = loader.load_file('custom_format.csv')
```

## Usage

### Via Web Interface
1. Place CSV file in `data/trajectories/` directory
2. Open the web interface
3. Select the CSV file from the dropdown
4. Click "Load" to visualize

### Via API
```python
from backend.data.trajectory_loader import TrajectoryLoader

# Create loader
loader = TrajectoryLoader('data/trajectories')

# Load CSV file
df = loader.load_file('example_trajectory.csv')

# Get trajectories organized by aircraft
trajectories = loader.get_trajectories_by_aircraft(df)

# Work with individual aircraft trajectory
for icao24, trajectory in trajectories.items():
    print(f"Aircraft {trajectory.callsign}: {len(trajectory.positions)} positions")
```

## Data Validation

The loader performs automatic validation and normalization:

1. **Column Detection**: Automatically detects column names using aliases
2. **Timestamp Parsing**: Converts various timestamp formats to Unix timestamp
3. **Missing Identifier Handling**: Uses callsign as icao24 if missing (or vice versa)
4. **Altitude Handling**: Copies altitude to geoaltitude if missing (or vice versa)
5. **Type Conversion**: Ensures proper data types for all columns
6. **Error Reporting**: Clear error messages if required columns are missing

## Error Messages

### Missing Required Columns
```
ValueError: Missing required columns: ['timestamp', 'latitude']. 
Available columns: ['time', 'lat', 'lon', 'alt']
```
**Solution**: Rename columns or provide custom mapping

### Missing Identifier
```
ValueError: Missing required columns: ['icao24 or callsign']. 
Available columns: ['time', 'lat', 'lon', 'alt']
```
**Solution**: Add a column with aircraft identifier (callsign or icao24)

### Missing Altitude
```
ValueError: Missing required columns: ['altitude or geoaltitude']. 
Available columns: ['time', 'icao24', 'lat', 'lon']
```
**Solution**: Add altitude column with values in feet

## Performance Considerations

### File Size
- CSV files are text-based and larger than Parquet
- For large datasets (>100k rows), consider converting to Parquet
- Parquet loads ~10x faster than equivalent CSV

### Conversion to Parquet
```python
import pandas as pd

# Load CSV
df = pd.read_csv('large_trajectory.csv')

# Save as Parquet
df.to_parquet('large_trajectory.parquet', compression='snappy')
```

### Recommended Formats
- **Development/Testing**: CSV (easy to edit, human-readable)
- **Production/Large Files**: Parquet (compressed, fast loading)
- **Data Sharing**: CSV (universal compatibility)

## Troubleshooting

### Problem: CSV not appearing in file list
- **Check**: File is in `data/trajectories/` directory
- **Check**: File has `.csv` extension (not `.txt`)
- **Solution**: Restart backend or refresh file list

### Problem: "Unsupported file format" error
- **Check**: File extension is `.csv` or `.parquet`
- **Solution**: Rename file with correct extension

### Problem: Timestamp parsing errors
- **Try**: Use Unix timestamps (numeric values)
- **Try**: Use ISO 8601 format: `YYYY-MM-DDTHH:MM:SS`
- **Check**: Timestamps are in UTC (recommended)

### Problem: Aircraft not visible
- **Check**: Altitude values are reasonable (feet, not meters)
- **Check**: Coordinates are correct (latitude: -90 to 90, longitude: -180 to 180)
- **Check**: Aircraft visibility toggle in UI

## Example Data

A sample CSV file is provided at:
```
data/trajectories/example_trajectory.csv
```

This file contains two aircraft trajectories with all optional columns included, demonstrating the recommended format.
