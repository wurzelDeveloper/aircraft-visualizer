"""
AIXM 5.1.1 XML parser module.

Pure parser that reads AIXM XML files and returns Python dicts.
Uses lxml.etree.iterparse for memory efficiency on large files.
"""

from __future__ import annotations

import logging
import math
from pathlib import Path
from lxml import etree

logger = logging.getLogger(__name__)

# AIXM / GML namespaces
NS = {
    'aixm': 'http://www.aixm.aero/schema/5.1.1',
    'gml': 'http://www.opengis.net/gml/3.2',
    'xlink': 'http://www.w3.org/1999/xlink',
    'message': 'http://www.aixm.aero/schema/5.1.1/message',
    'xsi': 'http://www.w3.org/2001/XMLSchema-instance',
}

# Fully-qualified tag helpers
_AIXM = 'http://www.aixm.aero/schema/5.1.1'
_GML = 'http://www.opengis.net/gml/3.2'
_XLINK = 'http://www.w3.org/1999/xlink'
_XSI = 'http://www.w3.org/2001/XMLSchema-instance'


def _fq(ns: str, local: str) -> str:
    """Build a fully-qualified tag name."""
    return f'{{{ns}}}{local}'


def _text(elem: etree._Element, xpath: str) -> str | None:
    """Get text content of a child element via xpath, or None."""
    child = elem.find(xpath, NS)
    if child is not None and child.text:
        return child.text.strip()
    return None


def _float(elem: etree._Element, xpath: str) -> float | None:
    """Get float value from a child element."""
    val = _text(elem, xpath)
    if val:
        try:
            return float(val)
        except ValueError:
            return None
    return None


def _is_nil(elem: etree._Element) -> bool:
    """Check if an element has xsi:nil='true'."""
    return elem.get(f'{{{_XSI}}}nil') == 'true'


def _get_uuid(elem: etree._Element) -> str:
    """Extract UUID from gml:identifier or gml:id."""
    identifier = elem.find('gml:identifier', NS)
    if identifier is not None and identifier.text:
        return identifier.text.strip()
    gml_id = elem.get(f'{{{_GML}}}id', '')
    for prefix in ('id.', 'uuid.', 'ID_'):
        if gml_id.startswith(prefix):
            return gml_id[len(prefix):]
    return gml_id


def _parse_pos(pos_text: str) -> tuple[float, float] | None:
    """Parse gml:pos text 'lat lon' -> (lon, lat) for GeoJSON."""
    if not pos_text:
        return None
    parts = pos_text.strip().split()
    if len(parts) >= 2:
        try:
            lat = float(parts[0])
            lon = float(parts[1])
            return (lon, lat)
        except ValueError:
            return None
    return None


def _parse_pos_list(pos_list_text: str) -> list[tuple[float, float]]:
    """Parse gml:posList text -> list of (lon, lat)."""
    if not pos_list_text:
        return []
    values = pos_list_text.strip().split()
    coords = []
    for i in range(0, len(values) - 1, 2):
        try:
            lat = float(values[i])
            lon = float(values[i + 1])
            coords.append((lon, lat))
        except ValueError:
            continue
    return coords


def _xlink_uuid(elem: etree._Element) -> str | None:
    """Extract UUID from xlink:href attribute (strip 'urn:uuid:' prefix)."""
    href = elem.get(f'{{{_XLINK}}}href', '')
    if href.startswith('urn:uuid:'):
        return href[9:]
    return href if href else None


def _xlink_title(elem: etree._Element) -> str | None:
    """Extract xlink:title attribute."""
    return elem.get(f'{{{_XLINK}}}title')


# ---------------------------------------------------------------------------
# Arc/Circle tessellation
# ---------------------------------------------------------------------------

