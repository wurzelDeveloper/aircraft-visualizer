import * as Cesium from 'cesium';
import type {
  AppState,
  ProcedureData,
  ProceduresResponse,
  ProcedureLeg,
  ProcedureAltitudeConstraint,
  RunwayData,
} from '../types';
import type { WsManager } from '../websocket/ws-manager';

// ── Procedure colors ──

const PROCEDURE_COLORS: Record<string, Cesium.Color> = {
  SID: Cesium.Color.fromCssColorString('#00CC66').withAlpha(0.85),
  STAR: Cesium.Color.fromCssColorString('#3399FF').withAlpha(0.85),
  IAP: Cesium.Color.fromCssColorString('#FFCC00').withAlpha(0.85),
};

const WAYPOINT_COLORS: Record<string, Cesium.Color> = {
  SID: Cesium.Color.fromCssColorString('#00FF80'),
  STAR: Cesium.Color.fromCssColorString('#66BBFF'),
  IAP: Cesium.Color.fromCssColorString('#FFE066'),
};

// ── Altitude helpers ──

export function convertProcedureAltitudeToMeters(
  constraint: ProcedureAltitudeConstraint | null,
): number {
  if (!constraint) return 0;
  if (constraint.unit === 'FL') return constraint.value * 100 * 0.3048;
  return constraint.value * 0.3048; // FT
}

export function formatAltitudeConstraint(leg: ProcedureLeg): string {
  const upper = leg.upper_limit;
  const lower = leg.lower_limit;
  const interp = leg.altitude_interpretation;

  const fmt = (c: ProcedureAltitudeConstraint): string =>
    c.unit === 'FL' ? `FL${c.value}` : `${c.value}ft`;

  if (!upper && !lower) return '';

  if (interp === 'BETWEEN' && upper && lower) {
    return `${fmt(lower)} - ${fmt(upper)}`;
  }
  if (interp === 'AT' && lower) {
    return `AT ${fmt(lower)}`;
  }
  if (interp === 'ABOVE_LOWER' && lower) {
    return `AT OR ABOVE ${fmt(lower)}`;
  }
  if (interp === 'BELOW_UPPER' && upper) {
    return `AT OR BELOW ${fmt(upper)}`;
  }
  if (lower && upper) {
    return `${fmt(lower)} - ${fmt(upper)}`;
  }
  if (lower) return fmt(lower);
  if (upper) return fmt(upper);
  return '';
}

// ── WebSocket commands ──

export function requestProcedures(
  airportIcao: string,
  ws: WsManager,
  state: AppState,
): void {
  if (state.loadedProcedureAirports.has(airportIcao)) return;

  ws.send('get_procedures', { airport_icao: airportIcao });
  ws.send('get_runways', { airport_icao: airportIcao });
}

// ── Response handlers ──

export function handleProceduresResponse(
  data: ProceduresResponse,
  state: AppState,
): void {
  const { airport_icao, procedures } = data;
  state.procedures.set(airport_icao, procedures);
  state.loadedProcedureAirports.add(airport_icao);

  // Initialize visibility (all off by default)
  for (const proc of procedures) {
    if (!state.procedureVisibility.has(proc.uuid)) {
      state.procedureVisibility.set(proc.uuid, false);
    }
  }

  console.log(
    `Loaded ${procedures.length} procedures for ${airport_icao}`,
  );
}

export function handleRunwaysResponse(
  data: { airport_icao: string; runways: RunwayData[] },
  state: AppState,
): void {
  state.runways.set(data.airport_icao, data.runways);
}

// ── Rendering ──

