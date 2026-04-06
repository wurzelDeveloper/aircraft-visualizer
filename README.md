# Airspace Visualizer

A real-time airspace visualization system using a Python/FastAPI backend and a CesiumJS + TypeScript frontend for 3D visualization of airspace structures and aircraft trajectories.

## Features

- **Static Airspace Data**: Visualize airspace structures from OpenAIP (control zones, airports, navaids, reporting points)
- **Trajectory Playback**: Load and visualize aircraft trajectories from Parquet or CSV files
- **Real-time Streaming**: WebSocket-based API for live aircraft position updates
- **Drag-and-Drop Upload**: Drop Parquet/CSV files directly onto the map
- **Session Save/Load**: Save and restore camera, visibility, and settings
- **KML/KMZ Support**: Load and overlay KML layers from URL or file
- **Extensible**: Ready for RabbitMQ integration for live data feeds

## Quick Start

### Prerequisites

- Python 3.13+
- Node.js 18+ and npm
- Modern web browser
- CesiumJS Ion account (free): https://ion.cesium.com/
- OpenAIP API key (free): https://www.openaip.net/users/clients

### Installation

```powershell
# Clone and enter project
git clone <repository-url>
cd airspace-visualizer

# Python setup
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Frontend setup
cd frontend
npm install
cd ..

# Configuration
cp configurations/config.example.yaml configurations/config.yaml
# Edit configurations/config.yaml — add your Cesium token and OpenAIP API key

# Download airspace data
python scripts/download_openaip.py --countries de
```

### Start the Application

```powershell
.\start.ps1          # Build frontend + start server at http://localhost:8000
.\start.ps1 -dev     # Dev mode with hot reload at http://localhost:5173
.\start.ps1 -build   # Force rebuild frontend then start server
```

Or manually:

```powershell
# Production
cd frontend && npm run build && cd ..
python -m backend.main

# Development (two terminals)
python -m backend.main                    # Terminal 1: backend on :8000
cd frontend && npm run dev                # Terminal 2: Vite dev server on :5173
```

## Configuration

Edit `configurations/config.yaml` to customize:

```yaml
cesium:
  token: "your-cesium-token-here"

openaip:
  api_key: "your-openaip-api-key-here"
  countries: ["de", "at", "ch"]

visualization:
  default_camera:
    longitude: 10.4515
    latitude: 51.1657
    height: 1000000

server:
  host: "0.0.0.0"
  port: 8000
```

## Loading Trajectory Data

Place trajectory files in `data/trajectories/` or drag-and-drop them onto the map.

**Supported formats:** Parquet (`.parquet`), CSV (`.csv`)

**Required columns** (names are flexible, case-insensitive):
- **Timestamp**: `timestamp`, `time`, `datetime`, `t`
- **Aircraft ID**: `icao24`, `icao`, `callsign`, `flight`, `aircraft_id`
- **Position**: `latitude`/`lat` and `longitude`/`lon`/`lng`
- **Altitude**: `altitude`/`alt` or `geoaltitude`/`geo_altitude`

**Optional columns:** `callsign`, `groundspeed`, `track`/`heading`, `vertical_rate`, `onground`

**Example CSV:**
```csv
timestamp,callsign,lat,lon,alt
2024-01-01T12:00:00,DLH123,52.5200,13.4050,35000
2024-01-01T12:01:00,DLH123,52.5300,13.4200,35500
```

To generate sample data: `python examples/create_sample_data.py`

## WebSocket API

Connect to `ws://localhost:8000/ws` for real-time updates.

```python
from backend.api.client import AirspaceClient

async with AirspaceClient("ws://localhost:8000/ws") as client:
    await client.send_position(icao24="abc123", latitude=52.52, longitude=13.40, altitude=35000)
```

See `examples/api_usage_example.py` for more.

## Security

Never commit API keys or tokens to version control. `configurations/config.yaml` is in `.gitignore`.

## Roadmap

- [x] OpenAIP data integration
- [x] Parquet/CSV trajectory visualization
- [x] WebSocket API with Python client
- [x] Custom trajectory styling (color, width, glow, opacity, ground track)
- [x] Airspace filtering, search, and per-airspace visibility
- [x] Drag-and-drop file upload
- [x] KML/KMZ layer support
- [x] Session save/load
- [x] TypeScript + Vite frontend with modular architecture
- [ ] Time-based filtering (time slider)
- [ ] Altitude filtering
- [ ] SID/STAR procedure visualization
- [ ] RabbitMQ live data integration

## License

[Add your license here]
