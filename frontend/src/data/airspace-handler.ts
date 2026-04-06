import * as Cesium from 'cesium';
import type {
  AppState,
  AirspaceData,
  PointFeatureCollection,
  PositionUpdate,
} from '../types';
import {
  convertAltitudeToMeters,
  getAirspaceColor,
  getAirspaceTypeName,
  getICAOClassName,
  formatAltitudeInfo,
} from '../viewer/entity-builders';

// ── Airport handler ──

export function handleAirports(state: AppState, data: PointFeatureCollection): void {
  if (!state.viewer || !state.airportDataSource) return;

  console.log('Loading airports:', data.features?.length ?? 0);
  state.airportDataSource.entities.removeAll();
  if (!data.features) return;

  for (const feature of data.features) {
    const { geometry, properties } = feature;
    const [lon, lat, alt] = geometry.coordinates;

    state.airportDataSource.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat, alt ?? 0),
      point: {
        pixelSize: 12,
        color: Cesium.Color.CYAN,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 1,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: ((properties.icaoCode as string) || 'N/A') + '\n' + ((properties.name as string) || ''),
        font: '14px sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -10),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 100000),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      properties: properties as unknown as Cesium.PropertyBag,
    } as Cesium.Entity.ConstructorOptions);
  }

  state.elements.airportCount.textContent = String(data.features.length);
}

// ── Airspace handler ──

export function handleAirspaces(state: AppState, data: AirspaceData): void {
  if (!state.viewer || !state.airspaceDataSource) return;

  console.log('Loading airspaces:', data.features?.length ?? 0);
  state.airspaceDataSource.entities.removeAll();
  state.airspaceEntities.clear();
  if (!data.features) return;

  const defaultVisibleIds = data.metadata?.default_visible_ids ?? null;

  data.features.forEach((feature, index) => {
    const { geometry, properties } = feature;
    const airspaceId = properties._id || `airspace_${index}`;

    if (!state.airspaceVisibility.has(airspaceId)) {
      state.airspaceVisibility.set(
        airspaceId,
        defaultVisibleIds !== null ? defaultVisibleIds.includes(airspaceId) : true,
      );
    }

    const lowerAltitude = convertAltitudeToMeters(properties.lowerLimit) * state.heightScale;
    const upperAltitude = convertAltitudeToMeters(properties.upperLimit) * state.heightScale;
    const color = getAirspaceColor(properties.type, properties.icaoClass);

    let entity: Cesium.Entity | null = null;

    if (geometry.type === 'Polygon') {
      const coords = geometry.coordinates as number[][][];
      const positions = coords[0].map(c => Cesium.Cartesian3.fromDegrees(c[0], c[1], 0));

      entity = state.airspaceDataSource!.entities.add({
        id: airspaceId,
        name: properties.name || 'Unnamed Airspace',
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(positions),
          material: color.withAlpha(0.15),
          outline: true,
          outlineColor: color.withAlpha(0.8),
          outlineWidth: 2,
          extrudedHeight: upperAltitude,
          height: lowerAltitude,
          fill: true,
          perPositionHeight: false,
        },
        show: state.airspaceVisibility.get(airspaceId),
        properties: {
          entityType: 'airspace',
          ...properties,
          lowerAltitudeMeters: lowerAltitude,
          upperAltitudeMeters: upperAltitude,
          lowerAltitudeFeet: properties.lowerLimit,
          upperAltitudeFeet: properties.upperLimit,
        } as unknown as Cesium.PropertyBag,
      } as Cesium.Entity.ConstructorOptions);
    } else if (geometry.type === 'MultiPolygon') {
      const multiCoords = geometry.coordinates as number[][][][];
      multiCoords.forEach((polygonCoords, polyIndex) => {
        const positions = polygonCoords[0].map(c => Cesium.Cartesian3.fromDegrees(c[0], c[1], 0));

        const subEntity = state.airspaceDataSource!.entities.add({
          id: `${airspaceId}_${polyIndex}`,
          name: properties.name || 'Unnamed Airspace',
          polygon: {
            hierarchy: new Cesium.PolygonHierarchy(positions),
            material: color.withAlpha(0.15),
            outline: true,
            outlineColor: color.withAlpha(0.8),
            outlineWidth: 2,
            extrudedHeight: upperAltitude,
            height: lowerAltitude,
            fill: true,
            perPositionHeight: false,
          },
          show: state.airspaceVisibility.get(airspaceId),
          properties: {
            entityType: 'airspace',
            ...properties,
            lowerAltitudeMeters: lowerAltitude,
            upperAltitudeMeters: upperAltitude,
            lowerAltitudeFeet: properties.lowerLimit,
            upperAltitudeFeet: properties.upperLimit,
          } as unknown as Cesium.PropertyBag,
        } as Cesium.Entity.ConstructorOptions);

        if (polyIndex === 0) entity = subEntity;
      });
    }

    if (entity) {
      state.airspaceEntities.set(airspaceId, entity);
    }
  });

  state.elements.airspaceCount.textContent = String(data.features.length);
  updateAirspaceList(state);
  updateAirspaceVisibleCount(state);
}