export function renderProcedure(
  procedure: ProcedureData,
  state: AppState,
): void {
  if (!state.procedureDataSource) return;

  const color = PROCEDURE_COLORS[procedure.type] || Cesium.Color.WHITE;
  const wpColor = WAYPOINT_COLORS[procedure.type] || Cesium.Color.WHITE;

  for (const transition of procedure.transitions) {
    const allPositions: Cesium.Cartesian3[] = [];
    let prevAltMeters = 0;

    for (const leg of transition.legs) {
      // Determine altitude for this leg
      const altMeters =
        convertProcedureAltitudeToMeters(leg.lower_limit) || prevAltMeters;
      if (altMeters > 0) prevAltMeters = altMeters;

      // Build polyline segment from trajectory_coords or waypoint
      if (leg.trajectory_coords && leg.trajectory_coords.length > 0) {
        for (const coord of leg.trajectory_coords) {
          allPositions.push(
            Cesium.Cartesian3.fromDegrees(coord[0], coord[1], altMeters),
          );
        }
      } else if (leg.lat != null && leg.lon != null) {
        allPositions.push(
          Cesium.Cartesian3.fromDegrees(leg.lon, leg.lat, altMeters),
        );
      }

      // Create waypoint marker
      if (leg.lat != null && leg.lon != null && leg.waypoint_name) {
        const entityId = `proc_wp_${procedure.uuid}_${transition.id}_${leg.seq}`;

        // Skip if entity already exists
        if (state.procedureDataSource.entities.getById(entityId)) continue;

        state.procedureDataSource.entities.add({
          id: entityId,
          position: Cesium.Cartesian3.fromDegrees(leg.lon, leg.lat, altMeters),
          point: {
            pixelSize: 7,
            color: wpColor,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 1,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: leg.waypoint_name,
            font: '11px sans-serif',
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -10),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(
              0,
              150000,
            ),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          properties: {
            entityType: 'procedure_waypoint',
            procedureUuid: procedure.uuid,
            procedureName: procedure.name,
            procedureType: procedure.type,
            waypointName: leg.waypoint_name,
            legType: leg.leg_type,
            altitudeConstraint: formatAltitudeConstraint(leg),
            seq: leg.seq,
          } as any,
        });
      }
    }

    // Create polyline for the transition
    if (allPositions.length >= 2) {
      const polylineId = `proc_line_${procedure.uuid}_${transition.id}`;

      if (!state.procedureDataSource.entities.getById(polylineId)) {
        state.procedureDataSource.entities.add({
          id: polylineId,
          polyline: {
            positions: allPositions,
            width: 3,
            material: new Cesium.PolylineGlowMaterialProperty({
              glowPower: 0.15,
              color: color,
            }),
            clampToGround: false,
          },
          properties: {
            entityType: 'procedure_line',
            procedureUuid: procedure.uuid,
            procedureName: procedure.name,
            procedureType: procedure.type,
            designator: procedure.designator,
            transitionId: transition.id,
            transitionType: transition.type,
            runway: transition.runway || procedure.runway,
          } as any,
        });
      }
    }
  }

  state.procedureVisibility.set(procedure.uuid, true);
}

export function removeProcedure(
  procedureUuid: string,
  state: AppState,
): void {
  if (!state.procedureDataSource) return;

  const toRemove: string[] = [];
  const entities = state.procedureDataSource.entities.values;
  for (let i = 0; i < entities.length; i++) {
    const entity = entities[i];
    const props = entity.properties as any;
    if (props?.procedureUuid?._value === procedureUuid) {
      toRemove.push(entity.id);
    }
  }
  for (const id of toRemove) {
    state.procedureDataSource.entities.removeById(id);
  }
  state.procedureVisibility.set(procedureUuid, false);
}

export function toggleProcedure(
  procedureUuid: string,
  visible: boolean,
  state: AppState,
): void {
  if (visible) {
    // Find and render the procedure
    for (const [, procs] of state.procedures) {
      const proc = procs.find((p) => p.uuid === procedureUuid);
      if (proc) {
        renderProcedure(proc, state);
        return;
      }
    }
  } else {
    removeProcedure(procedureUuid, state);
  }
}

export function toggleAllForAirport(
  airportIcao: string,
  type: 'SID' | 'STAR' | 'IAP' | null,
  visible: boolean,
  state: AppState,
): void {
  const procs = state.procedures.get(airportIcao);
  if (!procs) return;

  for (const proc of procs) {
    if (type === null || proc.type === type) {
      toggleProcedure(proc.uuid, visible, state);
    }
  }
}

export function clearAllProcedures(state: AppState): void {
  if (state.procedureDataSource) {
    state.procedureDataSource.entities.removeAll();
  }
  for (const [key] of state.procedureVisibility) {
    state.procedureVisibility.set(key, false);
  }
}

// ── Procedure panel tree builder ──

