# Quick Start Guide

Get the Airspace Visualizer running in minutes.

## Prerequisites

- Python 3.13+
- Node.js 18+ and npm
- Modern web browser (Chrome, Firefox, Edge)

## Step 1: Install Dependencies

```powershell
# Python
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt

# Frontend
cd frontend
npm install
cd ..
```

## Step 2: Configure API Keys

1. Copy the example config:
   ```powershell
   cp configurations/config.example.yaml configurations/config.yaml
   ```

2. Edit `configurations/config.yaml` and add:
   - **Cesium Ion token** — sign up free at https://ion.cesium.com/, go to "Access Tokens"
   - **OpenAIP API key** — sign up free at https://www.openaip.net/users/clients

## Step 3: Download Airspace Data

```powershell
python scripts/download_openaip.py --countries de
```

For multiple countries: `python scripts/download_openaip.py --countries de at ch fr`

## Step 4: (Optional) Generate Sample Trajectories

```powershell
python examples/create_sample_data.py
```

Creates sample parquet files in `data/trajectories/`.

## Step 5: Start

```powershell
.\start.ps1
```

This builds the frontend and starts the server. Open **http://localhost:8000** in your browser.

For development with hot reload:
```powershell
.\start.ps1 -dev
```
Then open **http://localhost:5173** (Vite proxies API calls to the backend).

## Step 6: Explore

- **Toggle layers** using checkboxes in the control panel (airports, airspaces, navaids)
- **Load trajectories** from the dropdown or drag-and-drop a `.parquet`/`.csv` file onto the map
- **Search airspaces** using the search box in the Airspaces panel
- **Toggle aircraft** visibility individually in the Aircraft panel
- **Load KML** layers via URL or file in the KML panel
- **Save/load sessions** using the buttons at the top of the control panel
- **Hover** over entities for info tooltips, **click** trajectories to highlight them

## Troubleshooting

| Problem | Solution |
|---------|----------|
| Server won't start | Check that venv is activated and `configurations/config.yaml` exists |
| No airspace data | Run `python scripts/download_openaip.py --countries de` |
| Cesium token error | Get a free token from https://ion.cesium.com/ and update config |
| "Disconnected" status | Make sure the server is running; check http://localhost:8000/api/health |
| Empty trajectory dropdown | Place files in `data/trajectories/` or run `python examples/create_sample_data.py` |
| Frontend changes not showing | Run `.\start.ps1 -build` to rebuild, or use `.\start.ps1 -dev` for hot reload |

## Configuration Tips

### Change Default Camera Position

```yaml
visualization:
  default_camera:
    longitude: 10.4515  # Your longitude
    latitude: 51.1657   # Your latitude
    height: 1000000     # Height in meters
```

### Add More Countries

```yaml
openaip:
  countries: ["de", "at", "ch", "fr"]
```

Then re-download: `python scripts/download_openaip.py`
