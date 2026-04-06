import * as Cesium from 'cesium';
import type { AppState } from '../types';
import { getAltitudeUnitString, getReferenceString } from '../viewer/entity-builders';
import { formatProcedureInfo } from '../data/procedure-handler';

const HOVER_DEBOUNCE_MS = 50;

/**
 * Setup entity selection with debounced hover (50ms) and click handling.
 * Fixes the original performance issue of calling scene.pick() ~60 times/sec.
 */
export function setupEntitySelection(state: AppState): void {
  if (!state.viewer) return;

  const handler = new Cesium.ScreenSpaceEventHandler(state.viewer.scene.canvas);

  // Debounced hover handler
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;

  handler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.MotionEvent) => {
    if (hoverTimer) clearTimeout(hoverTimer);

    hoverTimer = setTimeout(() => {
      if (!state.viewer) return;
      const pickedObject = state.viewer.scene.pick(movement.endPosition);

      if (Cesium.defined(pickedObject) && Cesium.defined(pickedObject.id)) {
        const entity = pickedObject.id as Cesium.Entity;
        showEntityInfo(state, entity, movement.endPosition);
      } else {
        hideEntityInfo(state);
      }
    }, HOVER_DEBOUNCE_MS);
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

  // Click handler (no debounce needed)
  handler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
    if (!state.viewer) return;
    const pickedObject = state.viewer.scene.pick(movement.position);

    if (Cesium.defined(pickedObject) && Cesium.defined(pickedObject.id)) {
      handleEntityClick(state, pickedObject.id as Cesium.Entity);
    } else {
      clearEntitySelection(state);
    }
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
}

// ── Click handling ──

function handleEntityClick(state: AppState, entity: Cesium.Entity): void {
  const properties = entity.properties;
  if (!properties) return;

  const entityType = (properties as any).entityType?._value || detectEntityType(entity);
  console.log(`Clicked on ${entityType}:`, entity);

  clearEntitySelection(state);

  switch (entityType) {
    case 'trajectory':
      handleTrajectoryClick(state, entity);
      break;
    case 'airspace':
      console.log('Airspace clicked:', (properties as any).name?._value);
      break;
    case 'aircraft':
      console.log('Aircraft clicked:', (properties as any).callsign?._value);
      break;
  }
}

function handleTrajectoryClick(state: AppState, entity: Cesium.Entity): void {
  if (!entity.polyline) return;

  state.selectedEntity = entity;
  state.originalEntityMaterial = entity.polyline.material;

  entity.polyline.material = new Cesium.PolylineGlowMaterialProperty({
    glowPower: 0.3,
    color: Cesium.Color.YELLOW,
  });

  const currentWidth = (entity.polyline.width as any)?._value ?? state.trackWidth;
  entity.polyline.width = new Cesium.ConstantProperty(currentWidth * 1.5);

  console.log(
    `Highlighted trajectory: ${(entity.properties as any).callsign?._value || (entity.properties as any).icao24?._value}`,
  );
}

export function clearEntitySelection(state: AppState): void {
  if (state.selectedEntity) {
    if (state.selectedEntity.polyline) {
      if (state.originalEntityMaterial) {
        state.selectedEntity.polyline.material = state.originalEntityMaterial as Cesium.MaterialProperty;
      }
      state.selectedEntity.polyline.width = new Cesium.ConstantProperty(state.trackWidth);
    }
    state.selectedEntity = null;
    state.originalEntityMaterial = null;
  }
}

// ── Info display ──

function showEntityInfo(
  state: AppState,
  entity: Cesium.Entity,
  screenPosition: Cesium.Cartesian2,
): void {
  const html = getEntityInfoHTML(state, entity);
  if (!html) {
    hideEntityInfo(state);
    return;
  }

  state.elements.infoContent.innerHTML = html;

  const offset = 15;
  state.elements.infoPanel.style.left = screenPosition.x + offset + 'px';
  state.elements.infoPanel.style.top = screenPosition.y + offset + 'px';
  state.elements.infoPanel.classList.add('visible');
}

function hideEntityInfo(state: AppState): void {
  state.elements.infoPanel.classList.remove('visible');
}

function detectEntityType(entity: Cesium.Entity): string {
  const props = entity.properties as any;
  const entityType = props?.entityType?._value;
  if (entityType === 'procedure_waypoint' || entityType === 'procedure_line') return 'procedure';
  if (entity.polygon) return 'airspace';
  if (entity.polyline && props?.icao24) return 'trajectory';
  if (entity.billboard || entity.model) return 'aircraft';
  return 'unknown';
}