// ── Navaid handler ──

export function handleNavaids(state: AppState, data: PointFeatureCollection): void {
  if (!state.viewer || !state.navaidDataSource) return;

  console.log('Loading navaids:', data.features?.length ?? 0);
  state.navaidDataSource.entities.removeAll();
  if (!data.features) return;

  for (const feature of data.features) {
    const { geometry, properties } = feature;
    const [lon, lat, alt] = geometry.coordinates;

    state.navaidDataSource.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat, (alt ?? 0) + 100),
      point: {
        pixelSize: 6,
        color: Cesium.Color.MAGENTA,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 1,
        heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
      },
      label: {
        text: properties.name as string,
        font: '10px sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -8),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 500000),
        heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
      },
      properties: properties as unknown as Cesium.PropertyBag,
    } as Cesium.Entity.ConstructorOptions);
  }

  state.elements.navaidCount.textContent = String(data.features.length);
}

// ── Reporting points handler ──

export function handleReportingPoints(state: AppState, data: PointFeatureCollection): void {
  if (!state.viewer || !state.reportingPointDataSource) return;

  console.log('Loading reporting points:', data.features?.length ?? 0);
  state.reportingPointDataSource.entities.removeAll();
  if (!data.features) return;

  const defaultVisibleIds = data.metadata?.default_visible_ids ?? null;

  for (const feature of data.features) {
    const { geometry, properties } = feature;
    const [lon, lat, alt] = geometry.coordinates;
    const rpId = properties._id as string;

    const defaultVisible = defaultVisibleIds !== null ? defaultVisibleIds.includes(rpId) : true;

    state.reportingPointDataSource.entities.add({
      position: Cesium.Cartesian3.fromDegrees(lon, lat, (alt ?? 0) + 100),
      point: {
        pixelSize: 12,
        color: Cesium.Color.ORANGE,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 1,
        heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
      },
      label: {
        text: (properties.name as string) || (properties.icao as string) || 'RP',
        font: '11px sans-serif',
        fillColor: Cesium.Color.ORANGE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -8),
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 500000),
        heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND,
      },
      show: defaultVisible,
      properties: properties as unknown as Cesium.PropertyBag,
    } as Cesium.Entity.ConstructorOptions);
  }

  state.elements.reportingPointCount.textContent = String(data.features.length);
}

// ── Position updates (live aircraft) ──

export function handlePositionUpdate(state: AppState, data: PositionUpdate): void {
  if (!state.viewer || !state.aircraftDataSource) return;

  const { icao24, latitude, longitude, altitude, geoaltitude, callsign, track, groundspeed } = data;
  const altitudeMeters = (altitude ?? geoaltitude ?? 0) * 0.3048 * state.heightScale;

  let aircraft = state.aircraft.get(icao24);

  if (!aircraft) {
    aircraft = state.aircraftDataSource.entities.add({
      position: Cesium.Cartesian3.fromDegrees(longitude, latitude, altitudeMeters),
      point: { pixelSize: 10, color: Cesium.Color.RED },
      label: {
        text: callsign || icao24,
        font: '14px sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -12),
        show: state.elements.showLabels.checked,
      },
      path: state.elements.showTrails.checked
        ? {
            resolution: 1,
            material: new Cesium.PolylineGlowMaterialProperty({
              glowPower: 0.1,
              color: Cesium.Color.RED.withAlpha(0.9),
            }),
            width: 3,
            leadTime: 0,
            trailTime: 60,
          }
        : undefined,
      properties: { icao24, callsign, groundspeed, track } as unknown as Cesium.PropertyBag,
    } as Cesium.Entity.ConstructorOptions);

    state.aircraft.set(icao24, aircraft);
  } else {
    aircraft.position = Cesium.Cartesian3.fromDegrees(longitude, latitude, altitudeMeters) as unknown as Cesium.PositionProperty;
    if (aircraft.label) {
      aircraft.label.text = new Cesium.ConstantProperty(callsign || icao24);
      aircraft.label.show = new Cesium.ConstantProperty(state.elements.showLabels.checked);
    }
  }

  state.elements.activeAircraft.textContent = String(state.aircraft.size);
}