def _tessellate_arc(
    center_lat: float, center_lon: float,
    radius_nm: float,
    start_angle_deg: float, end_angle_deg: float,
    num_segments: int = 36,
) -> list[tuple[float, float]]:
    """
    Approximate an arc by center point with line segments.
    Angles are measured clockwise from north (geographic bearing).
    Returns list of (lon, lat) points.
    """
    radius_m = radius_nm * 1852.0
    # Convert center to radians
    lat_c = math.radians(center_lat)
    lon_c = math.radians(center_lon)

    # Normalize angles
    start = start_angle_deg % 360
    end = end_angle_deg % 360
    if end <= start:
        end += 360

    points = []
    for i in range(num_segments + 1):
        bearing_deg = start + (end - start) * i / num_segments
        bearing = math.radians(bearing_deg)

        # Vincenty-like direct formula (spherical approximation)
        R = 6371000.0  # Earth radius in meters
        d_over_R = radius_m / R
        lat2 = math.asin(
            math.sin(lat_c) * math.cos(d_over_R)
            + math.cos(lat_c) * math.sin(d_over_R) * math.cos(bearing)
        )
        lon2 = lon_c + math.atan2(
            math.sin(bearing) * math.sin(d_over_R) * math.cos(lat_c),
            math.cos(d_over_R) - math.sin(lat_c) * math.sin(lat2),
        )
        points.append((math.degrees(lon2), math.degrees(lat2)))

    return points


def _tessellate_circle(
    center_lat: float, center_lon: float,
    radius_nm: float,
    num_segments: int = 72,
) -> list[tuple[float, float]]:
    """Approximate a circle as a polygon. Returns list of (lon, lat) points."""
    points = _tessellate_arc(center_lat, center_lon, radius_nm, 0, 360, num_segments)
    if points:
        points.append(points[0])  # Close the ring
    return points


def _extract_coords_from_segments(segments_elem: etree._Element) -> list[tuple[float, float]]:
    """
    Extract coordinate list from a gml:segments element.
    Handles GeodesicString, LineStringSegment, ArcByCenterPoint, CircleByCenterPoint.
    """
    coords: list[tuple[float, float]] = []

    for child in segments_elem:
        tag = child.tag.split('}')[1] if '}' in child.tag else child.tag

        if tag in ('GeodesicString', 'LineStringSegment'):
            # Direct coordinate lists
            for pos in child.findall('gml:pos', NS):
                pt = _parse_pos(pos.text)
                if pt:
                    coords.append(pt)
            pos_list = child.find('gml:posList', NS)
            if pos_list is not None and pos_list.text:
                coords.extend(_parse_pos_list(pos_list.text))

        elif tag == 'ArcByCenterPoint':
            center_pos = child.find('gml:pos', NS)
            radius_elem = child.find('gml:radius', NS)
            start_angle_elem = child.find('gml:startAngle', NS)
            end_angle_elem = child.find('gml:endAngle', NS)

            if center_pos is not None and radius_elem is not None:
                center = _parse_pos(center_pos.text)
                if center:
                    center_lon, center_lat = center
                    try:
                        radius_val = float(radius_elem.text)
                        # Convert radius to NM if needed
                        uom = radius_elem.get('uom', '[nmi_i]')
                        if uom == 'KM':
                            radius_val = radius_val / 1.852
                        elif uom == 'M':
                            radius_val = radius_val / 1852.0

                        start_angle = float(start_angle_elem.text) if start_angle_elem is not None and start_angle_elem.text else 0
                        end_angle = float(end_angle_elem.text) if end_angle_elem is not None and end_angle_elem.text else 360

                        arc_pts = _tessellate_arc(center_lat, center_lon, radius_val, start_angle, end_angle)
                        coords.extend(arc_pts)
                    except (ValueError, TypeError):
                        pass

        elif tag == 'CircleByCenterPoint':
            center_pos = child.find('gml:pos', NS)
            radius_elem = child.find('gml:radius', NS)

            if center_pos is not None and radius_elem is not None:
                center = _parse_pos(center_pos.text)
                if center:
                    center_lon, center_lat = center
                    try:
                        radius_val = float(radius_elem.text)
                        uom = radius_elem.get('uom', '[nmi_i]')
                        if uom == 'KM':
                            radius_val = radius_val / 1.852
                        elif uom == 'M':
                            radius_val = radius_val / 1852.0

                        circle_pts = _tessellate_circle(center_lat, center_lon, radius_val)
                        coords.extend(circle_pts)
                    except (ValueError, TypeError):
                        pass

    return coords


# ---------------------------------------------------------------------------
# Parsers
# ---------------------------------------------------------------------------

