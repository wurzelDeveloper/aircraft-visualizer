import * as Cesium from 'cesium';
import type { AppState, TrajectoryData } from '../types';
import { updateAircraftList } from './airspace-handler';

const ENTITY_COUNT_WARNING_THRESHOLD = 5000;

export function handleTrajectoryList(state: AppState, data: { files: string[] }): void {
  console.log('Available trajectories:', data.files);
  state.elements.trajectoryFiles.innerHTML = '<option value="">Select trajectory file...</option>';

  for (const file of data.files) {
    const option = document.createElement('option');
    option.value = file;
    option.textContent = file;
    state.elements.trajectoryFiles.appendChild(option);
  }
}

export function handleTrajectoryMetadata(
  state: AppState,
  data: { aircraft_count: number; total_points: number },
): void {
  console.log('Trajectory metadata:', data);
  state.elements.aircraftCount.textContent = String(data.aircraft_count);
  state.elements.pointCount.textContent = String(data.total_points);
  state.elements.playBtn.disabled = false;

  // Entity count guard
  if (data.total_points > ENTITY_COUNT_WARNING_THRESHOLD) {
    console.warn(
      `Large dataset: ${data.total_points} points. Consider disabling point-per-position mode.`,
    );
  }
}

export function handleTrajectoryData(state: AppState, data: TrajectoryData): void {
  if (!state.viewer || !state.trajectoryDataSource) return;

  console.log(`Received trajectory for ${data.icao24}:`, data.positions.length, 'positions');

  const callsign = data.callsign || data.icao24;
  state.trajectoryAircraft.add(callsign);

  if (!state.aircraftVisibility.has(callsign)) {
    state.aircraftVisibility.set(callsign, true);
  }

  updateAircraftList(state);

  state.trajectories.set(data.icao24, data.positions);

  const positions = data.positions.map(pos =>
    Cesium.Cartesian3.fromDegrees(
      pos.longitude,
      pos.latitude,
      (pos.altitude ?? pos.geoaltitude ?? 0) * 0.3048 * state.heightScale,
    ),
  );

  const width = data.width ?? state.trackWidth;
  const glowPower = data.glow_power ?? 0.2;
  const opacity = data.opacity ?? 0.7;
  const showPoints = data.show_points ?? false;
  const pointSize = data.point_size ?? 5;
  const showGroundTrack = data.show_ground_track ?? false;
  const groundTrackOpacity = data.ground_track_opacity ?? 0.1;

  let color: Cesium.Color;
  if (data.color) {
    color = Cesium.Color.fromCssColorString(data.color);
    if (opacity !== undefined) color = color.withAlpha(opacity);
  } else {
    color = Cesium.Color.fromRandom({ alpha: opacity });
  }

  const isVisible = state.aircraftVisibility.get(callsign) !== false;

  // Main polyline entity
  state.trajectoryDataSource.entities.add({
    polyline: {
      positions: positions,
      width: width,
      material: new Cesium.PolylineGlowMaterialProperty({
        glowPower: glowPower,
        color: color,
      }),
    },
    show: isVisible,
    properties: {
      entityType: 'trajectory',
      icao24: data.icao24,
      callsign: data.callsign,
    } as unknown as Cesium.PropertyBag,
  } as Cesium.Entity.ConstructorOptions);

  // Point-per-position entities (with entity count guard)
  if (showPoints) {
    if (positions.length > ENTITY_COUNT_WARNING_THRESHOLD) {
      console.warn(
        `showPoints requested for ${positions.length} positions — this creates ${positions.length} entities. Performance may degrade.`,
      );
    }

    for (let i = 0; i < positions.length; i++) {
      state.trajectoryDataSource.entities.add({
        position: positions[i],
        point: {
          pixelSize: pointSize,
          color: color,
          outlineColor: Cesium.Color.WHITE.withAlpha(0.5),
          outlineWidth: 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        show: isVisible,
        properties: {
          entityType: 'trajectory',
          icao24: data.icao24,
          callsign: data.callsign,
          pointIndex: i,
        } as unknown as Cesium.PropertyBag,
      } as Cesium.Entity.ConstructorOptions);
    }
  }

  // Ground track
  if (showGroundTrack && positions.length > 0) {
    const groundPositions = positions.map(pos => {
      const cartographic = Cesium.Cartographic.fromCartesian(pos);
      return Cesium.Cartesian3.fromRadians(cartographic.longitude, cartographic.latitude, 0);
    });

    state.trajectoryDataSource.entities.add({
      polyline: {
        positions: groundPositions,
        width: width,
        material: color.withAlpha(groundTrackOpacity * 2),
      },
      show: isVisible,
      properties: {
        icao24: data.icao24,
        callsign: data.callsign,
        type: 'groundTrack',
      } as unknown as Cesium.PropertyBag,
    } as Cesium.Entity.ConstructorOptions);

    // Wall connecting trajectory to ground
    const minimumHeights = new Array(positions.length).fill(0);
    const maximumHeights = positions.map(pos => {
      const cartographic = Cesium.Cartographic.fromCartesian(pos);
      return cartographic.height;
    });

    state.trajectoryDataSource.entities.add({
      wall: {
        positions: positions,
        minimumHeights: minimumHeights,
        maximumHeights: maximumHeights,
        material: color.withAlpha(groundTrackOpacity),
      },
      show: isVisible,
      properties: {
        icao24: data.icao24,
        callsign: data.callsign,
        type: 'groundTrackWall',
      } as unknown as Cesium.PropertyBag,
    } as Cesium.Entity.ConstructorOptions);
  }
}

// ── Trajectory loading / playback ──

export function loadTrajectory(state: AppState, ws: { send: (cmd: string, params: Record<string, unknown>) => void }): void {
  const file = state.elements.trajectoryFiles.value;
  if (!file) {
    alert('Please select a trajectory file');
    return;
  }

  const vizMode = (document.querySelector('input[name="vizMode"]:checked') as HTMLInputElement)?.value ?? 'static';

  console.log('Loading trajectory:', file, 'Mode:', vizMode);
  state.currentTrajectoryFile = file;

  state.trajectoryDataSource?.entities.removeAll();
  state.trajectories.clear();

  ws.send('load_trajectory', { file_path: file, mode: vizMode });
}

export function startPlayback(
  state: AppState,
  ws: { send: (cmd: string, params: Record<string, unknown>) => void },
): void {
  if (!state.currentTrajectoryFile) {
    alert('Please load a trajectory first');
    return;
  }

  const speed = parseFloat(state.elements.playbackSpeed.value);
  console.log('Starting playback at', speed, 'x speed');

  state.isPlaying = true;
  state.elements.playBtn.disabled = true;
  state.elements.stopBtn.disabled = false;

  state.aircraftDataSource?.entities.removeAll();
  state.aircraft.clear();

  ws.send('start_playback', { file_path: state.currentTrajectoryFile, speed });
}

export function stopPlayback(
  state: AppState,
  ws: { send: (cmd: string, params: Record<string, unknown>) => void },
): void {
  console.log('Stopping playback');
  state.isPlaying = false;
  state.elements.playBtn.disabled = false;
  state.elements.stopBtn.disabled = true;

  ws.send('stop_playback', {});
}

// ── File drop / upload ──

export function setupFileDropZone(
  state: AppState,
  ws: { send: (cmd: string, params: Record<string, unknown>) => void },
): void {
  const dropZone = document.getElementById('trajectoryDropZone');
  const dropOverlay = document.getElementById('dropOverlay');
  if (!dropZone || !dropOverlay) return;

  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    document.body.addEventListener(eventName, e => { e.preventDefault(); e.stopPropagation(); }, false);
  });

  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, e => { e.preventDefault(); dropZone.classList.add('drag-over'); }, false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, e => { e.preventDefault(); dropZone.classList.remove('drag-over'); }, false);
  });

  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    const files = (e as DragEvent).dataTransfer?.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    const fileName = file.name.toLowerCase();
    if (!fileName.endsWith('.parquet') && !fileName.endsWith('.csv')) {
      alert('Please drop a Parquet (.parquet) or CSV (.csv) file');
      return;
    }

    loadDroppedFile(state, ws, file);
  }, false);
}

async function loadDroppedFile(
  state: AppState,
  ws: { send: (cmd: string, params: Record<string, unknown>) => void },
  file: File,
): Promise<void> {
  try {
    console.log(`Loading dropped file: ${file.name}`);
    state.elements.loadTrajectory.disabled = true;
    state.elements.loadTrajectory.textContent = 'Loading...';

    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch('/api/upload_trajectory', { method: 'POST', body: formData });
    if (!response.ok) throw new Error(`Upload failed: ${response.statusText}`);

    const result = await response.json();
    console.log('Upload result:', result);

    const option = document.createElement('option');
    option.value = result.filename;
    option.textContent = result.filename;
    option.selected = true;
    state.elements.trajectoryFiles.appendChild(option);

    state.currentTrajectoryFile = result.filename;
    const mode = (document.querySelector('input[name="vizMode"]:checked') as HTMLInputElement)?.value ?? 'static';
    ws.send('load_trajectory', { file_path: result.filename, mode });
  } catch (error: unknown) {
    console.error('Error loading dropped file:', error);
    alert(`Failed to load file: ${(error as Error).message}`);
  } finally {
    state.elements.loadTrajectory.disabled = false;
    state.elements.loadTrajectory.textContent = 'Load';
  }
}
