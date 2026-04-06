"""
Main FastAPI application entry point.
"""

from __future__ import annotations

import argparse
import logging
from pathlib import Path
from typing import Dict, Any, Union
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, UploadFile, File, HTTPException, Body
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
import uvicorn
import uuid
import shutil

from backend.api.websocket_manager import ConnectionManager
from backend.api.websocket_handler import WebSocketHandler
from backend.data.openaip_loader import OpenAIPLoader
from backend.data.trajectory_loader import TrajectoryLoader
from backend.utils.config import load_config

# Setup logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# Global config variable (will be set in main())
config: Dict[str, Any] = {}

# Load config at module level for uvicorn reload compatibility
import sys
if '--config' in sys.argv or '-c' in sys.argv:
    try:
        idx = sys.argv.index('--config') if '--config' in sys.argv else sys.argv.index('-c')
        config_path = sys.argv[idx + 1]
    except (IndexError, ValueError):
        config_path = 'configurations/config.yaml'
else:
    config_path = 'configurations/config.yaml'

try:
    config = load_config(config_path)
except FileNotFoundError:
    logger.warning(f"Config file not found: {config_path}, using empty config")
    config = {}

# Global components (will be initialized in lifespan)
connection_manager: ConnectionManager = None
openaip_loader: OpenAIPLoader = None
trajectory_loader: TrajectoryLoader = None
ws_handler: WebSocketHandler = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan events."""
    global connection_manager, openaip_loader, trajectory_loader, ws_handler
    
    # Initialize components
    connection_manager = ConnectionManager()

    # Select data source
    data_source = config.get('data_source', 'openaip')
    if data_source == 'aixm':
        from backend.data.aixm_loader import AixmLoader
        data_loader = AixmLoader(
            config['aixm']['data_dir'],
            config['aixm'].get('cache_dir', 'data/cache/aixm'),
            airspace_name_filter=config.get('openaip', {}).get('airspace_name_filter', []),
            reporting_point_airport_filter=config.get('openaip', {}).get('reporting_point_airport_filter', []),
        )
        logger.info(f"Using AIXM data source: {config['aixm']['data_dir']}")
    else:
        data_loader = OpenAIPLoader(
            config['openaip']['cache_dir'],
            airspace_name_filter=config['openaip'].get('airspace_name_filter', []),
            reporting_point_airport_filter=config['openaip'].get('reporting_point_airport_filter', [])
        )
        logger.info("Using OpenAIP data source")

    trajectory_loader = TrajectoryLoader(
        config['trajectories']['data_dir'],
        config['trajectories'].get('columns')
    )
    ws_handler = WebSocketHandler(
        connection_manager,
        data_loader,
        trajectory_loader,
        config
    )
    
    # Startup
    logger.info("="*50)
    logger.info("Airspace Visualizer API Starting")
    logger.info(f"Data source: {data_source}")
    logger.info("="*50)
    if data_source == 'aixm':
        logger.info(f"AIXM data dir: {config['aixm']['data_dir']}")
    else:
        logger.info(f"OpenAIP cache: {config['openaip']['cache_dir']}")
        logger.info(f"Countries: {config['openaip']['countries']}")
    logger.info(f"Trajectory data: {config['trajectories']['data_dir']}")

    # Check if data exists
    available_countries = data_loader.get_available_countries()
    if available_countries:
        logger.info(f"Available OpenAIP data: {available_countries}")
    else:
        logger.warning("No OpenAIP data found. Run: python scripts/download_openaip.py")
    
    logger.info("="*50)
    
    yield
    
    # Shutdown
    logger.info("Shutting down Airspace Visualizer API")


# Initialize FastAPI app with lifespan
app = FastAPI(
    title="Airspace Visualizer API",
    description="WebSocket API for real-time airspace and trajectory visualization",
    version="0.1.0",
    lifespan=lifespan
)

# Mount frontend static files
# In production, serve from frontend/dist/ (Vite build output)
# In development, use Vite dev server with proxy to this backend
frontend_dist_path = Path(__file__).parent.parent / "frontend" / "dist"
frontend_path = Path(__file__).parent.parent / "frontend"

if frontend_dist_path.exists():
    # Production: serve built files from dist/
    app.mount("/assets", StaticFiles(directory=str(frontend_dist_path / "assets")), name="assets")
    cesium_path = frontend_dist_path / "cesium"
    if cesium_path.exists():
        app.mount("/cesium", StaticFiles(directory=str(cesium_path)), name="cesium")
elif frontend_path.exists():
    # Fallback: serve raw frontend files (legacy mode)
    app.mount("/static", StaticFiles(directory=str(frontend_path)), name="static")


@app.get("/", response_model=None)
async def root():
    """Serve the main frontend application."""
    # Try production build first
    dist_index = frontend_dist_path / "index.html"
    if dist_index.exists():
        return FileResponse(dist_index)
    # Fallback to source index.html
    index_file = frontend_path / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    return {"message": "Airspace Visualizer API", "status": "running", "version": "0.1.0"}


@app.get("/api/health")
async def health_check() -> Dict[str, Any]:
    """Health check endpoint."""
    return {
        "status": "healthy",
        "active_connections": connection_manager.get_connection_count(),
        "config": {
            "countries": config['openaip']['countries'],
            "trajectory_dir": config['trajectories']['data_dir']
        }
    }


@app.get("/api/info")
async def get_info() -> Dict[str, Any]:
    """Get API information."""
    available_countries = openaip_loader.get_available_countries()
    available_trajectories = trajectory_loader.list_available_files()
    
    return {
        "version": "0.1.0",
        "websocket_url": "/ws",
        "available_countries": available_countries,
        "available_trajectories": [str(f.name) for f in available_trajectories],
        "active_connections": connection_manager.get_connection_count()
    }


@app.post("/api/upload_trajectory")
async def upload_trajectory(file: UploadFile = File(...)) -> Dict[str, Any]:
    """
    Upload a trajectory file (Parquet or CSV).
    
    Args:
        file: Uploaded file (must be .parquet or .csv)
        
    Returns:
        Dict with filename and status
    """
    # Validate file type
    filename = file.filename.lower()
    if not (filename.endswith('.parquet') or filename.endswith('.csv')):
        raise HTTPException(
            status_code=400,
            detail="Invalid file type. Only .parquet and .csv files are supported."
        )
    
    # Create trajectory directory if it doesn't exist
    trajectory_dir = Path(config['trajectories']['data_dir'])
    trajectory_dir.mkdir(parents=True, exist_ok=True)
    
    # Save uploaded file
    file_path = trajectory_dir / file.filename
    
    try:
        with file_path.open('wb') as f:
            shutil.copyfileobj(file.file, f)
        
        logger.info(f"Uploaded trajectory file: {file.filename} ({file_path.stat().st_size} bytes)")
        
        return {
            "status": "success",
            "filename": file.filename,
            "size": file_path.stat().st_size,
            "path": str(file_path)
        }
        
    except Exception as e:
        logger.error(f"Error uploading file: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to upload file: {str(e)}")
    finally:
        file.file.close()


@app.get("/api/kml/{file_path:path}")
async def serve_kml_file(file_path: str):
    """
    Serve KML/KMZ files from the data/kml directory.
    
    Args:
        file_path: Relative path to KML file within data/kml directory
        
    Returns:
        FileResponse with the KML file
    """
    # Security: Ensure path doesn't escape the kml directory
    if ".." in file_path or file_path.startswith("/"):
        raise HTTPException(status_code=400, detail="Invalid file path")
    
    # Construct full path
    base_path = Path(__file__).parent.parent / "data" / "kml"
    full_path = base_path / file_path
    
    # Verify file exists and is within the kml directory
    try:
        full_path = full_path.resolve()
        base_path = base_path.resolve()
        
        if not str(full_path).startswith(str(base_path)):
            raise HTTPException(status_code=403, detail="Access denied")
        
        if not full_path.exists():
            raise HTTPException(status_code=404, detail="File not found")
        
        # Determine content type
        content_type = "application/vnd.google-earth.kml+xml"
        if full_path.suffix.lower() == ".kmz":
            content_type = "application/vnd.google-earth.kmz"
        
        return FileResponse(
            full_path,
            media_type=content_type,
            headers={"Content-Disposition": f'inline; filename="{full_path.name}"'}
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error serving KML file: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/view/camera")
async def set_camera(
    position: Dict[str, float] = Body(..., description="Camera position (x, y, z)"),
    orientation: Dict[str, float] = Body(..., description="Camera orientation (heading, pitch, roll)")
):
    """Set camera position and orientation."""
    await connection_manager.broadcast({
        "type": "set_camera",
        "data": {
            "position": position,
            "orientation": orientation
        }
    })
    return {"status": "success"}


@app.post("/api/view/airspaces")
async def set_airspaces(
    visible_ids: list[str] = Body(..., description="List of airspace IDs to show")
):
    """Set visible airspaces."""
    await connection_manager.broadcast({
        "type": "set_airspaces",
        "data": {
            "visible_ids": visible_ids
        }
    })
    return {"status": "success"}


@app.post("/api/view/aircraft")
async def set_aircraft(
    visible_callsigns: list[str] = Body(..., description="List of aircraft callsigns to show")
):
    """Set visible aircraft."""
    await connection_manager.broadcast({
        "type": "set_aircraft",
        "data": {
            "visible_callsigns": visible_callsigns
        }
    })
    return {"status": "success"}


@app.post("/api/view/config")
async def set_config(
    config: Dict[str, Any] = Body(..., description="Full configuration object")
):
    """Apply full configuration."""
    await connection_manager.broadcast({
        "type": "set_config",
        "data": config
    })
    return {"status": "success"}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """
    WebSocket endpoint for real-time communication.
    
    Supported message types:
    - load_trajectory: Load trajectory from parquet file
    - start_playback: Start trajectory playback
    - stop_playback: Stop trajectory playback
    - send_position: Send individual aircraft position
    - list_trajectories: List available trajectory files
    """
    client_id = str(uuid.uuid4())
    await ws_handler.handle_connection(websocket, client_id)


def main() -> None:
    """Run the application."""
    global config
    
    # Parse command line arguments
    parser = argparse.ArgumentParser(description='Airspace Visualizer Backend Server')
    parser.add_argument(
        '--config',
        '-c',
        type=str,
        default='configurations/config.yaml',
        help='Path to configuration file (default: configurations/config.yaml)'
    )
    args = parser.parse_args()
    
    # Load configuration
    try:
        config = load_config(args.config)
        logger.info(f"Loaded configuration from: {args.config}")
    except FileNotFoundError as e:
        logger.error(f"Configuration file not found: {args.config}")
        logger.error("Please create a configuration file or specify a valid path with --config")
        return
    
    host = config['server']['host']
    port = config['server']['port']
    debug = config['server'].get('debug', False)
    
    logger.info(f"Starting server on {host}:{port}")
    
    uvicorn.run(
        "backend.main:app",
        host=host,
        port=port,
        reload=debug,
        log_level="info"
    )


if __name__ == "__main__":
    main()