def parse_waypoints(xml_path: str) -> dict[str, dict]:
    """
    Parse AIXM DesignatedPoint (waypoint) elements.

    Returns: {uuid: {designator, name, type, lat, lon}}
    """
    waypoints: dict[str, dict] = {}
    tag = _fq(_AIXM, 'DesignatedPoint')

    for event, elem in etree.iterparse(xml_path, events=('end',), tag=tag):
        uuid = _get_uuid(elem)
        ts = elem.find('aixm:timeSlice/aixm:DesignatedPointTimeSlice', NS)
        if ts is None:
            elem.clear()
            continue

        designator = _text(ts, 'aixm:designator') or ''
        name = _text(ts, 'aixm:name') or designator
        wp_type = _text(ts, 'aixm:type') or 'ICAO'

        pos_elem = ts.find('.//gml:pos', NS)
        if pos_elem is not None:
            coord = _parse_pos(pos_elem.text)
            if coord:
                waypoints[uuid] = {
                    'designator': designator,
                    'name': name,
                    'type': wp_type,
                    'lat': coord[1],  # lat
                    'lon': coord[0],  # lon
                }

        elem.clear()

    logger.info(f"Parsed {len(waypoints)} waypoints from {Path(xml_path).name}")
    return waypoints


def parse_navaids(xml_path: str) -> dict[str, dict]:
    """
    Parse AIXM Navaid elements.

    Returns: {uuid: {designator, name, type, lat, lon}}
    """
    navaids: dict[str, dict] = {}
    tag = _fq(_AIXM, 'Navaid')

    for event, elem in etree.iterparse(xml_path, events=('end',), tag=tag):
        uuid = _get_uuid(elem)
        ts = elem.find('aixm:timeSlice/aixm:NavaidTimeSlice', NS)
        if ts is None:
            elem.clear()
            continue

        designator = _text(ts, 'aixm:designator') or ''
        name = _text(ts, 'aixm:name') or designator
        nav_type = _text(ts, 'aixm:type') or 'UNKNOWN'

        pos_elem = ts.find('.//gml:pos', NS)
        if pos_elem is not None:
            coord = _parse_pos(pos_elem.text)
            if coord:
                navaids[uuid] = {
                    'designator': designator,
                    'name': name,
                    'type': nav_type,
                    'lat': coord[1],
                    'lon': coord[0],
                }

        elem.clear()

    logger.info(f"Parsed {len(navaids)} navaids from {Path(xml_path).name}")
    return navaids


def parse_airports(xml_path: str) -> dict[str, dict]:
    """
    Parse AIXM AirportHeliport elements.

    Returns: {uuid: {designator, name, icao_code, lat, lon, elevation, type}}
    """
    airports: dict[str, dict] = {}
    tag = _fq(_AIXM, 'AirportHeliport')

    for event, elem in etree.iterparse(xml_path, events=('end',), tag=tag):
        uuid = _get_uuid(elem)
        ts = elem.find('aixm:timeSlice/aixm:AirportHeliportTimeSlice', NS)
        if ts is None:
            elem.clear()
            continue

        designator = _text(ts, 'aixm:designator') or ''
        name = _text(ts, 'aixm:name') or designator
        ap_type = _text(ts, 'aixm:type') or 'OTHER'

        # ICAO code: locationIndicatorICAO
        icao_elem = ts.find('aixm:locationIndicatorICAO', NS)
        icao_code = ''
        if icao_elem is not None and not _is_nil(icao_elem) and icao_elem.text:
            icao_code = icao_elem.text.strip()

        # Elevation
        elevation: float | None = None
        elev_elem = ts.find('aixm:fieldElevation', NS)
        if elev_elem is not None and not _is_nil(elev_elem) and elev_elem.text:
            try:
                elevation = float(elev_elem.text)
            except ValueError:
                pass

        # ARP (Aerodrome Reference Point) position
        pos_elem = ts.find('.//aixm:ARP//gml:pos', NS)
        if pos_elem is not None:
            coord = _parse_pos(pos_elem.text)
            if coord:
                airports[uuid] = {
                    'designator': designator,
                    'name': name,
                    'icao_code': icao_code or designator,
                    'lat': coord[1],
                    'lon': coord[0],
                    'elevation': elevation,
                    'type': ap_type,
                }

        elem.clear()

    logger.info(f"Parsed {len(airports)} airports from {Path(xml_path).name}")
    return airports


