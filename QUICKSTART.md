# Quick Start Guide

This guide will help you get the Airspace Visualizer up and running in minutes.

## Prerequisites

- Python 3.13 installed
- Modern web browser (Chrome, Firefox, Edge)
- Internet connection (for initial setup and CesiumJS)

## Step 1: Install Dependencies

Open PowerShell in the project directory and run:

```powershell
# Create virtual environment
python -m venv venv

# Activate virtual environment
.\venv\Scripts\Activate.ps1

# Install dependencies
pip install -r requirements.txt
```

## Step 2: Get Cesium Ion Token

1. Go to https://ion.cesium.com/
2. Sign up for a free account
3. Go to "Access Tokens" and copy your default token
4. Open `config.yaml` and replace `YOUR_CESIUM_ION_TOKEN_HERE` with your token

## Step 3: Download Airspace Data

Download OpenAIP data for Germany (or your country of interest):

```powershell
python scripts\download_openaip.py --countries de
```

For multiple countries:
```powershell
python scripts\download_openaip.py --countries de at ch fr
```

## Step 4: (Optional) Generate Sample Trajectory Data

Create sample trajectory files for testing:

```powershell
python examples\create_sample_data.py
```

This will create three sample parquet files in `data/trajectories/`:
- `sample_circular_berlin.parquet` - Circular flight pattern over Berlin
- `sample_munich_hamburg.parquet` - Straight flight from Munich to Hamburg
- `sample_multi_frankfurt.parquet` - Multiple aircraft around Frankfurt

## Step 5: Start the Server

```powershell
python -m backend.main
```

You should see:
```
INFO: Airspace Visualizer API Starting
INFO: OpenAIP cache: data/cache/openaip
INFO: Available OpenAIP data: ['DE']
INFO: Starting server on 0.0.0.0:8000
```

## Step 6: Open the Visualizer

Open your web browser and go to:
```
http://localhost:8000
```

You should see:
- A 3D globe powered by Cesium
- A control panel on the left
- Green "Connected" status indicator

## Step 7: Explore Features

### View Airspace Data

The visualizer automatically loads airspace data on startup. You should see:
- **Airports** (cyan dots with ICAO codes)
- **Airspaces** (yellow polygons)
- **Navaids** (magenta dots)

Toggle layers on/off using the checkboxes in the control panel.

### Load and Play Trajectories

1. In the "Trajectories" section, select a file from the dropdown
2. Click "Load" to load the trajectory
3. Click "▶ Play" to animate the aircraft movement
4. Adjust playback speed with the slider
5. Click "■ Stop" to stop playback

### Interactive Features

- **Mouse Controls**:
  - Left click + drag: Rotate the globe
  - Right click + drag: Pan the view
  - Scroll wheel: Zoom in/out
  - Click on airports/airspaces: Show info panel

- **Display Options**:
  - Show/hide aircraft labels
  - Show/hide trajectory trails

## Using the API from Python

### Example 1: Send a Single Position

```python
import asyncio
from backend.api.client import AirspaceClient

async def send_position():
    async with AirspaceClient("ws://localhost:8000/ws") as client:
        await client.send_position(
            icao24="abc123",
            latitude=52.5200,
            longitude=13.4050,
            altitude=35000,
            callsign="DLH123"
        )

asyncio.run(send_position())
```

### Example 2: Load and Play a Trajectory

```python
async def play_trajectory():
    async with AirspaceClient() as client:
        # Load trajectory
        await client.load_trajectory("sample_circular_berlin.parquet")
        
        # Start playback at 2x speed
        await client.start_playback("sample_circular_berlin.parquet", speed=2.0)
        
        # Wait for playback
        await asyncio.sleep(30)
        
        # Stop playback
        await client.stop_playback()

asyncio.run(play_trajectory())
```

### Run Complete Examples

```powershell
python examples\api_usage_example.py
```

## Troubleshooting

### Server won't start

**Error**: `FileNotFoundError: Configuration file not found`
- Make sure you're in the project root directory
- Check that `config.yaml` exists

**Error**: Module import errors
- Make sure you activated the virtual environment
- Run `pip install -r requirements.txt` again

### No airspace data visible

**Issue**: Map loads but no airports/airspaces shown
- Check the counts in the control panel
- If counts are 0, download OpenAIP data: `python scripts\download_openaip.py --countries de`
- Check server logs for errors

### Cesium token error

**Error**: "Invalid access token" or terrain not loading
- Get a free token from https://ion.cesium.com/
- Update `config.yaml` with your token
- Restart the server

### WebSocket connection fails

**Issue**: "Disconnected" status in UI
- Make sure the server is running
- Check if port 8000 is blocked by firewall
- Try accessing http://localhost:8000/api/health in browser

### Trajectory files not loading

**Issue**: Dropdown is empty
- Create sample data: `python examples\create_sample_data.py`
- Or place your own parquet files in `data/trajectories/`
- Files must have required columns (see README)

## Next Steps

1. **Add your own trajectory data**: Place parquet files in `data/trajectories/`
2. **Configure for your region**: Edit `config.yaml` to change countries and camera position
3. **Integrate with your tools**: Use the Python client API in your scripts
4. **Set up RabbitMQ**: For live data streaming (see README)

## Getting Help

- Check the main README.md for detailed documentation
- Review example scripts in `examples/`
- Check server logs for error messages
- Ensure all dependencies are installed

## Configuration Tips

### Change Default Camera Position

Edit `config.yaml`:
```yaml
visualization:
  default_camera:
    longitude: 10.4515  # Your longitude
    latitude: 51.1657   # Your latitude
    height: 1000000     # Height in meters
```

### Add More Countries

Edit `config.yaml`:
```yaml
openaip:
  countries:
    - "de"  # Germany
    - "at"  # Austria
    - "ch"  # Switzerland
    - "fr"  # France
```

Then download: `python scripts\download_openaip.py`

### Adjust Server Settings

Edit `config.yaml`:
```yaml
server:
  host: "0.0.0.0"      # Listen on all interfaces
  port: 8000           # Port number
  debug: true          # Enable debug mode
```

---

**You're all set!** Enjoy visualizing airspace data with the Airspace Visualizer! 🛫
