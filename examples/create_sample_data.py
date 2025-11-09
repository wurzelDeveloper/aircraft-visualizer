"""
Example: Create a sample trajectory parquet file for testing.

This script generates synthetic aircraft trajectory data and saves it
as a parquet file that can be loaded in the visualizer.
"""

from __future__ import annotations

import pandas as pd
import numpy as np
from datetime import datetime, timedelta
from pathlib import Path
from typing import Optional


def generate_circular_trajectory(
    icao24: str,
    callsign: str,
    center_lat: float,
    center_lon: float,
    radius: float,
    altitude: float,
    num_points: int = 100
) -> pd.DataFrame:
    """Generate a circular flight trajectory."""
    
    # Generate timestamps (1 second intervals)
    start_time = datetime(2024, 11, 9, 12, 0, 0)
    timestamps = [start_time + timedelta(seconds=i) for i in range(num_points)]
    
    # Generate circular path
    angles = np.linspace(0, 2 * np.pi, num_points)
    
    # Calculate positions
    lats = center_lat + radius * np.cos(angles)
    lons = center_lon + radius * np.sin(angles)
    alts = altitude + 1000 * np.sin(angles * 2)  # Slight altitude variation
    
    # Calculate track (heading)
    tracks = (np.degrees(angles) + 90) % 360
    
    # Create DataFrame
    df = pd.DataFrame({
        'timestamp': [t.timestamp() for t in timestamps],
        'icao24': icao24,
        'latitude': lats,
        'longitude': lons,
        'altitude': alts,
        'geoaltitude': alts + 50,  # Slight difference
        'groundspeed': 400.0,
        'track': tracks,
        'track_unwrapped': tracks,
        'vertical_rate': np.gradient(alts) * 60,  # ft/min
        'callsign': callsign,
        'onground': False,
        'alert': False,
        'spi': False,
        'squawk': '1000',
        'lastcontact': [t.timestamp() for t in timestamps],
        'serials': 0,
        'hour': start_time.hour
    })
    
    return df


def generate_straight_trajectory(
    icao24: str,
    callsign: str,
    start_lat: float,
    start_lon: float,
    end_lat: float,
    end_lon: float,
    altitude: float,
    num_points: int = 100
) -> pd.DataFrame:
    """Generate a straight-line flight trajectory."""
    
    start_time = datetime(2024, 11, 9, 12, 0, 0)
    timestamps = [start_time + timedelta(seconds=i*10) for i in range(num_points)]
    
    # Interpolate between start and end
    progress = np.linspace(0, 1, num_points)
    lats = start_lat + (end_lat - start_lat) * progress
    lons = start_lon + (end_lon - start_lon) * progress
    
    # Calculate track angle
    track = np.degrees(np.arctan2(end_lon - start_lon, end_lat - start_lat)) % 360
    
    # Climbing at start, descending at end
    alts = altitude + 10000 * np.sin(progress * np.pi)
    
    df = pd.DataFrame({
        'timestamp': [t.timestamp() for t in timestamps],
        'icao24': icao24,
        'latitude': lats,
        'longitude': lons,
        'altitude': alts,
        'geoaltitude': alts + 50,
        'groundspeed': 450.0,
        'track': track,
        'track_unwrapped': track,
        'vertical_rate': np.gradient(alts) * 6,  # ft/min
        'callsign': callsign,
        'onground': False,
        'alert': False,
        'spi': False,
        'squawk': '2000',
        'lastcontact': [t.timestamp() for t in timestamps],
        'serials': 0,
        'hour': start_time.hour
    })
    
    return df


def main(output_dir: Optional[Path] = None) -> None:
    """Generate sample trajectory files."""
    
    # Create output directory
    output_dir = Path(__file__).parent.parent / "data" / "trajectories"
    output_dir.mkdir(parents=True, exist_ok=True)
    
    print("Generating sample trajectory files...\n")
    
    # Generate circular trajectory
    print("1. Circular trajectory (Berlin area)")
    df_circle = generate_circular_trajectory(
        icao24="3c6444",
        callsign="DLH123",
        center_lat=52.5200,  # Berlin
        center_lon=13.4050,
        radius=0.2,  # ~20km
        altitude=30000,
        num_points=200
    )
    
    output_file = output_dir / "sample_circular_berlin.parquet"
    df_circle.to_parquet(output_file)
    print(f"   ✓ Created: {output_file}")
    print(f"     Points: {len(df_circle)}, Aircraft: {df_circle['icao24'].nunique()}\n")
    
    # Generate straight trajectory
    print("2. Straight trajectory (Munich to Hamburg)")
    df_straight = generate_straight_trajectory(
        icao24="4b1805",
        callsign="SWR456",
        start_lat=48.3537,  # Munich
        start_lon=11.7750,
        end_lat=53.5511,    # Hamburg
        end_lon=9.9937,
        altitude=35000,
        num_points=150
    )
    
    output_file = output_dir / "sample_munich_hamburg.parquet"
    df_straight.to_parquet(output_file)
    print(f"   ✓ Created: {output_file}")
    print(f"     Points: {len(df_straight)}, Aircraft: {df_straight['icao24'].nunique()}\n")
    
    # Generate multi-aircraft scenario
    print("3. Multi-aircraft scenario (Frankfurt area)")
    
    trajectories = []
    
    # Aircraft 1: Holding pattern
    trajectories.append(generate_circular_trajectory(
        "3e4a5b", "DLH234", 50.0379, 8.5622, 0.15, 25000, 150
    ))
    
    # Aircraft 2: Approach
    trajectories.append(generate_straight_trajectory(
        "4ca2d6", "AFR567", 50.5, 8.0, 50.0379, 8.5622, 20000, 100
    ))
    
    # Aircraft 3: Departure
    trajectories.append(generate_straight_trajectory(
        "440237", "AUA890", 50.0379, 8.5622, 49.5, 9.0, 15000, 100
    ))
    
    df_multi = pd.concat(trajectories, ignore_index=True)
    df_multi = df_multi.sort_values('timestamp')
    
    output_file = output_dir / "sample_multi_frankfurt.parquet"
    df_multi.to_parquet(output_file)
    print(f"   ✓ Created: {output_file}")
    print(f"     Points: {len(df_multi)}, Aircraft: {df_multi['icao24'].nunique()}\n")
    
    print("="*60)
    print("Sample trajectory files generated successfully!")
    print(f"Location: {output_dir.absolute()}")
    print("="*60)
    print("\nYou can now load these files in the visualizer:")
    print("1. Start the server: python -m backend.main")
    print("2. Open http://localhost:8000 in your browser")
    print("3. Select a trajectory file from the dropdown and click 'Load'")


if __name__ == "__main__":
    main()
