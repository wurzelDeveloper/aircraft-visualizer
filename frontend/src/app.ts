import '../css/style.css';

import * as Cesium from 'cesium';
import { createInitialState } from './state';
import { WsManager } from './websocket/ws-manager';
import { handleServerConfig } from './viewer/cesium-viewer';
import { setupEntitySelection } from './ui/entity-info';
import { setupPanelToggles, makePanelsDraggable, restorePanelStates } from './ui/panels';
import { setupEventListeners, applyConfiguration } from './ui/controls';
import {
  handleAirports,
  handleAirspaces,
  handleNavaids,
  handleReportingPoints,
  handlePositionUpdate,
  toggleAirspace,
  toggleAircraft,
  updateAirspaceList,
  updateAircraftList,
} from './data/airspace-handler';
import {
  handleTrajectoryList,
  handleTrajectoryMetadata,
  handleTrajectoryData,
} from './data/trajectory-handler';
import { loadConfiguredKmlLayers } from './data/kml-handler';
import {
  handleProceduresResponse,
  handleRunwaysResponse,
  buildProcedureTree,
  toggleProcedure,
  toggleAllForAirport,
  clearAllProcedures,
  requestProcedures,
} from './data/procedure-handler';

import type { AppState, ServerConfig, SessionConfig, AirspaceData, PointFeatureCollection, TrajectoryData, PositionUpdate, ProceduresResponse, RunwayData } from './types';

function updateProcedurePanel(state: AppState): void {
  const treeEl = document.getElementById('procedureTree');
  const countEl = document.getElementById('procedureCount');
  const visCountEl = document.getElementById('procedureVisibleCount');
  if (!treeEl) return;

  // Find the currently selected airport
  const select = document.getElementById('procedureAirportSelect') as HTMLSelectElement;
  const airportIcao = select?.value || '';

  if (!airportIcao || !state.procedures.has(airportIcao)) {
    treeEl.innerHTML = '<div class="empty-state">Select an airport and click Load</div>';
    if (countEl) countEl.textContent = '0';
    if (visCountEl) visCountEl.textContent = '0';
    return;
  }

  treeEl.innerHTML = buildProcedureTree(airportIcao, state);

  const procs = state.procedures.get(airportIcao) || [];
  if (countEl) countEl.textContent = String(procs.length);

  const visibleCount = procs.filter(p => state.procedureVisibility.get(p.uuid)).length;
  if (visCountEl) visCountEl.textContent = String(visibleCount);

  // Attach checkbox event listeners
  treeEl.querySelectorAll<HTMLInputElement>('input[data-proc-uuid]').forEach(cb => {
    cb.addEventListener('change', () => {
      toggleProcedure(cb.dataset.procUuid!, cb.checked, state);
      // Update visible count
      const vis = procs.filter(p => state.procedureVisibility.get(p.uuid)).length;
      if (visCountEl) visCountEl.textContent = String(vis);
    });
  });

  // Collapsible runway headers
  treeEl.querySelectorAll<HTMLDivElement>('.proc-runway-header').forEach(header => {
    header.addEventListener('click', () => {
      const content = header.nextElementSibling as HTMLElement;
      const collapsed = header.dataset.collapsed === 'true';
      header.dataset.collapsed = collapsed ? 'false' : 'true';
      if (content) content.style.display = collapsed ? '' : 'none';
      const icon = header.querySelector('.collapse-icon');
      if (icon) icon.textContent = collapsed ? '\u25BC' : '\u25B6';
    });
  });
}