def parse_runways(xml_path: str, airport_lookup: dict[str, dict]) -> dict[str, dict]:
    """
    Parse AIXM Runway elements.

    Returns: {uuid: {designator, airport_uuid, airport_icao, length, width, surface}}
    """
    runways: dict[str, dict] = {}
    tag = _fq(_AIXM, 'Runway')

    for event, elem in etree.iterparse(xml_path, events=('end',), tag=tag):
        uuid = _get_uuid(elem)
        ts = elem.find('aixm:timeSlice/aixm:RunwayTimeSlice', NS)
        if ts is None:
            elem.clear()
            continue

        designator = _text(ts, 'aixm:designator') or ''

        # Length and width
        length: float | None = None
        width: float | None = None
        len_elem = ts.find('aixm:nominalLength', NS)
        if len_elem is not None and not _is_nil(len_elem) and len_elem.text:
            try:
                length = float(len_elem.text)
            except ValueError:
                pass
        wid_elem = ts.find('aixm:nominalWidth', NS)
        if wid_elem is not None and not _is_nil(wid_elem) and wid_elem.text:
            try:
                width = float(wid_elem.text)
            except ValueError:
                pass

        # Surface
        surface = _text(ts, './/aixm:SurfaceCharacteristics/aixm:composition')

        # Airport reference
        assoc = ts.find('aixm:associatedAirportHeliport', NS)
        airport_uuid = ''
        airport_icao = ''
        if assoc is not None:
            airport_uuid = _xlink_uuid(assoc) or ''
            airport_icao = _xlink_title(assoc) or ''
            # Try to get better ICAO from lookup
            if airport_uuid in airport_lookup:
                airport_icao = airport_lookup[airport_uuid].get('icao_code', airport_icao)

        runways[uuid] = {
            'designator': designator,
            'airport_uuid': airport_uuid,
            'airport_icao': airport_icao,
            'length': length,
            'width': width,
            'surface': surface,
        }

        elem.clear()

    logger.info(f"Parsed {len(runways)} runways from {Path(xml_path).name}")
    return runways


def parse_airspaces(xml_path: str) -> list[dict]:
    """
    Parse AIXM Airspace elements with stroked border geometry.

    Returns list of: {uuid, designator, name, type, local_type,
                      upper_limit, upper_limit_ref, lower_limit, lower_limit_ref,
                      geometry_coords}
    geometry_coords = list of (lon, lat) tuples forming the polygon exterior ring.
    """
    airspaces: list[dict] = []
    tag = _fq(_AIXM, 'Airspace')

    for event, elem in etree.iterparse(xml_path, events=('end',), tag=tag):
        uuid = _get_uuid(elem)
        ts = elem.find('aixm:timeSlice/aixm:AirspaceTimeSlice', NS)
        if ts is None:
            elem.clear()
            continue

        as_type = _text(ts, 'aixm:type') or ''
        designator = _text(ts, 'aixm:designator') or ''
        name = _text(ts, 'aixm:name') or designator
        local_type = _text(ts, 'aixm:localType') or ''

        # Altitude limits from AirspaceVolume
        volume = ts.find('.//aixm:AirspaceVolume', NS)
        upper_limit = None
        upper_limit_ref = None
        lower_limit = None
        lower_limit_ref = None
        if volume is not None:
            ul_elem = volume.find('aixm:upperLimit', NS)
            if ul_elem is not None and not _is_nil(ul_elem) and ul_elem.text:
                try:
                    upper_limit = {'value': float(ul_elem.text), 'unit': ul_elem.get('uom', 'FT')}
                except ValueError:
                    pass
            upper_limit_ref = _text(volume, 'aixm:upperLimitReference')

            ll_elem = volume.find('aixm:lowerLimit', NS)
            if ll_elem is not None and not _is_nil(ll_elem) and ll_elem.text:
                try:
                    lower_limit = {'value': float(ll_elem.text), 'unit': ll_elem.get('uom', 'FT')}
                except ValueError:
                    pass
            lower_limit_ref = _text(volume, 'aixm:lowerLimitReference')

        # Geometry: extract from horizontalProjection
        coords: list[tuple[float, float]] = []
        ring = ts.find('.//{http://www.opengis.net/gml/3.2}Ring', NS)
        if ring is not None:
            for curve_member in ring.findall('gml:curveMember', NS):
                segments = curve_member.find('.//gml:segments', NS)
                if segments is not None:
                    coords.extend(_extract_coords_from_segments(segments))

        if coords:
            # Ensure the polygon is closed
            if len(coords) >= 3 and coords[0] != coords[-1]:
                coords.append(coords[0])

            airspaces.append({
                'uuid': uuid,
                'designator': designator,
                'name': name,
                'type': as_type,
                'local_type': local_type,
                'upper_limit': upper_limit,
                'upper_limit_ref': upper_limit_ref,
                'lower_limit': lower_limit,
                'lower_limit_ref': lower_limit_ref,
                'geometry_coords': coords,
            })

        elem.clear()

    logger.info(f"Parsed {len(airspaces)} airspaces from {Path(xml_path).name}")
    return airspaces


