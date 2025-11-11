# Airspace Visualizer

A real-time airspace visualization system using Python backend and CesiumJS frontend for 3D visualization of airspace structures, runways, and aircraft trajectories.

## Features

- **Static Airspace Data**: Visualize airspace structures from OpenAIP (control zones, airports, runways, etc.)
- **Instrument Procedures**: Display SIDs, STARs, and approach procedures (if available)
- **Trajectory Playback**: Load and visualize aircraft trajectories from Parquet or CSV files
- **Real-time Streaming**: WebSocket-based API for live aircraft position updates
- **Extensible Architecture**: Ready for RabbitMQ integration for live data feeds

## Architecture

- **Backend**: Python 3.13 with FastAPI and WebSocket support
- **Frontend**: Standalone web application using CesiumJS for 3D globe visualization
- **Data Sources**: 
  - OpenAIP for static airspace data
  - Parquet/CSV files for historical trajectories
  - WebSocket/RabbitMQ for live data (future)

## Project Structure

```
airspace-visualizer/
├── backend/
│   ├── api/            # FastAPI application and WebSocket handlers
│   ├── data/           # Data loading and processing modules
│   ├── models/         # Data models and schemas
│   └── utils/          # Utility functions
├── data/
│   ├── cache/          # Cached OpenAIP data
│   └── trajectories/   # Trajectory files (Parquet/CSV)
├── frontend/
│   ├── index.html      # Main web application
│   ├── js/             # JavaScript modules
│   └── css/            # Stylesheets
├── scripts/
│   └── download_openaip.py  # OpenAIP data downloader
├── config.yaml         # Configuration file
└── requirements.txt    # Python dependencies
```

## Setup

### Prerequisites

- Python 3.13+
- Modern web browser
- CesiumJS Ion account (free) for token: https://ion.cesium.com/

### Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd airspace-visualizer
```

2. Create and activate virtual environment:
```bash
python -m venv venv
venv\Scripts\activate  # Windows
source venv/bin/activate  # Linux/Mac
```

3. Install dependencies:
```bash
pip install -r requirements.txt
```

4. Create configuration file:
```bash
cp configurations/config.example.yaml configurations/config.yaml
```

5. Configure API keys in `configurations/config.yaml`:
   - **OpenAIP API Key**: Sign up at https://www.openaip.net/users/clients
     ```yaml
     openaip:
       api_key: "your-openaip-api-key-here"
     ```
   - **CesiumJS Token**: Get a free token from https://ion.cesium.com/
     ```yaml
     cesium:
       token: "your-cesium-token-here"
     ```

6. Download OpenAIP data:
```bash
python scripts/download_openaip.py --countries de
```

### Running the Application

1. Start the backend server:
```bash
python -m backend.main configurations/config.yaml
```

2. Open your browser to:
```
http://localhost:8000
```

## Configuration

Edit `config.yaml` to customize:
- OpenAIP countries to download
- Server host and port
- Data cache locations
- Cesium Ion token
- RabbitMQ connection settings (for future use)

## Usage

### Loading Trajectory Data

Place your trajectory files in `data/trajectories/` and load them via the web interface or API.

**Supported Formats:**
- **Parquet files** (`.parquet`)
- **CSV files** (`.csv`)

**Required Columns** (column names are case-insensitive and flexible):
- **Timestamp**: `timestamp`, `time`, `datetime`, `date_time`, or `t`
- **Aircraft ID**: `icao24`, `icao`, `hex`, `callsign`, `flight`, or `aircraft_id`
- **Position**: `latitude`/`lat` and `longitude`/`lon`/`long`/`lng`
- **Altitude**: `altitude`/`alt` or `geoaltitude`/`geo_altitude`

**Optional Columns** (enhance visualization):
- `callsign`, `groundspeed`, `track`/`heading`, `vertical_rate`, `onground`

**Example CSV Format:**
```csv
timestamp,callsign,lat,lon,alt
2024-01-01T12:00:00,DLH123,52.5200,13.4050,35000
2024-01-01T12:01:00,DLH123,52.5300,13.4200,35500
```

Or with numeric Unix timestamps:
```csv
time,flight,latitude,longitude,altitude
1704110400,AFR456,48.8566,2.3522,28000
1704110460,AFR456,48.8600,2.3600,28500
```

### WebSocket API

Connect to `ws://localhost:8000/ws` to receive real-time updates.

Example message types:
- `airspace_data`: Static airspace structures
- `trajectory_update`: Aircraft position updates
- `procedure_data`: Instrument procedures

### Programming Interface

```python
from backend.api.client import AirspaceClient

# Connect to the visualization server
client = AirspaceClient("ws://localhost:8000/ws")

# Send trajectory data
client.send_trajectory(trajectory_df)

# Send live position update
client.send_position(icao24="abc123", lat=52.5, lon=13.4, alt=10000)
```

## Security Notes

⚠️ **Important**: Never commit API keys or tokens to version control!

- Use `configurations/config.example.yaml` as a template
- Copy it to `configurations/config.yaml` and add your keys
- `config.yaml` and `config_*.yaml` are in `.gitignore` to prevent accidental commits
- Keep your Cesium Ion token and OpenAIP API key private

## Development Roadmap

- [x] OpenAIP data integration
- [x] Parquet trajectory visualization
- [x] WebSocket API
- [x] Dual-mode trajectory visualization (Playback vs Show All)
- [x] Custom trajectory styling (color, width, glow, opacity, points)
- [x] Ground track visualization with vertical surface
- [x] Programmatic Python client (sync and async)
- [x] Airspace filtering and search
- [ ] Instrument procedure parsing and display
- [ ] RabbitMQ live data integration
- [ ] 3D terrain and building visualization
- [ ] Multi-user collaboration features

## License

[Add your license here]

## Contributors

[Add contributors]
