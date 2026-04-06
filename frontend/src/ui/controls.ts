import type { AppState, SessionConfig } from '../types';
import type { WsManager } from '../websocket/ws-manager';
import { toggleDarkMode } from '../viewer/cesium-viewer';
import {
  updateHeightScale,
  updateTrackWidth,
  filterAirspaceList,
  filterAircraftList,
  toggleAllAircraft,
  toggleAirspace,
  toggleAircraft,
  updateAirspaceList,
  updateAircraftList,
} from '../data/airspace-handler';
import {
  loadTrajectory,
  startPlayback,
  stopPlayback,
  setupFileDropZone,
} from '../data/trajectory-handler';
import { loadKmlFromUrl, loadKmlFromFile } from '../data/kml-handler';

import * as Cesium from 'cesium';

/**
 * Wire up all UI event listeners.
 * Called ONCE — fixes the original bug where setupEventListeners was called twice.
 */
export function setupEventListeners(state: AppState, ws: WsManager): void {
  const el = state.elements;

  // Layer toggles
  el.showAirports.addEventListener('change', () => {
    if (state.airportDataSource) state.airportDataSource.show = el.showAirports.checked;
  });
  el.showAirspaces.addEventListener('change', () => {
    if (state.airspaceDataSource) state.airspaceDataSource.show = el.showAirspaces.checked;
  });
  el.showNavaids.addEventListener('change', () => {
    if (state.navaidDataSource) state.navaidDataSource.show = el.showNavaids.checked;
  });
  el.showReportingPoints.addEventListener('change', () => {
    if (state.reportingPointDataSource) state.reportingPointDataSource.show = el.showReportingPoints.checked;
  });

  // Dark mode toggle (single listener — fixes duplicate listener bug)
  el.darkMode.addEventListener('change', () => toggleDarkMode(state, el.darkMode.checked));

  // Trajectory controls
  el.loadTrajectory.addEventListener('click', () => loadTrajectory(state, ws));
  el.playBtn.addEventListener('click', () => startPlayback(state, ws));
  el.stopBtn.addEventListener('click', () => stopPlayback(state, ws));

  // Playback speed
  el.playbackSpeed.addEventListener('input', () => {
    el.speedValue.textContent = `${parseFloat(el.playbackSpeed.value).toFixed(1)}x`;
  });

  // Height scale
  el.heightScale.addEventListener('input', () => {
    const scale = parseInt(el.heightScale.value, 10);
    el.heightScaleValue.textContent = `${scale}x`;
    state.heightScale = scale;
    updateHeightScale(state);
  });

  // Airspace search
  if (el.airspaceSearch) {
    el.airspaceSearch.addEventListener('input', () => filterAirspaceList(state, el.airspaceSearch.value));
  }

  // Aircraft panel controls
  if (el.aircraftSearch) {
    el.aircraftSearch.addEventListener('input', () => filterAircraftList(state, el.aircraftSearch.value));
  }
  if (el.selectAllAircraft) {
    el.selectAllAircraft.addEventListener('change', () => toggleAllAircraft(state, el.selectAllAircraft.checked));
  }

  // Track width
  if (el.trackWidth) {
    el.trackWidth.addEventListener('input', () => {
      const width = parseFloat(el.trackWidth.value);
      el.trackWidthValue.textContent = `${width}px`;
      state.trackWidth = width;
      updateTrackWidth(state);
    });
  }

  // File drag-and-drop
  setupFileDropZone(state, ws);

  // Session save/load
  if (el.saveConfigBtn) el.saveConfigBtn.addEventListener('click', () => saveConfiguration(state));
  if (el.loadConfigBtn) el.loadConfigBtn.addEventListener('click', () => el.configFileInput.click());
  if (el.configFileInput) {
    el.configFileInput.addEventListener('change', (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files && files.length > 0) {
        loadConfigurationFromFile(state, ws, files[0]);
        (e.target as HTMLInputElement).value = '';
      }
    });
  }

  // KML controls
  if (el.loadKmlUrlBtn) {
    el.loadKmlUrlBtn.addEventListener('click', () => {
      const url = el.kmlUrlInput.value.trim();
      if (url) { loadKmlFromUrl(state, url); el.kmlUrlInput.value = ''; }
    });
  }
  if (el.kmlUrlInput) {
    el.kmlUrlInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        const url = el.kmlUrlInput.value.trim();
        if (url) { loadKmlFromUrl(state, url); el.kmlUrlInput.value = ''; }
      }
    });
  }
  if (el.kmlFileInput) {
    el.kmlFileInput.addEventListener('change', (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (files && files.length > 0) {
        loadKmlFromFile(state, files[0]);
        (e.target as HTMLInputElement).value = '';
      }
    });
  }
}