// ── Height scale update ──

export function updateHeightScale(state: AppState): void {
  console.log(`Updating height scale to ${state.heightScale}x`);

  if (state.airspaceDataSource) {
    for (const entity of state.airspaceDataSource.entities.values) {
      if (entity.polygon && entity.properties) {
        const lowerLimit = (entity.properties as any).lowerLimit?._value;
        const upperLimit = (entity.properties as any).upperLimit?._value;
        if (lowerLimit && upperLimit) {
          entity.polygon.height = new Cesium.ConstantProperty(
            convertAltitudeToMeters(lowerLimit) * state.heightScale,
          );
          entity.polygon.extrudedHeight = new Cesium.ConstantProperty(
            convertAltitudeToMeters(upperLimit) * state.heightScale,
          );
        }
      }
    }
  }

  if (state.trajectoryDataSource) {
    for (const entity of state.trajectoryDataSource.entities.values) {
      if (entity.polyline && (entity.properties as any)?.icao24) {
        const icao24 = (entity.properties as any).icao24._value;
        const trajectoryData = state.trajectories.get(icao24);
        if (trajectoryData) {
          const positions = trajectoryData.map(pos =>
            Cesium.Cartesian3.fromDegrees(
              pos.longitude,
              pos.latitude,
              (pos.altitude ?? pos.geoaltitude ?? 0) * 0.3048 * state.heightScale,
            ),
          );
          entity.polyline.positions = new Cesium.ConstantProperty(positions);
        }
      }

      if (entity.point && !entity.polyline) {
        const props = entity.properties as any;
        if (props?.icao24 && props?.pointIndex !== undefined) {
          const icao24 = props.icao24._value;
          const pointIndex = props.pointIndex._value;
          const trajectoryData = state.trajectories.get(icao24);
          if (trajectoryData?.[pointIndex]) {
            const pos = trajectoryData[pointIndex];
            entity.position = Cesium.Cartesian3.fromDegrees(
              pos.longitude,
              pos.latitude,
              (pos.altitude ?? pos.geoaltitude ?? 0) * 0.3048 * state.heightScale,
            ) as unknown as Cesium.PositionProperty;
          }
        }
      }
    }
  }
}

// ── Airspace visibility management ──

export function toggleAirspace(state: AppState, airspaceId: string, visible: boolean): void {
  state.airspaceVisibility.set(airspaceId, visible);
  const entity = state.airspaceEntities.get(airspaceId);
  if (entity) entity.show = visible;

  // Also toggle MultiPolygon sub-entities
  if (state.airspaceDataSource) {
    for (const e of state.airspaceDataSource.entities.values) {
      if (e.id && e.id.startsWith(airspaceId + '_')) {
        e.show = visible;
      }
    }
  }

  updateAirspaceVisibleCount(state);
}

export function updateAirspaceVisibleCount(state: AppState): void {
  const groupLabels = document.querySelectorAll<HTMLElement>('.group-label[data-airspace-type]');

  groupLabels.forEach(label => {
    const type = parseInt(label.dataset.airspaceType!, 10);
    let visibleCount = 0;
    let totalCount = 0;

    state.airspaceEntities.forEach((entity, id) => {
      const entityType = (entity.properties as any)?.type?._value;
      if (entityType === type) {
        totalCount++;
        if (state.airspaceVisibility.get(id)) visibleCount++;
      }
    });

    label.textContent = `${getAirspaceTypeName(type)} (${visibleCount}/${totalCount})`;
  });

  if (state.elements.airspaceVisibleCount) {
    let totalVisible = 0;
    state.airspaceVisibility.forEach(v => { if (v) totalVisible++; });
    state.elements.airspaceVisibleCount.textContent =
      `(${totalVisible}/${state.airspaceVisibility.size})`;
  }
}