function initializeApp(): void {
  const state: AppState = createInitialState();

  // Build WebSocket URL
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws`;
  const ws = new WsManager(wsUrl);

  // Connection handlers
  ws.onConnect = () => {
    state.elements.connectionStatus.className = 'status-dot connected';
    state.elements.connectionText.textContent = 'Connected';
  };
  ws.onDisconnect = () => {
    state.elements.connectionStatus.className = 'status-dot disconnected';
    state.elements.connectionText.textContent = 'Disconnected';
  };

  // ── Register WebSocket message handlers ──

  ws.on('config', (data) => {
    const cfg = data as ServerConfig;
    handleServerConfig(
      state,
      cfg,
      (layers) => loadConfiguredKmlLayers(state, layers!),
    );

    // Store data source info
    state.dataSource = cfg.data_source || 'openaip';
    state.airportsWithProcedures = cfg.airports_with_procedures || [];

    // Create procedure data source
    if (state.viewer && !state.procedureDataSource) {
      state.procedureDataSource = new Cesium.CustomDataSource('procedures');
      state.viewer.dataSources.add(state.procedureDataSource);
    }

    // Populate airport selector if we have procedure airports
    if (state.airportsWithProcedures.length > 0) {
      const select = document.getElementById('procedureAirportSelect') as HTMLSelectElement;
      if (select) {
        // Clear existing options except the first placeholder
        while (select.options.length > 1) select.remove(1);
        for (const icao of state.airportsWithProcedures) {
          const opt = document.createElement('option');
          opt.value = icao;
          opt.textContent = icao;
          select.appendChild(opt);
        }
      }
      // Show procedure panel (make it available)
      const procPanel = document.getElementById('procedurePanel');
      if (procPanel) procPanel.style.display = '';
    }

    // After viewer is initialized, set up entity selection
    if (state.viewer) {
      setupEntitySelection(state);
    }
  });

  ws.on('airspace_airports', (data) => handleAirports(state, data as PointFeatureCollection));
  ws.on('airspace_airspaces', (data) => handleAirspaces(state, data as AirspaceData));
  ws.on('airspace_navaids', (data) => handleNavaids(state, data as PointFeatureCollection));
  ws.on('airspace_reporting-points', (data) => handleReportingPoints(state, data as PointFeatureCollection));
  ws.on('trajectory_list', (data) => handleTrajectoryList(state, data as { files: string[] }));
  ws.on('trajectory_metadata', (data) => handleTrajectoryMetadata(state, data as { aircraft_count: number; total_points: number }));
  ws.on('trajectory_data', (data) => handleTrajectoryData(state, data as TrajectoryData));
  ws.on('position_update', (data) => handlePositionUpdate(state, data as PositionUpdate));
  ws.on('procedures', (data) => {
    handleProceduresResponse(data as ProceduresResponse, state);
    updateProcedurePanel(state);
  });
  ws.on('runways', (data) => {
    handleRunwaysResponse(data as { airport_icao: string; runways: RunwayData[] }, state);
  });
  ws.on('error', (data) => {
    const msg = (data as { message: string }).message;
    console.error('Server error:', msg);
    alert(`Error: ${msg}`);
  });

  // Remote control handlers
  ws.on('set_camera', (data) => {
    const d = data as { position: { x: number; y: number; z: number }; orientation: Record<string, number> };
    if (state.viewer && d.position && d.orientation) {
      state.viewer.camera.flyTo({
        destination: new Cesium.Cartesian3(d.position.x, d.position.y, d.position.z),
        orientation: d.orientation,
        duration: 1.0,
      });
    }
  });

  ws.on('set_airspaces', (data) => {
    const d = data as { visible_ids: string[] };
    if (d.visible_ids) {
      state.airspaceVisibility.forEach((v, id) => {
        const shouldBeVisible = d.visible_ids.includes(id);
        if (v !== shouldBeVisible) toggleAirspace(state, id, shouldBeVisible);
      });
      updateAirspaceList(state);
    }
  });

  ws.on('set_aircraft', (data) => {
    const d = data as { visible_callsigns: string[] };
    if (d.visible_callsigns) {
      state.aircraftVisibility.forEach((v, callsign) => {
        const shouldBeVisible = d.visible_callsigns.includes(callsign);
        if (v !== shouldBeVisible) toggleAircraft(state, callsign, shouldBeVisible);
      });
      updateAircraftList(state);
    }
  });

  ws.on('set_config', (data) => applyConfiguration(state, ws, data as SessionConfig));

  // ── Wire up UI (single call — fixes double-init bug) ──
  setupEventListeners(state, ws);

  // ── Procedure panel controls ──
  const loadProcBtn = document.getElementById('loadProceduresBtn');
  const procSelect = document.getElementById('procedureAirportSelect') as HTMLSelectElement;
  const showAllSidsBtn = document.getElementById('showAllSids');
  const showAllStarsBtn = document.getElementById('showAllStars');
  const hideAllProcsBtn = document.getElementById('hideAllProcedures');

  if (loadProcBtn && procSelect) {
    loadProcBtn.addEventListener('click', () => {
      const icao = procSelect.value;
      if (icao) {
        requestProcedures(icao, ws, state);
      }
    });
  }

  if (showAllSidsBtn) {
    showAllSidsBtn.addEventListener('click', () => {
      const icao = procSelect?.value;
      if (icao) {
        toggleAllForAirport(icao, 'SID', true, state);
        updateProcedurePanel(state);
      }
    });
  }

  if (showAllStarsBtn) {
    showAllStarsBtn.addEventListener('click', () => {
      const icao = procSelect?.value;
      if (icao) {
        toggleAllForAirport(icao, 'STAR', true, state);
        updateProcedurePanel(state);
      }
    });
  }

  if (hideAllProcsBtn) {
    hideAllProcsBtn.addEventListener('click', () => {
      clearAllProcedures(state);
      updateProcedurePanel(state);
    });
  }

  // ── Panel management ──
  setupPanelToggles(state);
  makePanelsDraggable(state);
  setTimeout(() => restorePanelStates(state), 500);

  // ── Connect ──
  ws.connect();
  setTimeout(() => ws.send('list_trajectories'), 1000);

  // Expose for debugging
  (window as any).airspaceViz = state;
}

document.addEventListener('DOMContentLoaded', initializeApp);