export function buildProcedureTree(
  airportIcao: string,
  state: AppState,
): string {
  const procs = state.procedures.get(airportIcao);
  if (!procs || procs.length === 0) {
    return '<div class="proc-empty">No procedures loaded</div>';
  }

  // Group by runway -> type -> procedures
  const groups = new Map<string, Map<string, ProcedureData[]>>();

  for (const proc of procs) {
    // Determine runway from the procedure or its transitions
    let runway = proc.runway || '';
    if (!runway && proc.transitions.length > 0) {
      runway = proc.transitions[0].runway || '';
    }
    const rwyKey = runway || 'Common';

    if (!groups.has(rwyKey)) {
      groups.set(rwyKey, new Map());
    }
    const typeMap = groups.get(rwyKey)!;
    if (!typeMap.has(proc.type)) {
      typeMap.set(proc.type, []);
    }
    typeMap.get(proc.type)!.push(proc);
  }

  // Sort runway keys
  const sortedRunways = [...groups.keys()].sort((a, b) => {
    if (a === 'Common') return 1;
    if (b === 'Common') return -1;
    return a.localeCompare(b);
  });

  let html = '';
  for (const rwyKey of sortedRunways) {
    const typeMap = groups.get(rwyKey)!;
    const rwyLabel = rwyKey === 'Common' ? 'Common' : `RWY ${rwyKey}`;

    html += `<div class="proc-runway-group">`;
    html += `<div class="proc-runway-header" data-collapsed="false">`;
    html += `<span class="collapse-icon">&#9660;</span> ${rwyLabel}`;
    html += `</div><div class="proc-runway-content">`;

    for (const procType of ['SID', 'STAR', 'IAP']) {
      const typeProcs = typeMap.get(procType);
      if (!typeProcs || typeProcs.length === 0) continue;

      // Sort by name
      typeProcs.sort((a, b) => a.name.localeCompare(b.name));

      const typeLabel = procType === 'IAP' ? 'Approaches' : `${procType}s`;
      html += `<div class="proc-type-group">`;
      html += `<div class="proc-type-header">${typeLabel} (${typeProcs.length})</div>`;

      for (const proc of typeProcs) {
        const isVisible = state.procedureVisibility.get(proc.uuid) || false;
        const checked = isVisible ? 'checked' : '';
        const rnavBadge = proc.rnav
          ? '<span class="proc-rnav" title="RNAV">R</span>'
          : '';
        const typeCls = proc.type.toLowerCase();

        html += `<div class="proc-item">`;
        html += `<input type="checkbox" data-proc-uuid="${proc.uuid}" ${checked}>`;
        html += `<span class="proc-name">${proc.designator || proc.name}</span>`;
        html += `<span class="proc-tag ${typeCls}">${proc.type}</span>`;
        html += rnavBadge;
        html += `</div>`;
      }

      html += `</div>`;
    }

    html += `</div></div>`;
  }

  return html;
}

// ── Info formatting for entity-info.ts ──

export function formatProcedureInfo(entity: Cesium.Entity): string {
  const p = entity.properties as any;
  const name = p.procedureName?._value || 'Unknown';
  const type = p.procedureType?._value || '';
  const entityType = p.entityType?._value || '';

  if (entityType === 'procedure_waypoint') {
    const wpName = p.waypointName?._value || '';
    const altConstraint = p.altitudeConstraint?._value || '';
    const legType = p.legType?._value || '';

    let html = `<h4>${wpName}</h4>`;
    html += `<div class="info-row"><span class="info-label">Procedure</span><span class="info-value">${name}</span></div>`;
    html += `<div class="info-row"><span class="info-label">Type</span><span class="info-value">${type}</span></div>`;
    if (legType) {
      html += `<div class="info-row"><span class="info-label">Leg Type</span><span class="info-value">${legType}</span></div>`;
    }
    if (altConstraint) {
      html += `<div class="info-row"><span class="info-label">Altitude</span><span class="info-value">${altConstraint}</span></div>`;
    }
    return html;
  }

  // Procedure line
  const designator = p.designator?._value || '';
  const transId = p.transitionId?._value || '';
  const runway = p.runway?._value || '';

  let html = `<h4>${name}</h4>`;
  if (designator) {
    html += `<div class="info-row"><span class="info-label">Designator</span><span class="info-value">${designator}</span></div>`;
  }
  html += `<div class="info-row"><span class="info-label">Type</span><span class="info-value">${type}</span></div>`;
  if (runway) {
    html += `<div class="info-row"><span class="info-label">Runway</span><span class="info-value">${runway}</span></div>`;
  }
  if (transId) {
    html += `<div class="info-row"><span class="info-label">Transition</span><span class="info-value">${transId}</span></div>`;
  }
  return html;
}