export function updateAirspaceList(state: AppState): void {
  if (!state.elements.airspaceList) return;

  const airspacesByType = new Map<number, Array<{
    id: string; name: string; entity: Cesium.Entity;
    type: number; icaoClass?: number;
    lowerAlt: any; upperAlt: any;
  }>>();

  state.airspaceEntities.forEach((entity, id) => {
    const props = entity.properties as any;
    const type: number = props.type?._value;
    const icaoClass: number | undefined = props.icaoClass?._value;
    const name: string = props.name?._value || 'Unnamed';
    if (type === undefined) return;

    if (!airspacesByType.has(type)) airspacesByType.set(type, []);
    airspacesByType.get(type)!.push({
      id, name, entity, type, icaoClass,
      lowerAlt: props.lowerAltitudeFeet?._value,
      upperAlt: props.upperAltitudeFeet?._value,
    });
  });

  state.elements.airspaceList.innerHTML = '';

  const sortedTypes = Array.from(airspacesByType.entries()).sort((a, b) => a[0] - b[0]);

  for (const [type, airspaces] of sortedTypes) {
    airspaces.sort((a, b) => a.name.localeCompare(b.name));

    const groupContainer = document.createElement('div');
    groupContainer.className = 'airspace-group';

    const groupHeader = document.createElement('div');
    groupHeader.className = 'airspace-group-header';

    const groupCheckbox = document.createElement('input');
    groupCheckbox.type = 'checkbox';
    groupCheckbox.className = 'group-checkbox';
    groupCheckbox.checked = airspaces.every(a => state.airspaceVisibility.get(a.id));
    groupCheckbox.addEventListener('change', () => {
      airspaces.forEach(a => toggleAirspace(state, a.id, groupCheckbox.checked));
      updateAirspaceList(state);
    });

    const groupLabel = document.createElement('span');
    groupLabel.className = 'group-label';
    const visibleInGroup = airspaces.filter(a => state.airspaceVisibility.get(a.id)).length;
    groupLabel.textContent = `${getAirspaceTypeName(type)} (${visibleInGroup}/${airspaces.length})`;
    groupLabel.dataset.airspaceType = String(type);

    const collapseToggle = document.createElement('button');
    collapseToggle.className = 'collapse-toggle';
    collapseToggle.textContent = '\u25B6';

    const groupContent = document.createElement('div');
    groupContent.className = 'airspace-group-content collapsed';

    collapseToggle.addEventListener('click', () => {
      groupContent.classList.toggle('collapsed');
      collapseToggle.textContent = groupContent.classList.contains('collapsed') ? '\u25B6' : '\u25BC';
    });

    groupHeader.appendChild(groupCheckbox);
    groupHeader.appendChild(groupLabel);
    groupHeader.appendChild(collapseToggle);

    for (const airspace of airspaces) {
      const item = document.createElement('div');
      item.className = 'airspace-item';
      item.dataset.airspaceId = airspace.id;

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = state.airspaceVisibility.get(airspace.id) === true;
      checkbox.addEventListener('change', () => toggleAirspace(state, airspace.id, checkbox.checked));

      const label = document.createElement('label');
      const altInfo = formatAltitudeInfo(airspace.lowerAlt, airspace.upperAlt);
      label.textContent = `${airspace.name} ${altInfo}`;
      label.title = `Type: ${airspace.type}, Class: ${getICAOClassName(airspace.icaoClass)}`;

      item.appendChild(checkbox);
      item.appendChild(label);
      groupContent.appendChild(item);
    }

    groupContainer.appendChild(groupHeader);
    groupContainer.appendChild(groupContent);
    state.elements.airspaceList.appendChild(groupContainer);
  }

  if (state.elements.airspaceSearch?.value) {
    filterAirspaceList(state, state.elements.airspaceSearch.value);
  }
}

