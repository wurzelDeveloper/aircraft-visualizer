"""
Example script demonstrating how to use the Airspace Visualizer API
from another Python script.

This shows how to programmatically send aircraft positions to the
visualization system.
"""

from __future__ import annotations

import asyncio
import pandas as pd
import numpy as np
from datetime import datetime, timedelta
import sys
from pathlib import Path

# Add parent directory to path
sys.path.insert(0, str(Path(__file__).parent.parent))

from backend.api.client import AirspaceClient


async def example_send_single_position() -> None:
    """Example: Send a single aircraft position."""
    print("Example 1: Sending single position")
    
    async with AirspaceClient("ws://localhost:8000/ws") as client:
        await client.send_position(
            icao24="3c6444",
            latitude=52.5200,
            longitude=13.4050,
            altitude=35000,
            callsign="DLH123",
            groundspeed=450,
            track=90
        )
        print("✓ Sent position for DLH123")
        
        await asyncio.sleep(2)


async def example_send_multiple_positions() -> None:
    """Example: Send multiple aircraft positions."""
    print("\nExample 2: Sending multiple positions")
    
    async with AirspaceClient("ws://localhost:8000/ws") as client:
        # Define some aircraft
        aircraft = [
            {"icao24": "3c6444", "callsign": "DLH123", "lat": 52.5, "lon": 13.4},
            {"icao24": "4b1805", "callsign": "SWR456", "lat": 52.3, "lon": 13.6},
            {"icao24": "440237", "callsign": "AUA789", "lat": 52.7, "lon": 13.2},
        ]
        
        for ac in aircraft:
            await client.send_position(
                icao24=ac["icao24"],
                latitude=ac["lat"],
                longitude=ac["lon"],
                altitude=35000,
                callsign=ac["callsign"]
            )
            print(f"✓ Sent position for {ac['callsign']}")
        
        await asyncio.sleep(2)


async def example_simulate_trajectory() -> None:
    """Example: Simulate a moving aircraft."""
    print("\nExample 3: Simulating moving aircraft")
    
    async with AirspaceClient("ws://localhost:8000/ws") as client:
        # Simulate aircraft flying in a straight line
        start_lat, start_lon = 52.0, 13.0
        end_lat, end_lon = 53.0, 14.0
        
        steps = 20
        for i in range(steps):
            progress = i / steps
            lat = start_lat + (end_lat - start_lat) * progress
            lon = start_lon + (end_lon - start_lon) * progress
            
            await client.send_position(
                icao24="simulated",
                latitude=lat,
                longitude=lon,
                altitude=35000 + i * 100,
                callsign="SIM001",
                groundspeed=450,
                track=45
            )
            
            print(f"✓ Position {i+1}/{steps}: {lat:.3f}, {lon:.3f}")
            await asyncio.sleep(0.5)


async def example_send_dataframe() -> None:
    """Example: Send trajectory from pandas DataFrame."""
    print("\nExample 4: Sending trajectory from DataFrame")
    
    # Create sample trajectory data
    n_points = 50
    timestamps = pd.date_range(
        start=datetime.now(),
        periods=n_points,
        freq='1S'
    )
    
    # Create circular trajectory
    angles = np.linspace(0, 2 * np.pi, n_points)
    center_lat, center_lon = 52.5, 13.4
    radius = 0.1  # degrees
    
    df = pd.DataFrame({
        'timestamp': timestamps.astype(np.int64) / 1e9,  # Unix timestamp
        'icao24': 'circle1',
        'latitude': center_lat + radius * np.cos(angles),
        'longitude': center_lon + radius * np.sin(angles),
        'altitude': 30000 + 5000 * np.sin(angles * 2),
        'callsign': 'CIRC01',
        'groundspeed': 400,
        'track': (np.degrees(angles) + 90) % 360
    })
    
    print(f"Created trajectory with {len(df)} points")
    
    async with AirspaceClient("ws://localhost:8000/ws") as client:
        # Send trajectory (with small delay between positions)
        await client.send_trajectory_dataframe(df, delay=0.1)
        print("✓ Sent complete trajectory")


async def example_load_parquet_file() -> None:
    """Example: Load trajectory from parquet file."""
    print("\nExample 5: Loading trajectory from parquet file")
    
    async with AirspaceClient("ws://localhost:8000/ws") as client:
        # First, list available files
        print("Requesting trajectory list...")
        
        # Register handler for trajectory list response
        trajectory_files = []
        
        def handle_trajectory_list(data):
            trajectory_files.extend(data.get('files', []))
            print(f"Available trajectories: {data.get('files', [])}")
        
        client.on('trajectory_list', handle_trajectory_list)
        
        # Request list
        await client.list_trajectories()
        await asyncio.sleep(1)
        
        # Load first file if available
        if trajectory_files:
            file_to_load = trajectory_files[0]
            print(f"Loading trajectory: {file_to_load}")
            await client.load_trajectory(file_to_load)
            
            await asyncio.sleep(2)
            
            # Start playback
            print("Starting playback at 2x speed...")
            await client.start_playback(file_to_load, speed=2.0)
            
            # Let it play for a bit
            await asyncio.sleep(5)
            
            # Stop playback
            print("Stopping playback")
            await client.stop_playback()
        else:
            print("No trajectory files available")


async def example_custom_message_handler() -> None:
    """Example: Receive messages from server."""
    print("\nExample 6: Receiving server messages")
    
    client = AirspaceClient("ws://localhost:8000/ws")
    
    # Register handlers
    def on_config(data):
        print(f"Received config: {data.get('cesium_token', 'N/A')}")
    
    def on_error(data):
        print(f"Server error: {data.get('message')}")
    
    client.on('config', on_config)
    client.on('error', on_error)
    
    await client.connect()
    
    # Wait for initial messages
    await asyncio.sleep(2)
    
    # Send a position
    await client.send_position(
        icao24="test123",
        latitude=52.5,
        longitude=13.4,
        altitude=10000
    )
    
    await asyncio.sleep(1)
    await client.disconnect()


async def main() -> None:
    """Run all examples."""
    print("="*60)
    print("Airspace Visualizer API Examples")
    print("="*60)
    print("\nMake sure the server is running:")
    print("  python -m backend.main")
    print("\n" + "="*60 + "\n")
    
    try:
        # Run examples
        await example_send_single_position()
        await example_send_multiple_positions()
        await example_simulate_trajectory()
        await example_send_dataframe()
        await example_custom_message_handler()
        
        # Skip parquet example if no files available
        # await example_load_parquet_file()
        
        print("\n" + "="*60)
        print("All examples completed successfully!")
        print("="*60)
        
    except Exception as e:
        print(f"\n❌ Error: {e}")
        print("\nMake sure the visualization server is running:")
        print("  python -m backend.main")


if __name__ == "__main__":
    asyncio.run(main())
