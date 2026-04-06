import type { AppState, PanelStates, UIElements } from './types';

const PANEL_STORAGE_KEY = 'airspace-visualizer-panel-states';

function loadPanelStates(): PanelStates {
  const saved = localStorage.getItem(PANEL_STORAGE_KEY);
  if (saved) {
    try {
      return JSON.parse(saved);
    } catch {
      // ignore corrupt data
    }
  }
  return {
    control: { visible: true, x: 20, y: 20, width: 320, height: null },
    airspace: { visible: true, x: 20, y: null, width: 320, height: null },
    aircraft: { visible: true, x: null, y: 20, width: 320, height: null },
    kml: { visible: false, x: null, y: null, width: 360, height: null },
    procedure: { visible: false, x: null, y: null, width: 360, height: null },
  };
}

function queryUIElements(): UIElements {
  const el = (id: string) => document.getElementById(id)!;
  const inp = (id: string) => el(id) as HTMLInputElement;
  const btn = (id: string) => el(id) as HTMLButtonElement;
  const sel = (id: string) => el(id) as HTMLSelectElement;

  return {
    connectionStatus: el('connectionStatus'),
    connectionText: el('connectionText'),
    showAirports: inp('showAirports'),
    showAirspaces: inp('showAirspaces'),
    showNavaids: inp('showNavaids'),
    showReportingPoints: inp('showReportingPoints'),
    showLabels: inp('showLabels'),
    showTrails: inp('showTrails'),
    darkMode: inp('darkMode'),
    trajectoryFiles: sel('trajectoryFiles'),
    loadTrajectory: btn('loadTrajectory'),
    vizModeRadios: document.querySelectorAll<HTMLInputElement>('input[name="vizMode"]'),
    playBtn: btn('playBtn'),
    stopBtn: btn('stopBtn'),
    playbackSpeed: inp('playbackSpeed'),
    speedValue: el('speedValue'),
    heightScale: inp('heightScale'),
    heightScaleValue: el('heightScaleValue'),
    airportCount: el('airportCount'),
    airspaceCount: el('airspaceCount'),
    navaidCount: el('navaidCount'),
    reportingPointCount: el('reportingPointCount'),
    aircraftCount: el('aircraftCount'),
    pointCount: el('pointCount'),
    activeAircraft: el('activeAircraft'),
    fps: el('fps'),
    infoPanel: el('infoPanel'),
    infoContent: el('infoContent'),
    airspaceList: el('airspaceList'),
    airspaceSearch: inp('airspaceSearch'),
    airspaceVisibleCount: el('airspaceVisibleCount'),
    aircraftList: el('aircraftList'),
    aircraftSearch: inp('aircraftSearch'),
    aircraftVisibleCount: el('aircraftVisibleCount'),
    selectAllAircraft: inp('selectAllAircraft'),
    trackWidth: inp('trackWidth'),
    trackWidthValue: el('trackWidthValue'),
    saveConfigBtn: btn('saveConfigBtn'),
    loadConfigBtn: btn('loadConfigBtn'),
    configFileInput: inp('configFileInput'),
    kmlUrlInput: inp('kmlUrlInput'),
    loadKmlUrlBtn: btn('loadKmlUrlBtn'),
    kmlFileInput: inp('kmlFileInput'),
    kmlLayerList: el('kmlLayerList'),
    kmlLayerCount: el('kmlLayerCount'),
  };
}

export function createInitialState(): AppState {
  return {
    viewer: null,
    config: null,

    airportDataSource: null,
    airspaceDataSource: null,
    navaidDataSource: null,
    reportingPointDataSource: null,
    trajectoryDataSource: null,
    aircraftDataSource: null,

    lightModeProvider: null,
    darkModeProvider: null,

    aircraft: new Map(),
    trajectories: new Map(),
    airspaceEntities: new Map(),
    airspaceVisibility: new Map(),
    aircraftVisibility: new Map(),
    trajectoryAircraft: new Set(),

    kmlLayers: new Map(),
    kmlLayerCounter: 0,

    procedureDataSource: null,
    procedures: new Map(),
    procedureVisibility: new Map(),
    loadedProcedureAirports: new Set(),
    runways: new Map(),
    dataSource: 'openaip',
    airportsWithProcedures: [],

    selectedEntity: null,
    originalEntityMaterial: null,

    heightScale: 1,
    trackWidth: 4.5,
    isPlaying: false,
    currentTrajectoryFile: null,

    panelStates: loadPanelStates(),
    panelToggles: new Map(),

    elements: queryUIElements(),
  };
}

export function savePanelStates(states: PanelStates): void {
  localStorage.setItem(PANEL_STORAGE_KEY, JSON.stringify(states));
}