export function filterAirspaceList(state: AppState, searchTerm: string): void {
  if (!state.elements.airspaceList) return;

  const terms = searchTerm.split(',').map(t => t.trim().toLowerCase()).filter(t => t.length > 0);
  const items = state.elements.airspaceList.querySelectorAll<HTMLElement>('.airspace-item');

  items.forEach(item => {
    const label = item.querySelector('label');
    const text = label?.textContent?.toLowerCase() ?? '';
    item.style.display = terms.length === 0 || terms.some(term => text.includes(term)) ? 'flex' : 'none';
  });

  const groups = state.elements.airspaceList.querySelectorAll<HTMLElement>('.airspace-group');
  groups.forEach(group => {
    const content = group.querySelector('.airspace-group-content');
    const visibleItems = content
      ? Array.from(content.querySelectorAll<HTMLElement>('.airspace-item')).filter(
          item => item.style.display !== 'none',
        )
      : [];
    group.style.display = visibleItems.length > 0 ? 'block' : 'none';
  });
}

// ── Aircraft list management ──

export function updateAircraftList(state: AppState): void {
  if (!state.elements.aircraftList) return;

  const callsigns = Array.from(state.trajectoryAircraft).sort();
  state.elements.aircraftList.innerHTML = '';

  if (callsigns.length === 0) {
    state.elements.aircraftList.innerHTML =
      '<div style="padding: 8px; color: #aaa; text-align: center;">No aircraft loaded</div>';
    state.elements.aircraftVisibleCount.textContent = '';
    return;
  }

  for (const callsign of callsigns) {
    const item = document.createElement('div');
    item.className = 'aircraft-item';
    item.dataset.callsign = callsign;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.aircraftVisibility.get(callsign) !== false;
    checkbox.addEventListener('change', () => toggleAircraft(state, callsign, checkbox.checked));

    const label = document.createElement('label');
    label.textContent = callsign || 'Unknown';
    label.addEventListener('click', () => {
      checkbox.checked = !checkbox.checked;
      toggleAircraft(state, callsign, checkbox.checked);
    });

    item.appendChild(checkbox);
    item.appendChild(label);
    state.elements.aircraftList.appendChild(item);
  }

  updateAircraftVisibleCount(state);
}

export function toggleAircraft(state: AppState, callsign: string, visible: boolean): void {
  state.aircraftVisibility.set(callsign, visible);

  if (state.trajectoryDataSource) {
    for (const entity of state.trajectoryDataSource.entities.values) {
      if ((entity.properties as any)?.callsign?._value === callsign) {
        entity.show = visible;
      }
    }
  }

  updateAircraftVisibleCount(state);
}

export function toggleAllAircraft(state: AppState, visible: boolean): void {
  const checkboxes = state.elements.aircraftList.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  checkboxes.forEach(checkbox => {
    checkbox.checked = visible;
    const callsign = (checkbox.parentElement as HTMLElement).dataset.callsign!;
    state.aircraftVisibility.set(callsign, visible);
  });

  if (state.trajectoryDataSource) {
    for (const entity of state.trajectoryDataSource.entities.values) {
      if ((entity.properties as any)?.callsign) {
        entity.show = visible;
      }
    }
  }

  updateAircraftVisibleCount(state);
}

export function filterAircraftList(state: AppState, searchText: string): void {
  if (!state.elements.aircraftList) return;

  const terms = searchText.toLowerCase().split(/\s+/).filter(t => t.length > 0);
  const items = state.elements.aircraftList.querySelectorAll<HTMLElement>('.aircraft-item');

  items.forEach(item => {
    const label = item.querySelector('label');
    const text = label?.textContent?.toLowerCase() ?? '';
    item.style.display = terms.length === 0 || terms.some(term => text.includes(term)) ? 'flex' : 'none';
  });
}

function updateAircraftVisibleCount(state: AppState): void {
  const total = state.trajectoryAircraft.size;
  const visible = Array.from(state.aircraftVisibility.values()).filter(v => v).length;
  state.elements.aircraftVisibleCount.textContent = total > 0 ? `(${visible}/${total})` : '';
}

// ── Track width update ──

export function updateTrackWidth(state: AppState): void {
  console.log(`Updating track width to ${state.trackWidth}px`);

  if (state.trajectoryDataSource) {
    for (const entity of state.trajectoryDataSource.entities.values) {
      if (entity.polyline && state.selectedEntity !== entity) {
        entity.polyline.width = new Cesium.ConstantProperty(state.trackWidth);
      }
    }
  }
}
