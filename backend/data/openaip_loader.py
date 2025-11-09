"""
OpenAIP data loader.
Loads cached OpenAIP data and provides it in GeoJSON format.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Dict, List, Optional, Union
from backend.models import AirspaceData, AirspaceFeature

logger = logging.getLogger(__name__)


class OpenAIPLoader:
    """Loads OpenAIP data from cache."""
    
    def __init__(
        self, 
        cache_dir: Union[str, Path], 
        airspace_name_filter: Optional[List[str]] = None,
        reporting_point_airport_filter: Optional[List[str]] = None
    ) -> None:
        """
        Initialize loader with cache directory.
        
        Args:
            cache_dir: Directory containing cached OpenAIP files
            airspace_name_filter: Optional list of name filters for airspaces
            reporting_point_airport_filter: Optional list of airport ICAO codes for reporting points
        """
        self.cache_dir = Path(cache_dir)
        self.airspace_name_filter = airspace_name_filter or []
        self.reporting_point_airport_filter = reporting_point_airport_filter or []
        if not self.cache_dir.exists():
            logger.warning(f"Cache directory does not exist: {self.cache_dir}")
            self.cache_dir.mkdir(parents=True, exist_ok=True)
    
    def load_airports(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """
        Load airport data for specified countries.
        
        Args:
            countries: List of country codes. If None, loads all available.
            
        Returns:
            AirspaceData containing airport features
        """
        return self._load_data_type('airports', countries)
    
    def load_airspaces(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """
        Load airspace data for specified countries.
        
        Args:
            countries: List of country codes. If None, loads all available.
            
        Returns:
            AirspaceData containing all airspace features with default visibility metadata
        """
        data = self._load_data_type('airspaces', countries)
        
        # Mark which airspaces should be visible by default based on name filter
        if self.airspace_name_filter:
            matched_ids = []
            
            for feature in data.features:
                # Access properties as attribute (Pydantic model), not dict
                name = feature.properties.get('name', '')
                airspace_id = feature.properties.get('_id', '')
                
                # Check if name contains any of the filter strings (case-insensitive)
                if any(filter_str.lower() in name.lower() for filter_str in self.airspace_name_filter):
                    matched_ids.append(airspace_id)
            
            if data.metadata is None:
                data.metadata = {}
            data.metadata['default_visible_ids'] = matched_ids
            data.metadata['filter'] = self.airspace_name_filter
            
            logger.info(
                f"Airspace filter applied: {len(matched_ids)} of {len(data.features)} "
                f"airspaces match filter {self.airspace_name_filter}"
            )
        
        return data
    
    def load_navaids(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """
        Load navaid data for specified countries.
        
        Args:
            countries: List of country codes. If None, loads all available.
            
        Returns:
            AirspaceData containing navaid features
        """
        return self._load_data_type('navaids', countries)
    
    def load_reporting_points(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """
        Load reporting point data for specified countries.
        
        Args:
            countries: List of country codes. If None, loads all available.
            
        Returns:
            AirspaceData containing all reporting point features with default visibility metadata
        """
        data = self._load_data_type('reporting-points', countries)
        
        # Mark which reporting points should be visible by default based on airport filter
        if self.reporting_point_airport_filter:
            # First, load airports to get the mapping of ICAO codes to IDs
            airports_data = self.load_airports(countries)
            
            # Create mapping: ICAO code -> airport _id
            icao_to_id = {}
            for airport_feature in airports_data.features:
                icao_code = airport_feature.properties.get('icaoCode')
                airport_id = airport_feature.properties.get('_id')
                if icao_code and airport_id:
                    icao_to_id[icao_code] = airport_id
            
            # Get the airport IDs we want to filter by
            target_airport_ids = [
                icao_to_id[icao] 
                for icao in self.reporting_point_airport_filter 
                if icao in icao_to_id
            ]
            
            if target_airport_ids:
                matched_ids = []
                
                for feature in data.features:
                    # Check if this reporting point is associated with any of the target airports
                    airport_refs = feature.properties.get('airports', [])
                    rp_id = feature.properties.get('_id', '')
                    
                    if any(airport_id in target_airport_ids for airport_id in airport_refs):
                        matched_ids.append(rp_id)
                
                if data.metadata is None:
                    data.metadata = {}
                data.metadata['default_visible_ids'] = matched_ids
                data.metadata['filter_airports'] = self.reporting_point_airport_filter
                
                logger.info(
                    f"Reporting point filter applied: {len(matched_ids)} of {len(data.features)} "
                    f"reporting points match airports {self.reporting_point_airport_filter}"
                )
        
        return data
    
    def load_all(self, countries: Optional[List[str]] = None) -> Dict[str, AirspaceData]:
        """
        Load all data types for specified countries.
        
        Args:
            countries: List of country codes. If None, loads all available.
            
        Returns:
            Dictionary with keys 'airports', 'airspaces', 'navaids', 'reporting-points'
        """
        return {
            'airports': self.load_airports(countries),
            'airspaces': self.load_airspaces(countries),
            'navaids': self.load_navaids(countries),
            'reporting-points': self.load_reporting_points(countries)
        }
    
    def _load_data_type(self, data_type: str, countries: Optional[List[str]] = None) -> AirspaceData:
        """
        Load a specific data type.
        
        Args:
            data_type: One of 'airports', 'airspaces', 'navaids'
            countries: List of country codes
            
        Returns:
            AirspaceData with combined features from all countries
        """
        all_features = []
        loaded_countries = []
        
        # Find all relevant files
        if countries:
            files = [self.cache_dir / f"{country.lower()}_{data_type}.geojson" for country in countries]
        else:
            files = list(self.cache_dir.glob(f"*_{data_type}.geojson"))
        
        # Load each file
        for file_path in files:
            if not file_path.exists():
                logger.warning(f"File not found: {file_path}")
                continue
            
            try:
                with open(file_path, 'r') as f:
                    data = json.load(f)
                
                if data.get('type') == 'FeatureCollection':
                    features = data.get('features', [])
                    all_features.extend(features)
                    
                    # Extract country from filename
                    country = file_path.stem.split('_')[0]
                    loaded_countries.append(country.upper())
                    
                    logger.info(f"Loaded {len(features)} {data_type} features from {country.upper()}")
            
            except Exception as e:
                logger.error(f"Error loading {file_path}: {e}")
        
        logger.info(f"Total {data_type} features loaded: {len(all_features)}")
        
        return AirspaceData(
            type="FeatureCollection",
            features=all_features,
            metadata={
                'data_type': data_type,
                'countries': loaded_countries,
                'count': len(all_features)
            }
        )
    
    def get_available_countries(self) -> List[str]:
        """
        Get list of countries for which data is available.
        
        Returns:
            List of country codes
        """
        countries = set()
        
        for file_path in self.cache_dir.glob("*_*.geojson"):
            country = file_path.stem.split('_')[0]
            countries.add(country.upper())
        
        return sorted(list(countries))