def parse_legs(xml_path: str, waypoint_lookup: dict[str, dict], navaid_lookup: dict[str, dict] | None = None) -> dict[str, dict]:
    """
    Parse procedure legs from AIXM Procedure XML.
    Must be called AFTER parse_waypoints (and optionally parse_navaids).

    Handles: DepartureLeg, ArrivalLeg, FinalLeg, IntermediateLeg, MissedApproachLeg

    Returns: {leg_uuid: {leg_type, waypoint_id, waypoint_name, lat, lon,
                         upper_limit, lower_limit, altitude_interpretation,
                         course, length_nm, trajectory_coords}}
    """
    legs: dict[str, dict] = {}
    leg_tags = [
        _fq(_AIXM, 'DepartureLeg'),
        _fq(_AIXM, 'ArrivalLeg'),
        _fq(_AIXM, 'ArrivalFeederLeg'),
        _fq(_AIXM, 'InitialLeg'),
        _fq(_AIXM, 'FinalLeg'),
        _fq(_AIXM, 'IntermediateLeg'),
        _fq(_AIXM, 'MissedApproachLeg'),
    ]

    # We need to parse all leg types — iterparse with multiple tags isn't directly supported,
    # so we use a broader iteration approach
    context = etree.iterparse(xml_path, events=('end',))
    for event, elem in context:
        if elem.tag not in leg_tags:
            # Only clear non-matching elements at the hasMember level
            if elem.tag == _fq('http://www.aixm.aero/schema/5.1.1/message', 'hasMember'):
                elem.clear()
            continue

        # Extract UUID from gml:identifier (preferred) or gml:id
        leg_uuid = _get_uuid(elem)

        # Data lives inside the TimeSlice child (e.g. DepartureLegTimeSlice)
        ts = None
        ts_wrapper = elem.find('aixm:timeSlice', NS)
        if ts_wrapper is not None:
            # The first child of timeSlice is the actual TimeSlice element
            for child in ts_wrapper:
                ts = child
                break
        if ts is None:
            elem.clear()
            continue

        leg_type = _text(ts, 'aixm:legTypeARINC') or ''

        # Altitude constraints (inside TimeSlice)
        upper_limit = None
        lower_limit = None
        altitude_interpretation = None

        ul_elem = ts.find('aixm:upperLimitAltitude', NS)
        if ul_elem is not None and ul_elem.text:
            try:
                upper_limit = {'value': float(ul_elem.text), 'unit': ul_elem.get('uom', 'FT')}
            except ValueError:
                pass

        ll_elem = ts.find('aixm:lowerLimitAltitude', NS)
        if ll_elem is not None and ll_elem.text:
            try:
                lower_limit = {'value': float(ll_elem.text), 'unit': ll_elem.get('uom', 'FT')}
            except ValueError:
                pass

        altitude_interpretation = _text(ts, 'aixm:altitudeInterpretation')

        # Also check single altitude element (for legs with just one altitude)
        if upper_limit is None and lower_limit is None:
            alt_elem = ts.find('aixm:altitude', NS)
            if alt_elem is not None and alt_elem.text:
                try:
                    val = float(alt_elem.text)
                    unit = alt_elem.get('uom', 'FT')
                    upper_limit = {'value': val, 'unit': unit}
                    lower_limit = {'value': val, 'unit': unit}
                    if not altitude_interpretation:
                        altitude_interpretation = 'AT'
                except ValueError:
                    pass

        # Course and length (inside TimeSlice)
        course = _float(ts, 'aixm:course')
        length_nm = _float(ts, 'aixm:length')

        # Speed constraint
        speed_limit = _float(ts, 'aixm:speedLimit')

        # Waypoint resolution from startPoint (inside TimeSlice)
        waypoint_id = None
        waypoint_name = None
        lat = None
        lon = None

        start_point = ts.find('.//aixm:TerminalSegmentPoint', NS)
        if start_point is not None:
            # Try fixDesignatedPoint
            fix_ref = start_point.find('aixm:pointChoice_fixDesignatedPoint', NS)
            if fix_ref is not None:
                wp_uuid = _xlink_uuid(fix_ref)
                waypoint_name = _xlink_title(fix_ref)
                if wp_uuid and wp_uuid in waypoint_lookup:
                    waypoint_id = wp_uuid
                    lat = waypoint_lookup[wp_uuid]['lat']
                    lon = waypoint_lookup[wp_uuid]['lon']
                    if not waypoint_name:
                        waypoint_name = waypoint_lookup[wp_uuid].get('designator')

            # Try navaidSystem
            if lat is None:
                nav_ref = start_point.find('aixm:pointChoice_navaidSystem', NS)
                if nav_ref is not None:
                    nav_uuid = _xlink_uuid(nav_ref)
                    if not waypoint_name:
                        waypoint_name = _xlink_title(nav_ref)
                    if navaid_lookup and nav_uuid and nav_uuid in navaid_lookup:
                        waypoint_id = nav_uuid
                        lat = navaid_lookup[nav_uuid]['lat']
                        lon = navaid_lookup[nav_uuid]['lon']
                        if not waypoint_name:
                            waypoint_name = navaid_lookup[nav_uuid].get('designator')

        # Trajectory coordinates (inside TimeSlice)
        trajectory_coords: list[tuple[float, float]] | None = None
        trajectory = ts.find('.//aixm:trajectory', NS)
        if trajectory is not None:
            traj_coords = []
            for pos in trajectory.findall('.//gml:pos', NS):
                pt = _parse_pos(pos.text)
                if pt:
                    traj_coords.append(pt)
            pos_list = trajectory.find('.//gml:posList', NS)
            if pos_list is not None and pos_list.text:
                traj_coords.extend(_parse_pos_list(pos_list.text))
            if traj_coords:
                trajectory_coords = traj_coords

        # Fallback: use trajectory first coordinate if no waypoint position
        if lat is None and trajectory_coords:
            lon, lat = trajectory_coords[0]

        legs[leg_uuid] = {
            'leg_type': leg_type,
            'waypoint_id': waypoint_id,
            'waypoint_name': waypoint_name,
            'lat': lat,
            'lon': lon,
            'upper_limit': upper_limit,
            'lower_limit': lower_limit,
            'altitude_interpretation': altitude_interpretation,
            'course': course,
            'length_nm': length_nm,
            'speed_limit': speed_limit,
            'trajectory_coords': trajectory_coords,
        }

        elem.clear()

    logger.info(f"Parsed {len(legs)} procedure legs from {Path(xml_path).name}")
    return legs


