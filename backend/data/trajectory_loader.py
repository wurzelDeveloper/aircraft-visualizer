"""
Trajectory data loader for Parquet and CSV files.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import List, Optional, Dict, Any, Union
import pandas as pd
import numpy as np
from backend.models import AircraftPosition, TrajectorySegment

logger = logging.getLogger(__name__)


class TrajectoryLoader:
    """Loads and processes trajectory data from Parquet and CSV files."""
    
    # Standard column name mappings (lowercase for case-insensitive matching)
    COLUMN_ALIASES = {
        'timestamp': ['timestamp', 'time', 'datetime', 'date_time', 't'],
        'icao24': ['icao24', 'icao', 'hex', 'aircraft_id', 'id'],
        'callsign': ['callsign', 'call_sign', 'flight', 'flight_id'],
        'latitude': ['latitude', 'lat'],
        'longitude': ['longitude', 'lon', 'long', 'lng'],
        'altitude': ['altitude', 'alt', 'baro_altitude', 'baroaltitude'],
        'geoaltitude': ['geoaltitude', 'geo_altitude', 'geometric_altitude', 'geom_alt'],
        'groundspeed': ['groundspeed', 'ground_speed', 'gs', 'speed'],
        'track': ['track', 'heading', 'course'],
        'vertical_rate': ['vertical_rate', 'vertrate', 'vert_rate', 'climb_rate', 'vs'],
        'onground': ['onground', 'on_ground', 'gnd'],
        'alert': ['alert'],
        'spi': ['spi'],
        'squawk': ['squawk', 'squawk_code']
    }
    
    def __init__(self, data_dir: Union[str, Path], column_mapping: Optional[Dict[str, str]] = None) -> None:
        """
        Initialize trajectory loader.
        
        Args:
            data_dir: Directory containing parquet/csv files
            column_mapping: Optional mapping of standard column names to actual column names
        """
        self.data_dir = Path(data_dir)
        self.column_mapping = column_mapping or {}
        
        if not self.data_dir.exists():
            logger.warning(f"Trajectory data directory does not exist: {self.data_dir}")
            self.data_dir.mkdir(parents=True, exist_ok=True)
    
    def _normalize_column_names(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Normalize column names to standard format.
        
        Args:
            df: DataFrame with original column names
            
        Returns:
            DataFrame with normalized column names
        """
        # Create lowercase mapping of current columns
        current_cols_lower = {col.lower(): col for col in df.columns}
        rename_map = {}
        
        # Try to match each standard column
        for std_name, aliases in self.COLUMN_ALIASES.items():
            # Check user-provided mapping first
            if std_name in self.column_mapping:
                user_col = self.column_mapping[std_name]
                if user_col in df.columns:
                    rename_map[user_col] = std_name
                    continue
            
            # Try to find matching alias
            for alias in aliases:
                if alias in current_cols_lower:
                    rename_map[current_cols_lower[alias]] = std_name
                    break
        
        df = df.rename(columns=rename_map)
        logger.info(f"Normalized columns: {list(rename_map.keys())} -> {list(rename_map.values())}")
        
        return df
    
    def _validate_required_columns(self, df: pd.DataFrame) -> None:
        """
        Validate that required columns are present.
        
        Args:
            df: DataFrame to validate
            
        Raises:
            ValueError: If required columns are missing
        """
        required = ['timestamp', 'latitude', 'longitude']
        missing = [col for col in required if col not in df.columns]
        
        # We need either icao24 or callsign
        if 'icao24' not in df.columns and 'callsign' not in df.columns:
            missing.append('icao24 or callsign')
        
        # We need at least one altitude column
        if 'altitude' not in df.columns and 'geoaltitude' not in df.columns:
            missing.append('altitude or geoaltitude')
        
        if missing:
            raise ValueError(
                f"Missing required columns: {missing}. "
                f"Available columns: {list(df.columns)}"
            )
    
    def _parse_timestamp(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Parse timestamp column to numeric format.
        
        Args:
            df: DataFrame with timestamp column
            
        Returns:
            DataFrame with numeric timestamp
        """
        if 'timestamp' not in df.columns:
            return df
        
        df = df.copy()
        
        # If already numeric, keep as is
        if pd.api.types.is_numeric_dtype(df['timestamp']):
            return df
        
        # Try to parse as datetime
        try:
            df['timestamp'] = pd.to_datetime(df['timestamp'])
            df['timestamp'] = df['timestamp'].astype(np.int64) / 1e9  # Convert to Unix timestamp
            logger.info("Converted timestamp column from datetime to Unix timestamp")
        except Exception as e:
            logger.warning(f"Could not parse timestamp column: {e}")
        
        return df
    
    def _add_missing_identifiers(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Add missing identifier columns (icao24 or callsign).
        
        Args:
            df: DataFrame potentially missing identifiers
            
        Returns:
            DataFrame with both icao24 and callsign columns
        """
        df = df.copy()
        
        # If icao24 is missing but callsign exists, use callsign as icao24
        if 'icao24' not in df.columns and 'callsign' in df.columns:
            df['icao24'] = df['callsign']
            logger.info("Using callsign as icao24 identifier")
        
        # If callsign is missing but icao24 exists, use icao24 as callsign
        if 'callsign' not in df.columns and 'icao24' in df.columns:
            df['callsign'] = df['icao24']
            logger.info("Using icao24 as callsign identifier")
        
        return df
    
    def _add_missing_altitude(self, df: pd.DataFrame) -> pd.DataFrame:
        """
        Ensure at least one altitude column exists.
        
        Args:
            df: DataFrame potentially missing altitude
            
        Returns:
            DataFrame with altitude column
        """
        df = df.copy()
        
        # If altitude is missing but geoaltitude exists, copy it
        if 'altitude' not in df.columns and 'geoaltitude' in df.columns:
            df['altitude'] = df['geoaltitude']
            logger.info("Using geoaltitude as altitude")
        
        # If geoaltitude is missing but altitude exists, copy it
        if 'geoaltitude' not in df.columns and 'altitude' in df.columns:
            df['geoaltitude'] = df['altitude']
            logger.info("Using altitude as geoaltitude")
        
        return df
    
    def load_file(self, file_path: Union[str, Path]) -> pd.DataFrame:
        """
        Load a parquet or CSV file.
        
        Args:
            file_path: Path to parquet or CSV file
            
        Returns:
            DataFrame with trajectory data
        """
        file_path = Path(file_path)
        
        if not file_path.is_absolute():
            file_path = self.data_dir / file_path
        
        if not file_path.exists():
            raise FileNotFoundError(f"File not found: {file_path}")
        
        logger.info(f"Loading trajectory data from {file_path}")
        
        # Load based on file extension
        suffix = file_path.suffix.lower()
        if suffix == '.parquet':
            df = pd.read_parquet(file_path)
        elif suffix in ['.csv', '.txt']:
            # Try common CSV delimiters
            df = pd.read_csv(file_path)
        else:
            raise ValueError(f"Unsupported file format: {suffix}. Supported: .parquet, .csv")
        
        logger.info(f"Loaded {len(df)} rows with columns: {list(df.columns)}")
        
        # Normalize column names
        df = self._normalize_column_names(df)
        
        # Validate required columns
        self._validate_required_columns(df)
        
        # Parse timestamp
        df = self._parse_timestamp(df)
        
        # Add missing identifiers
        df = self._add_missing_identifiers(df)
        
        # Add missing altitude
        df = self._add_missing_altitude(df)
        
        logger.info(f"Processed {len(df)} trajectory points for {df['icao24'].nunique()} aircraft")
        
        return df
    
    def load_parquet(self, file_path: Union[str, Path]) -> pd.DataFrame:
        """
        Load a parquet file (legacy method, redirects to load_file).
        
        Args:
            file_path: Path to parquet file
            
        Returns:
            DataFrame with trajectory data
        """
        return self.load_file(file_path)
    
    def get_trajectories_by_aircraft(
        self, 
        df: pd.DataFrame, 
        icao24: Optional[str] = None
    ) -> Dict[str, TrajectorySegment]:
        """
        Group trajectory data by aircraft.
        
        Args:
            df: DataFrame with trajectory data
            icao24: Optional specific aircraft to filter
            
        Returns:
            Dictionary mapping icao24 to TrajectorySegment
        """
        if icao24:
            df = df[df['icao24'] == icao24]
        
        trajectories = {}
        
        for aircraft_id, group in df.groupby('icao24'):
            # Sort by timestamp
            group = group.sort_values('timestamp')
            
            # Convert timestamps to float in bulk (vectorized)
            ts_col = group['timestamp']
            if hasattr(ts_col.iloc[0], 'timestamp'):
                group = group.copy()
                group['timestamp'] = ts_col.apply(lambda t: t.timestamp())

            # Build positions using to_dict (10-100x faster than iterrows)
            optional_cols = {'onground', 'alert', 'spi', 'squawk'}
            available_optional = optional_cols & set(group.columns)
            records = group.to_dict('records')

            positions = []
            for rec in records:
                try:
                    position = AircraftPosition(
                        timestamp=float(rec['timestamp']),
                        icao24=str(rec['icao24']),
                        latitude=float(rec['latitude']),
                        longitude=float(rec['longitude']),
                        altitude=float(rec['altitude']) if pd.notna(rec['altitude']) else None,
                        geoaltitude=float(rec['geoaltitude']) if pd.notna(rec['geoaltitude']) else None,
                        groundspeed=float(rec['groundspeed']) if pd.notna(rec['groundspeed']) else None,
                        track=float(rec['track']) if pd.notna(rec['track']) else None,
                        vertical_rate=float(rec['vertical_rate']) if pd.notna(rec['vertical_rate']) else None,
                        callsign=str(rec['callsign']).strip() if pd.notna(rec['callsign']) else None,
                        onground=bool(rec['onground']) if 'onground' in available_optional and pd.notna(rec['onground']) else None,
                        alert=bool(rec['alert']) if 'alert' in available_optional and pd.notna(rec['alert']) else None,
                        spi=bool(rec['spi']) if 'spi' in available_optional and pd.notna(rec['spi']) else None,
                        squawk=str(rec['squawk']) if 'squawk' in available_optional and pd.notna(rec['squawk']) else None
                    )
                    positions.append(position)
                except Exception as e:
                    logger.debug(f"Skipping position due to error: {e}")
                    continue
            
            if positions:
                trajectory = TrajectorySegment(
                    icao24=str(aircraft_id),
                    callsign=positions[0].callsign,
                    positions=positions,
                    start_time=positions[0].timestamp,
                    end_time=positions[-1].timestamp
                )
                trajectories[str(aircraft_id)] = trajectory
        
        logger.info(f"Created {len(trajectories)} trajectory segments")
        return trajectories
    
    def filter_by_time_range(
        self, 
        df: pd.DataFrame, 
        start_time: float, 
        end_time: float
    ) -> pd.DataFrame:
        """
        Filter trajectory data by time range.
        
        Args:
            df: DataFrame with trajectory data (timestamp should already be numeric)
            start_time: Start timestamp
            end_time: End timestamp
            
        Returns:
            Filtered DataFrame
        """
        # Ensure timestamp column is numeric (handle potential object/string types)
        if df['timestamp'].dtype == 'object':
            df = df.copy()
            df['timestamp'] = pd.to_numeric(df['timestamp'], errors='coerce')
        
        # Filter by timestamp range
        mask = (df['timestamp'] >= start_time) & (df['timestamp'] <= end_time)
        return df[mask]
    
    def filter_by_bounding_box(
        self, 
        df: pd.DataFrame,
        min_lat: float,
        max_lat: float,
        min_lon: float,
        max_lon: float
    ) -> pd.DataFrame:
        """
        Filter trajectory data by geographic bounding box.
        
        Args:
            df: DataFrame with trajectory data
            min_lat: Minimum latitude
            max_lat: Maximum latitude
            min_lon: Minimum longitude
            max_lon: Maximum longitude
            
        Returns:
            Filtered DataFrame
        """
        return df[
            (df['latitude'] >= min_lat) &
            (df['latitude'] <= max_lat) &
            (df['longitude'] >= min_lon) &
            (df['longitude'] <= max_lon)
        ]
    
    def interpolate_trajectory(
        self, 
        trajectory: TrajectorySegment, 
        interval_seconds: float = 1.0
    ) -> TrajectorySegment:
        """
        Interpolate trajectory to regular time intervals.
        
        Args:
            trajectory: TrajectorySegment to interpolate
            interval_seconds: Time interval between interpolated points
            
        Returns:
            New TrajectorySegment with interpolated positions
        """
        if len(trajectory.positions) < 2:
            return trajectory
        
        # Create DataFrame from positions
        data = [pos.model_dump() for pos in trajectory.positions]
        df = pd.DataFrame(data)
        df = df.sort_values('timestamp')
        
        # Create new time index
        start_time = df['timestamp'].min()
        end_time = df['timestamp'].max()
        new_times = np.arange(start_time, end_time, interval_seconds)
        
        # Interpolate numeric columns
        numeric_cols = ['latitude', 'longitude', 'altitude', 'geoaltitude', 
                       'groundspeed', 'track', 'vertical_rate']
        
        interpolated_data = {'timestamp': new_times}
        
        for col in numeric_cols:
            if col in df.columns:
                interpolated_data[col] = np.interp(
                    new_times, 
                    df['timestamp'], 
                    df[col].fillna(method='ffill').fillna(method='bfill')
                )
        
        # Forward-fill string columns
        interpolated_data['icao24'] = trajectory.icao24
        interpolated_data['callsign'] = trajectory.callsign
        
        # Create new positions
        new_positions = []
        for i in range(len(new_times)):
            pos_data = {col: interpolated_data[col][i] if isinstance(interpolated_data[col], np.ndarray) 
                       else interpolated_data[col] for col in interpolated_data}
            new_positions.append(AircraftPosition(**pos_data))
        
        return TrajectorySegment(
            icao24=trajectory.icao24,
            callsign=trajectory.callsign,
            positions=new_positions,
            start_time=new_times[0],
            end_time=new_times[-1]
        )
    
    def list_available_files(self) -> List[Path]:
        """
        List all available parquet and CSV files in the data directory.
        
        Returns:
            List of trajectory file paths
        """
        files = []
        files.extend(self.data_dir.glob("*.parquet"))
        files.extend(self.data_dir.glob("*.csv"))
        return sorted(files)
