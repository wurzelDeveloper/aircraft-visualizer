"""
Test CSV trajectory loading functionality
"""

from backend.data.trajectory_loader import TrajectoryLoader
from pathlib import Path

def test_csv_loading():
    """Test loading the example CSV file"""
    
    # Create loader
    loader = TrajectoryLoader('data/trajectories')
    
    # Load example CSV
    print("Loading example_trajectory.csv...")
    df = loader.load_file('example_trajectory.csv')
    
    print(f"\nLoaded {len(df)} rows")
    print(f"Columns: {list(df.columns)}")
    print(f"\nFirst few rows:")
    print(df.head())
    
    # Get trajectories by aircraft
    print("\n" + "="*60)
    trajectories = loader.get_trajectories_by_aircraft(df)
    
    print(f"\nFound {len(trajectories)} aircraft:")
    for icao24, traj in trajectories.items():
        print(f"\n  {traj.callsign} ({icao24}):")
        print(f"    - Positions: {len(traj.positions)}")
        print(f"    - Time range: {traj.start_time} to {traj.end_time}")
        if traj.positions:
            first = traj.positions[0]
            last = traj.positions[-1]
            print(f"    - Start: lat={first.latitude:.4f}, lon={first.longitude:.4f}, alt={first.altitude}ft")
            print(f"    - End: lat={last.latitude:.4f}, lon={last.longitude:.4f}, alt={last.altitude}ft")

if __name__ == "__main__":
    test_csv_loading()
