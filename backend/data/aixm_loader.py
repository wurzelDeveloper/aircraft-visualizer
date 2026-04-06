"""
AIXM data loader.

Loads airspace data from AIXM XML files, converting to the same GeoJSON
FeatureCollection format used by OpenAIPLoader. Includes procedure (SID/STAR/IAP)
support.
"""

from __future__ import annotations

import glob
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional

from backend.data.aixm_cache import AixmCache
from backend.data.aixm_parser import (
    parse_airports,
    parse_airspaces,
    parse_legs,
    parse_navaids,
    parse_procedures,
    parse_runways,
    parse_waypoints,
)
from backend.models import AirspaceData, AirspaceFeature, Procedure, RunwayInfo

logger = logging.getLogger(__name__)


class AixmLoader:
    """Load airspace and procedure data from AIXM XML files."""

    def __init__(
        self,
        aixm_dir: str,
        cache_dir: str = "data/cache/aixm",
        airspace_name_filter: Optional[List[str]] = None,
        reporting_point_airport_filter: Optional[List[str]] = None,
    ) -> None:
        self.aixm_dir = Path(aixm_dir)
        self.cache = AixmCache(cache_dir)
        self.airspace_name_filter = airspace_name_filter or []
        self.reporting_point_airport_filter = reporting_point_airport_filter or []

        # Lazily loaded data
        self._airports: dict[str, dict] | None = None
        self._waypoints: dict[str, dict] | None = None
        self._navaids: dict[str, dict] | None = None
        self._runways: dict[str, dict] | None = None
        self._airspaces: list[dict] | None = None
        self._legs: dict[str, dict] | None = None
        self._procedures: list[dict] | None = None

    def _find_file(self, pattern: str) -> str | None:
        """Find a file matching the pattern in the AIXM directory."""
        matches = sorted(glob.glob(str(self.aixm_dir / pattern)))
        if matches:
            return matches[-1]  # Use latest if multiple
        return None

    def _ensure_base_data(self) -> None:
        """Load waypoints, navaids, airports if not already loaded."""
        if self._waypoints is None:
            wp_file = self._find_file("*Waypoints*.xml")
            if wp_file:
                self._waypoints = self.cache.get_or_parse('waypoints', wp_file, parse_waypoints)
            else:
                logger.warning("No waypoints XML found")
                self._waypoints = {}

        if self._navaids is None:
            nav_file = self._find_file("*Navaids*.xml")
            if nav_file:
                self._navaids = self.cache.get_or_parse('navaids', nav_file, parse_navaids)
            else:
                logger.warning("No navaids XML found")
                self._navaids = {}

        if self._airports is None:
            ap_file = self._find_file("*AirportHeliport*.xml")
            if ap_file:
                self._airports = self.cache.get_or_parse('airports', ap_file, parse_airports)
            else:
                logger.warning("No airports XML found")
                self._airports = {}

    def _ensure_runways(self) -> None:
        """Load runways if not already loaded."""
        if self._runways is not None:
            return
        self._ensure_base_data()
        rwy_file = self._find_file("*Runway*.xml")
        if rwy_file:
            self._runways = self.cache.get_or_parse('runways', rwy_file, parse_runways, self._airports)
        else:
            logger.warning("No runway XML found")
            self._runways = {}

    def _ensure_procedures(self) -> None:
        """Load legs and procedures if not already loaded."""
        if self._procedures is not None:
            return
        self._ensure_base_data()

        proc_file = self._find_file("*Procedure*.xml")
        if not proc_file:
            logger.warning("No procedure XML found")
            self._legs = {}
            self._procedures = []
            return

        # Build combined lookup for leg resolution
        combined_lookup = dict(self._waypoints)
        combined_lookup.update(self._navaids)

        self._legs = self.cache.get_or_parse('legs', proc_file, parse_legs, combined_lookup, self._navaids)
        self._procedures = self.cache.get_or_parse('procedures', proc_file, parse_procedures, self._legs)

    def _ensure_airspaces(self) -> None:
        """Load airspaces if not already loaded."""
        if self._airspaces is not None:
            return
        as_file = self._find_file("*Airspace_StrokedBorders*.xml")
        if as_file:
            self._airspaces = self.cache.get_or_parse('airspaces', as_file, parse_airspaces)
        else:
            logger.warning("No airspace XML found")
            self._airspaces = []

    # ── Public interface matching OpenAIPLoader ──

    def load_airports(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """Load airports as GeoJSON FeatureCollection."""
        self._ensure_base_data()
        features = []
        for uuid, ap in self._airports.items():
            features.append(AirspaceFeature(
                type="Feature",
                geometry={
                    "type": "Point",
                    "coordinates": [ap['lon'], ap['lat']],
                },
                properties={
                    "_id": uuid,
                    "name": ap['name'],
                    "designator": ap['designator'],
                    "icaoCode": ap['icao_code'],
                    "type": ap['type'],
                    "elevation": ap.get('elevation'),
                    "source": "aixm",
                },
            ))
        return AirspaceData(
            type="FeatureCollection",
            features=features,
            metadata={"data_type": "airports", "count": len(features), "source": "aixm"},
        )

    def load_airspaces(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """Load airspaces as GeoJSON FeatureCollection."""
        self._ensure_airspaces()
        features = []
        for asp in self._airspaces:
            coords = asp['geometry_coords']
            if len(coords) < 3:
                continue
            # Build altitude limit objects matching OpenAIP format
            upper = asp.get('upper_limit')
            lower = asp.get('lower_limit')
            properties: dict[str, Any] = {
                "_id": asp['uuid'],
                "name": asp['name'],
                "designator": asp.get('designator', ''),
                "type": self._map_airspace_type(asp['type']),
                "localType": asp.get('local_type', ''),
                "source": "aixm",
            }
            if upper:
                unit_val = 6 if upper['unit'] == 'FL' else 0  # Match OpenAIP unit encoding
                properties["upperLimit"] = {
                    "value": int(upper['value']) if upper['unit'] == 'FL' else upper['value'],
                    "unit": unit_val,
                    "referenceDatum": self._map_ref_datum(asp.get('upper_limit_ref', 'MSL')),
                }
            if lower:
                unit_val = 6 if lower['unit'] == 'FL' else 0
                properties["lowerLimit"] = {
                    "value": int(lower['value']) if lower['unit'] == 'FL' else lower['value'],
                    "unit": unit_val,
                    "referenceDatum": self._map_ref_datum(asp.get('lower_limit_ref', 'MSL')),
                }

            features.append(AirspaceFeature(
                type="Feature",
                geometry={
                    "type": "Polygon",
                    "coordinates": [[[c[0], c[1]] for c in coords]],
                },
                properties=properties,
            ))

        # Apply name filter
        if self.airspace_name_filter:
            matched_ids = [
                f.properties['_id'] for f in features
                if any(fs.lower() in f.properties.get('name', '').lower()
                       for fs in self.airspace_name_filter)
            ]
        else:
            matched_ids = None

        metadata: dict[str, Any] = {
            "data_type": "airspaces",
            "count": len(features),
            "source": "aixm",
        }
        if matched_ids is not None:
            metadata["default_visible_ids"] = matched_ids
            metadata["filter"] = self.airspace_name_filter

        return AirspaceData(
            type="FeatureCollection",
            features=features,
            metadata=metadata,
        )

    def load_navaids(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """Load navaids as GeoJSON FeatureCollection."""
        self._ensure_base_data()
        features = []
        for uuid, nav in self._navaids.items():
            features.append(AirspaceFeature(
                type="Feature",
                geometry={
                    "type": "Point",
                    "coordinates": [nav['lon'], nav['lat']],
                },
                properties={
                    "_id": uuid,
                    "name": nav['name'],
                    "designator": nav['designator'],
                    "type": nav['type'],
                    "source": "aixm",
                },
            ))
        return AirspaceData(
            type="FeatureCollection",
            features=features,
            metadata={"data_type": "navaids", "count": len(features), "source": "aixm"},
        )

    def load_reporting_points(self, countries: Optional[List[str]] = None) -> AirspaceData:
        """Load waypoints (DesignatedPoint) as reporting points."""
        self._ensure_base_data()
        features = []
        for uuid, wp in self._waypoints.items():
            features.append(AirspaceFeature(
                type="Feature",
                geometry={
                    "type": "Point",
                    "coordinates": [wp['lon'], wp['lat']],
                },
                properties={
                    "_id": uuid,
                    "name": wp['name'],
                    "designator": wp['designator'],
                    "compulsory": wp.get('type', '') == 'ICAO',
                    "source": "aixm",
                },
            ))

        metadata: dict[str, Any] = {
            "data_type": "reporting-points",
            "count": len(features),
            "source": "aixm",
        }

        return AirspaceData(
            type="FeatureCollection",
            features=features,
            metadata=metadata,
        )

    def load_all(self, countries: Optional[List[str]] = None) -> Dict[str, AirspaceData]:
        """
        Load all data types. Matches OpenAIPLoader.load_all() return format.

        Returns dict with keys: 'airports', 'airspaces', 'navaids', 'reporting-points'
        """
        return {
            'airports': self.load_airports(countries),
            'airspaces': self.load_airspaces(countries),
            'navaids': self.load_navaids(countries),
            'reporting-points': self.load_reporting_points(countries),
        }

    # ── Procedure-specific methods (not available on OpenAIPLoader) ──

    def get_procedures_for_airport(self, airport_icao: str) -> list[dict]:
        """Return all SID/STAR/IAP for a given airport ICAO code."""
        self._ensure_procedures()
        results = []
        for proc in self._procedures:
            if proc['airport_icao'] == airport_icao:
                # Convert trajectory_coords tuples to lists for JSON serialization
                cleaned = self._clean_procedure_for_json(proc)
                results.append(cleaned)
        logger.info(f"Found {len(results)} procedures for {airport_icao}")
        return results

    def get_all_procedures(self) -> list[dict]:
        """Return all parsed procedures."""
        self._ensure_procedures()
        return [self._clean_procedure_for_json(p) for p in self._procedures]

    def get_runways_for_airport(self, airport_icao: str) -> list[dict]:
        """Return runway data for an airport."""
        self._ensure_runways()
        results = []
        for uuid, rwy in self._runways.items():
            if rwy['airport_icao'] == airport_icao:
                results.append({
                    'uuid': uuid,
                    'designator': rwy['designator'],
                    'airport_icao': rwy['airport_icao'],
                    'length': rwy.get('length'),
                    'width': rwy.get('width'),
                    'surface': rwy.get('surface'),
                })
        return results

    def get_airports_with_procedures(self) -> list[str]:
        """Return list of airport ICAO codes that have procedures."""
        self._ensure_procedures()
        return sorted(set(p['airport_icao'] for p in self._procedures if p['airport_icao']))

    def get_available_countries(self) -> List[str]:
        """Return list of country codes with available data (from filename prefix)."""
        countries = set()
        for xml_file in self.aixm_dir.glob("*.xml"):
            prefix = xml_file.stem.split('_')[0]
            if len(prefix) == 2:
                countries.add(prefix.upper())
        return sorted(countries)

    # ── Helpers ──

    @staticmethod
    def _clean_procedure_for_json(proc: dict) -> dict:
        """Ensure procedure data is JSON-serializable (tuples -> lists)."""
        cleaned = dict(proc)
        cleaned_transitions = []
        for trans in proc.get('transitions', []):
            cleaned_legs = []
            for leg in trans.get('legs', []):
                cleaned_leg = dict(leg)
                tc = leg.get('trajectory_coords')
                if tc:
                    cleaned_leg['trajectory_coords'] = [[c[0], c[1]] for c in tc] if tc else None
                cleaned_legs.append(cleaned_leg)
            cleaned_transitions.append({**trans, 'legs': cleaned_legs})
        cleaned['transitions'] = cleaned_transitions
        return cleaned

    @staticmethod
    def _map_airspace_type(aixm_type: str) -> int:
        """Map AIXM airspace type codes to OpenAIP numeric type codes."""
        type_map = {
            'CTR': 2,   # Control Zone
            'TMA': 3,   # Terminal Maneuvering Area
            'FIR': 1,   # Flight Information Region
            'CTA': 4,   # Control Area
            'ATZ': 14,  # Aerodrome Traffic Zone
            'RAS': 8,   # Restricted Airspace
            'D': 5,     # Danger Area
            'P': 6,     # Prohibited Area
            'R': 7,     # Restricted Area
            'TSA': 9,   # Temporary Segregated Area
            'TRA': 10,  # Temporary Reserved Airspace
            'MIL': 8,   # Military
            'OTH': 0,   # Other
        }
        return type_map.get(aixm_type, 0)

    @staticmethod
    def _map_ref_datum(ref: str | None) -> int:
        """Map AIXM reference datum to OpenAIP numeric code."""
        if ref == 'MSL':
            return 0
        elif ref == 'GND' or ref == 'AGL':
            return 1
        elif ref == 'STD':
            return 2
        return 0