// ── Session config save / load ──

function getCurrentConfiguration(state: AppState): SessionConfig {
  const camera = state.viewer!.camera;
  const position = camera.position;

  return {
    camera: {
      position: { x: position.x, y: position.y, z: position.z },
      orientation: { heading: camera.heading, pitch: camera.pitch, roll: camera.roll },
    },
    airspaces: Array.from(state.airspaceVisibility.entries())
      .filter(([, visible]) => visible)
      .map(([id]) => id),
    aircraft: Array.from(state.aircraftVisibility.entries())
      .filter(([, visible]) => visible)
      .map(([callsign]) => callsign),
    trajectoryFile: state.currentTrajectoryFile,
    settings: {
      trackWidth: state.trackWidth,
      heightScale: state.heightScale,
      playbackSpeed: parseFloat(state.elements.playbackSpeed.value),
      vizMode: (document.querySelector('input[name="vizMode"]:checked') as HTMLInputElement)?.value ?? 'static',
    },
  };
}

function saveConfiguration(state: AppState): void {
  const config = getCurrentConfiguration(state);
  const json = JSON.stringify(config, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = 'airspace_config.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function loadConfigurationFromFile(state: AppState, ws: WsManager, file: File): void {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const config = JSON.parse(e.target!.result as string) as SessionConfig;
      applyConfiguration(state, ws, config);
    } catch (err) {
      console.error('Error parsing configuration:', err);
      alert('Invalid configuration file');
    }
  };
  reader.readAsText(file);
}

export function applyConfiguration(state: AppState, ws: WsManager, config: SessionConfig): void {
  console.log('Applying configuration:', config);

  if (config.settings) {
    if (config.settings.trackWidth !== undefined) {
      state.trackWidth = config.settings.trackWidth;
      state.elements.trackWidth.value = String(state.trackWidth);
      state.elements.trackWidthValue.textContent = `${state.trackWidth}px`;
      updateTrackWidth(state);
    }
    if (config.settings.heightScale !== undefined) {
      state.heightScale = config.settings.heightScale;
      state.elements.heightScale.value = String(state.heightScale);
      state.elements.heightScaleValue.textContent = `${state.heightScale}x`;
      updateHeightScale(state);
    }
    if (config.settings.playbackSpeed !== undefined) {
      state.elements.playbackSpeed.value = String(config.settings.playbackSpeed);
      state.elements.speedValue.textContent = `${config.settings.playbackSpeed}x`;
    }
    if (config.settings.vizMode) {
      const radio = document.querySelector<HTMLInputElement>(
        `input[name="vizMode"][value="${config.settings.vizMode}"]`,
      );
      if (radio) radio.checked = true;
    }
  }

  if (config.camera && state.viewer) {
    state.viewer.camera.flyTo({
      destination: new Cesium.Cartesian3(
        config.camera.position.x,
        config.camera.position.y,
        config.camera.position.z,
      ),
      orientation: config.camera.orientation,
      duration: 1.0,
    });
  }

  if (config.airspaces) {
    state.airspaceVisibility.forEach((v, id) => {
      const shouldBeVisible = config.airspaces.includes(id);
      if (v !== shouldBeVisible) toggleAirspace(state, id, shouldBeVisible);
    });
    updateAirspaceList(state);
  }

  if (config.aircraft) {
    state.aircraftVisibility.forEach((v, callsign) => {
      const shouldBeVisible = config.aircraft.includes(callsign);
      if (v !== shouldBeVisible) toggleAircraft(state, callsign, shouldBeVisible);
    });
    updateAircraftList(state);
  }

  if (config.trajectoryFile && config.trajectoryFile !== state.currentTrajectoryFile) {
    const options = Array.from(state.elements.trajectoryFiles.options).map(o => o.value);
    if (options.includes(config.trajectoryFile)) {
      state.elements.trajectoryFiles.value = config.trajectoryFile;
      state.currentTrajectoryFile = config.trajectoryFile;
      loadTrajectory(state, ws);
    }
  }
}