function getEntityInfoHTML(state: AppState, entity: Cesium.Entity): string | null {
  const properties = entity.properties;
  if (!properties) return null;

  const entityType = (properties as any).entityType?._value || detectEntityType(entity);

  switch (entityType) {
    case 'airspace': return formatAirspaceInfo(entity);
    case 'trajectory': return formatTrajectoryInfo(state, entity);
    case 'aircraft': return formatAircraftInfo(entity);
    case 'procedure': return formatProcedureInfo(entity);
    default: return formatGenericInfo(entity);
  }
}

function formatAirspaceInfo(entity: Cesium.Entity): string {
  const p = entity.properties as any;
  const name = p.name?._value || entity.name || 'Unknown Airspace';
  const type = p.type?._value ?? 'N/A';
  const icaoClass = p.icaoClass?._value ?? '';
  const category = icaoClass ? `${type} (${icaoClass})` : String(type);

  const lowerLimit = p.lowerLimit?._value || {};
  const upperLimit = p.upperLimit?._value || {};

  const lowerValue = lowerLimit.value ?? 0;
  const lowerUnit = getAltitudeUnitString(lowerLimit.unit);
  const lowerRef = getReferenceString(lowerLimit.referenceDatum);

  const upperValue = upperLimit.value ?? 0;
  const upperUnit = getAltitudeUnitString(upperLimit.unit);
  const upperRef = getReferenceString(upperLimit.referenceDatum);

  return `
    <h4>${name}</h4>
    <div class="info-row"><span class="info-label">Category</span><span class="info-value">${category}</span></div>
    <div class="info-row"><span class="info-label">Lower Limit</span><span class="info-value">${lowerValue} ${lowerUnit} ${lowerRef}</span></div>
    <div class="info-row"><span class="info-label">Upper Limit</span><span class="info-value">${upperValue} ${upperUnit} ${upperRef}</span></div>
  `;
}

function formatTrajectoryInfo(state: AppState, entity: Cesium.Entity): string {
  const p = entity.properties as any;
  const callsign = p.callsign?._value || p.icao24?._value || 'Unknown';
  const icao24 = p.icao24?._value || 'N/A';

  const pointIndex = p.pointIndex?._value;
  let positionInfo = '';

  if (pointIndex !== undefined && state.trajectories.has(icao24)) {
    const positions = state.trajectories.get(icao24)!;
    if (positions[pointIndex]) {
      const pos = positions[pointIndex];
      const altitude = pos.altitude ?? pos.geoaltitude ?? 0;
      positionInfo = `
        <div class="info-row"><span class="info-label">Altitude</span><span class="info-value">${altitude.toFixed(0)} ft</span></div>
        <div class="info-row"><span class="info-label">Latitude</span><span class="info-value">${pos.latitude.toFixed(5)}</span></div>
        <div class="info-row"><span class="info-label">Longitude</span><span class="info-value">${pos.longitude.toFixed(5)}</span></div>
      `;
    }
  } else if (entity.polyline) {
    const trajData = state.trajectories.get(icao24);
    if (trajData && trajData.length > 0) {
      const avgAlt = trajData.reduce((sum, p) => sum + (p.altitude ?? p.geoaltitude ?? 0), 0) / trajData.length;
      positionInfo = `
        <div class="info-row"><span class="info-label">Points</span><span class="info-value">${trajData.length}</span></div>
        <div class="info-row"><span class="info-label">Avg Altitude</span><span class="info-value">${avgAlt.toFixed(0)} ft</span></div>
      `;
    }
  }

  return `
    <h4>${callsign}</h4>
    <div class="info-row"><span class="info-label">ICAO24</span><span class="info-value">${icao24}</span></div>
    ${positionInfo}
  `;
}

function formatAircraftInfo(entity: Cesium.Entity): string {
  const p = entity.properties as any;
  const callsign = p.callsign?._value || 'Unknown';
  const icao24 = p.icao24?._value || 'N/A';
  const altitude = p.altitude?._value ?? 0;

  return `
    <h4>${callsign}</h4>
    <div class="info-row"><span class="info-label">ICAO24</span><span class="info-value">${icao24}</span></div>
    <div class="info-row"><span class="info-label">Altitude</span><span class="info-value">${altitude} ft</span></div>
  `;
}

function formatGenericInfo(entity: Cesium.Entity): string {
  const p = entity.properties as any;
  const name = p.name?._value || entity.name || 'Unknown';
  let html = `<h4>${name}</h4>`;

  const propertyNames = p.propertyNames || [];
  for (const propName of propertyNames) {
    const value = p[propName]?._value;
    if (value !== undefined && value !== null && propName !== 'entityType') {
      html += `<div class="info-row"><span class="info-label">${propName}</span><span class="info-value">${value}</span></div>`;
    }
  }

  return html;
}