def parse_procedures(xml_path: str, leg_lookup: dict[str, dict]) -> list[dict]:
    """
    Parse SID/STAR/IAP from AIXM Procedure XML.
    Must be called AFTER parse_legs so leg_lookup is available.

    Returns list of procedure dicts with resolved transitions and legs.
    """
    procedures: list[dict] = []

    proc_tag_map = {
        _fq(_AIXM, 'StandardInstrumentDeparture'): 'SID',
        _fq(_AIXM, 'StandardInstrumentArrival'): 'STAR',
        _fq(_AIXM, 'InstrumentApproachProcedure'): 'IAP',
    }

    context = etree.iterparse(xml_path, events=('end',))
    unresolved_legs = 0

    for event, elem in context:
        if elem.tag not in proc_tag_map:
            if elem.tag == _fq('http://www.aixm.aero/schema/5.1.1/message', 'hasMember'):
                elem.clear()
            continue

        proc_type = proc_tag_map[elem.tag]
        uuid = _get_uuid(elem)

        # Find TimeSlice
        ts_tag = elem.tag.split('}')[1] + 'TimeSlice' if '}' in elem.tag else elem.tag + 'TimeSlice'
        ts = elem.find(f'aixm:timeSlice/aixm:{ts_tag}', NS)
        if ts is None:
            elem.clear()
            continue

        name = _text(ts, 'aixm:name') or ''
        designator = _text(ts, 'aixm:designator') or ''
        rnav_text = _text(ts, 'aixm:RNAV')
        rnav = rnav_text == 'YES' if rnav_text else False

        # Airport reference
        airport_ref = ts.find('aixm:airportHeliport', NS)
        airport_uuid = ''
        airport_icao = ''
        if airport_ref is not None:
            airport_uuid = _xlink_uuid(airport_ref) or ''
            airport_icao = _xlink_title(airport_ref) or ''

        # Runway (from instruction element or direct)
        runway = None
        # Check various runway reference patterns
        for rwy_path in [
            './/aixm:departureRunwayTransition/aixm:runway',
            './/aixm:arrivalRunwayTransition/aixm:runway',
            './/aixm:landingRunwayEnd',
        ]:
            rwy_elem = ts.find(rwy_path, NS)
            if rwy_elem is not None:
                runway = _xlink_title(rwy_elem)
                if runway:
                    break

        # Parse transitions
        transitions: list[dict] = []
        for ft_elem in ts.findall('.//aixm:ProcedureTransition', NS):
            trans_id = _text(ft_elem, 'aixm:transitionId') or ''
            trans_type = _text(ft_elem, 'aixm:type') or 'COMMON'

            # Transition-level runway
            trans_runway = None
            for rwy_path in [
                'aixm:departureRunwayTransition/aixm:runway',
                'aixm:arrivalRunwayTransition/aixm:runway',
            ]:
                rwy_elem = ft_elem.find(rwy_path, NS)
                if rwy_elem is not None:
                    trans_runway = _xlink_title(rwy_elem)
                    if trans_runway:
                        break

            # Parse transition legs
            trans_legs: list[dict] = []
            for tl_elem in ft_elem.findall('.//aixm:ProcedureTransitionLeg', NS):
                seq_text = _text(tl_elem, 'aixm:seqNumberARINC')
                seq = int(seq_text) if seq_text else 0

                leg_ref = tl_elem.find('aixm:theSegmentLeg', NS)
                if leg_ref is not None:
                    leg_href = _xlink_uuid(leg_ref)
                    if leg_href and leg_href in leg_lookup:
                        leg_data = leg_lookup[leg_href]
                        trans_legs.append({
                            'seq': seq,
                            'leg_type': leg_data['leg_type'],
                            'waypoint_name': leg_data['waypoint_name'],
                            'lat': leg_data['lat'],
                            'lon': leg_data['lon'],
                            'upper_limit': leg_data['upper_limit'],
                            'lower_limit': leg_data['lower_limit'],
                            'altitude_interpretation': leg_data['altitude_interpretation'],
                            'course': leg_data['course'],
                            'speed_limit': leg_data.get('speed_limit'),
                            'trajectory_coords': leg_data['trajectory_coords'],
                        })
                    else:
                        unresolved_legs += 1
                        # Try to get gml:id-based lookup
                        gml_id_ref = leg_ref.get(f'{{{_XLINK}}}href', '')
                        # Try stripping urn:uuid: and looking up with different prefixes
                        for prefix in ('', 'uuid.', 'id.'):
                            alt_key = prefix + (gml_id_ref.replace('urn:uuid:', '') if 'urn:uuid:' in gml_id_ref else gml_id_ref)
                            if alt_key in leg_lookup:
                                leg_data = leg_lookup[alt_key]
                                trans_legs.append({
                                    'seq': seq,
                                    'leg_type': leg_data['leg_type'],
                                    'waypoint_name': leg_data['waypoint_name'],
                                    'lat': leg_data['lat'],
                                    'lon': leg_data['lon'],
                                    'upper_limit': leg_data['upper_limit'],
                                    'lower_limit': leg_data['lower_limit'],
                                    'altitude_interpretation': leg_data['altitude_interpretation'],
                                    'course': leg_data['course'],
                                    'speed_limit': leg_data.get('speed_limit'),
                                    'trajectory_coords': leg_data['trajectory_coords'],
                                })
                                unresolved_legs -= 1
                                break

            # Sort legs by sequence number
            trans_legs.sort(key=lambda x: x['seq'])

            transitions.append({
                'id': trans_id,
                'type': trans_type,
                'runway': trans_runway or runway,
                'legs': trans_legs,
            })

        procedures.append({
            'uuid': uuid,
            'name': name,
            'designator': designator,
            'type': proc_type,
            'airport_uuid': airport_uuid,
            'airport_icao': airport_icao,
            'runway': runway,
            'rnav': rnav,
            'transitions': transitions,
        })

        elem.clear()

    sids = sum(1 for p in procedures if p['type'] == 'SID')
    stars = sum(1 for p in procedures if p['type'] == 'STAR')
    iaps = sum(1 for p in procedures if p['type'] == 'IAP')
    logger.info(f"Parsed {len(procedures)} procedures ({sids} SIDs, {stars} STARs, {iaps} IAPs) from {Path(xml_path).name}")
    if unresolved_legs > 0:
        logger.warning(f"{unresolved_legs} leg references could not be resolved")

    return procedures
