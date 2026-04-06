"""
Data models for the airspace visualizer.
"""

from __future__ import annotations

from typing import Optional, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field


class AircraftPosition(BaseModel):
    """Aircraft position data model matching parquet columns."""
    
    timestamp: float = Field(..., description="Unix timestamp")
    icao24: str = Field(..., description="ICAO 24-bit aircraft address")
    latitude: float = Field(..., description="Latitude in degrees")
    longitude: float = Field(..., description="Longitude in degrees")
    altitude: Optional[float] = Field(None, description="Barometric altitude in feet")
    geoaltitude: Optional[float] = Field(None, description="Geometric altitude in feet")
    groundspeed: Optional[float] = Field(None, description="Ground speed in knots")
    track: Optional[float] = Field(None, description="Track angle in degrees")
    vertical_rate: Optional[float] = Field(None, description="Vertical rate in ft/min")
    callsign: Optional[str] = Field(None, description="Aircraft callsign")
    onground: Optional[bool] = Field(None, description="On ground flag")
    alert: Optional[bool] = Field(None, description="Alert flag")
    spi: Optional[bool] = Field(None, description="SPI flag")
    squawk: Optional[str] = Field(None, description="Squawk code")
    
    class Config:
        json_schema_extra = {
            "example": {
                "timestamp": 1699564800.0,
                "icao24": "3c6444",
                "latitude": 52.5200,
                "longitude": 13.4050,
                "altitude": 35000.0,
                "geoaltitude": 35500.0,
                "groundspeed": 450.0,
                "track": 90.0,
                "vertical_rate": 0.0,
                "callsign": "DLH123",
                "onground": False,
                "alert": False,
                "spi": False,
                "squawk": "1000"
            }
        }


class TrajectorySegment(BaseModel):
    """A segment of aircraft trajectory."""
    
    icao24: str
    callsign: Optional[str] = None
    positions: List[AircraftPosition]
    start_time: float
    end_time: float
    color: Optional[str] = None  # Hex color code (e.g., "#FF0000") or CSS color name
    width: Optional[float] = None  # Line width in pixels (default: 2)
    glow_power: Optional[float] = None  # Glow effect intensity 0-1 (default: 0.2)
    opacity: Optional[float] = None  # Line opacity 0-1 (default: 0.7)
    show_points: Optional[bool] = None  # Show points along trajectory (default: False)
    point_size: Optional[float] = None  # Size of points if shown (default: 5)
    show_ground_track: Optional[bool] = None  # Show ground track projection (default: False)
    ground_track_opacity: Optional[float] = None  # Ground track surface opacity (default: 0.1)


class AirspaceFeature(BaseModel):
    """GeoJSON-like airspace feature."""
    
    type: str = "Feature"
    geometry: Dict[str, Any]
    properties: Dict[str, Any]


class AirspaceData(BaseModel):
    """Collection of airspace features."""
    
    type: str = "FeatureCollection"
    features: List[AirspaceFeature]
    metadata: Optional[Dict[str, Any]] = None


# ── AIXM-specific models ──


class AltitudeConstraint(BaseModel):
    """Altitude value with unit (FT or FL)."""

    value: float
    unit: str = "FT"  # FT or FL


class ProcedureLeg(BaseModel):
    """A single leg within a procedure transition."""

    seq: int
    leg_type: str = ""  # IF, TF, DF, CF, HM, etc.
    waypoint_name: Optional[str] = None
    lat: Optional[float] = None
    lon: Optional[float] = None
    upper_limit: Optional[AltitudeConstraint] = None
    lower_limit: Optional[AltitudeConstraint] = None
    altitude_interpretation: Optional[str] = None  # AT, ABOVE_LOWER, BELOW_UPPER, BETWEEN
    course: Optional[float] = None
    speed_limit: Optional[float] = None
    trajectory_coords: Optional[List[List[float]]] = None  # [[lon, lat], ...]


class ProcedureTransition(BaseModel):
    """A transition within a procedure (COMMON, RWY, ENROUTE)."""

    id: str
    type: str = "COMMON"  # COMMON, RWY, ENROUTE
    runway: Optional[str] = None
    legs: List[ProcedureLeg] = []


class Procedure(BaseModel):
    """A SID, STAR, or IAP procedure."""

    uuid: str
    name: str
    designator: str
    type: str  # SID, STAR, IAP
    airport_uuid: str
    airport_icao: str
    runway: Optional[str] = None
    rnav: bool = False
    transitions: List[ProcedureTransition] = []


class RunwayInfo(BaseModel):
    """Basic runway information."""

    uuid: str
    designator: str
    airport_uuid: str
    airport_icao: str
    length: Optional[float] = None
    width: Optional[float] = None
    surface: Optional[str] = None


class WebSocketMessage(BaseModel):
    """Base WebSocket message structure."""
    
    type: str = Field(..., description="Message type")
    data: Dict[str, Any] = Field(..., description="Message payload")
    timestamp: Optional[float] = Field(default_factory=lambda: datetime.now().timestamp())


class ClientCommand(BaseModel):
    """Command from client to server."""
    
    command: str = Field(..., description="Command name")
    params: Optional[Dict[str, Any]] = Field(default_factory=dict)
