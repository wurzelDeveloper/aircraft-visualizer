"""
OpenAIP Data Downloader Script

Downloads airspace data from OpenAIP for specified countries and caches it locally.
Supports airports, airspaces, and navigation aids.

Usage:
    python scripts/download_openaip.py --countries de at ch
    python scripts/download_openaip.py --all
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
from pathlib import Path
from typing import List, Optional, Dict, Any
import aiohttp
import sys

# Add parent directory to path for imports
sys.path.insert(0, str(Path(__file__).parent.parent))

from backend.utils.config import load_config

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


class OpenAIPDownloader:
    """Downloads and caches OpenAIP data."""
    
    # OpenAIP provides different data types
    DATA_TYPES = {
        'airports': 'airports',
        'airspaces': 'airspaces', 
        'navaids': 'navaids',
        'reporting-points': 'reporting-points'
    }
    
    def __init__(self, cache_dir: Path, api_key: str, base_url: str = "https://api.core.openaip.net/api") -> None:
        """
        Initialize downloader with cache directory and API key.
        
        Args:
            cache_dir: Directory to cache downloaded data
            api_key: OpenAIP API key (get from https://www.openaip.net/users/clients)
            base_url: Base URL for OpenAIP API
        """
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.api_key = api_key
        self.base_url = base_url.rstrip('/')
    
    def _convert_to_geojson(self, data: Dict[str, Any], data_type: str) -> Dict[str, Any]:
        """
        Convert OpenAIP JSON response to GeoJSON FeatureCollection.
        
        Args:
            data: OpenAIP API response (may be paginated with 'items' key)
            data_type: Type of data ('airports', 'airspaces', 'navaids')
            
        Returns:
            GeoJSON FeatureCollection
        """
        features = []
        
        # OpenAIP API returns paginated results with 'items' array
        items = data.get('items', []) if isinstance(data, dict) else data
        
        for item in items:
            # Each OpenAIP item has a 'geometry' field that's already in GeoJSON format
            # and other properties we want to preserve
            geometry = item.get('geometry', {})
            
            # Build properties from all other fields
            properties = {k: v for k, v in item.items() if k != 'geometry'}
            
            # Create GeoJSON feature
            feature = {
                'type': 'Feature',
                'geometry': geometry,
                'properties': properties
            }
            
            features.append(feature)
        
        return {
            'type': 'FeatureCollection',
            'features': features
        }
    
    async def download_country_data(
        self, 
        session: aiohttp.ClientSession,
        country_code: str,
        data_type: str
    ) -> bool:
        """
        Download data for a specific country and data type.
        
        Args:
            session: aiohttp client session
            country_code: ISO 3166-1 alpha-2 country code (e.g., 'de')
            data_type: Type of data ('airports', 'airspaces', 'navaids')
            
        Returns:
            True if successful, False otherwise
        """
        country_code = country_code.upper()
        
        # Construct URL: e.g., https://api.core.openaip.net/api/airports?country=DE
        url = f"{self.base_url}/{data_type}"
        
        # API key authentication header
        headers = {
            "x-openaip-api-key": self.api_key
        }
        
        # Output file path
        output_file = self.cache_dir / f"{country_code.lower()}_{data_type}.geojson"
        
        try:
            logger.info(f"Downloading {data_type} for {country_code}...")
            
            all_items = []
            page = 1
            total_pages = 1
            
            # Handle pagination
            while page <= total_pages:
                params = {
                    "country": country_code,
                    "page": page,
                    "limit": 1000  # Max items per page
                }
                
                async with session.get(url, params=params, headers=headers, timeout=aiohttp.ClientTimeout(total=60)) as response:
                    if response.status == 200:
                        content = await response.text()
                        data = json.loads(content)
                        
                        # Extract items and pagination info
                        items = data.get('items', [])
                        all_items.extend(items)
                        
                        total_pages = data.get('totalPages', 1)
                        total_count = data.get('totalCount', len(items))
                        
                        logger.info(f"  Page {page}/{total_pages}: {len(items)} items (total: {total_count})")
                        page += 1
                        
                    elif response.status == 401:
                        logger.error(f"✗ Authentication failed. Please check your API key in config.yaml")
                        return False
                    elif response.status == 404:
                        logger.warning(f"✗ No {data_type} data available for {country_code}")
                        return False
                    else:
                        error_text = await response.text()
                        logger.error(f"✗ Failed to download {data_type} for {country_code}: HTTP {response.status}")
                        logger.debug(f"Response: {error_text}")
                        return False
            
            # Convert all items to GeoJSON
            geojson = self._convert_to_geojson({'items': all_items}, data_type)
            
            # Save to cache as GeoJSON
            output_file.write_text(json.dumps(geojson, indent=2))
            logger.info(f"✓ Saved {len(all_items)} {data_type} features to {output_file}")
            
            return True
                    
        except asyncio.TimeoutError:
            logger.error(f"✗ Timeout downloading {data_type} for {country_code}")
            return False
        except Exception as e:
            logger.error(f"✗ Error downloading {data_type} for {country_code}: {e}")
            return False
    
    async def download_all(self, countries: List[str]) -> None:
        """
        Download all data types for specified countries.
        
        Args:
            countries: List of country codes (e.g., ['de', 'at', 'ch'])
        """
        async with aiohttp.ClientSession() as session:
            tasks = []
            
            for country in countries:
                for data_type in self.DATA_TYPES.keys():
                    tasks.append(
                        self.download_country_data(session, country, data_type)
                    )
            
            results = await asyncio.gather(*tasks)
            
            success_count = sum(1 for r in results if r)
            total_count = len(results)
            
            logger.info(f"\n{'='*50}")
            logger.info(f"Download complete: {success_count}/{total_count} successful")
            logger.info(f"Data cached in: {self.cache_dir.absolute()}")
            logger.info(f"{'='*50}")


async def main() -> None:
    """Main entry point."""
    parser = argparse.ArgumentParser(
        description='Download OpenAIP airspace data for specified countries'
    )
    parser.add_argument(
        '--countries',
        nargs='+',
        help='Country codes to download (e.g., de at ch)'
    )
    parser.add_argument(
        '--all',
        action='store_true',
        help='Download all available countries (not recommended)'
    )
    parser.add_argument(
        '--config',
        type=Path,
        default='config.yaml',
        help='Path to config file (default: config.yaml)'
    )
    
    args = parser.parse_args()
    
    # Load configuration
    try:
        config = load_config(args.config)
        cache_dir = Path(config['openaip']['cache_dir'])
        countries_from_config = config['openaip']['countries']
        api_key = config['openaip'].get('api_key', '')
        base_url = config['openaip'].get('base_url', 'https://api.core.openaip.net/api')
    except Exception as e:
        logger.error(f"Could not load config: {e}")
        logger.error("Please ensure config.yaml exists and has the correct format.")
        return
    
    # Check for API key
    if not api_key or api_key.strip() == '':
        logger.error("="*60)
        logger.error("OpenAIP API Key Required!")
        logger.error("="*60)
        logger.error("\nTo download OpenAIP data, you need an API key:")
        logger.error("1. Sign up at: https://www.openaip.net/users/clients")
        logger.error("2. Create a new client and get your API key")
        logger.error("3. Add it to config.yaml under openaip.api_key")
        logger.error("\nExample in config.yaml:")
        logger.error("  openaip:")
        logger.error("    api_key: \"your-api-key-here\"")
        logger.error("="*60)
        return
    
    # Determine which countries to download
    if args.all:
        # This would require a list of all available countries
        logger.error("--all flag not yet implemented. Please specify countries.")
        return
    elif args.countries:
        countries = [c.lower() for c in args.countries]
    else:
        countries = countries_from_config
        logger.info(f"Using countries from config: {countries}")
    
    # Create downloader and start download
    downloader = OpenAIPDownloader(cache_dir, api_key, base_url)
    await downloader.download_all(countries)


if __name__ == '__main__':
    asyncio.run(main())
