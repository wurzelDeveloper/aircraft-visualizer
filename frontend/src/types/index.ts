import {
  Viewer,
  CustomDataSource,
  Entity,
  ImageryProvider,
} from 'cesium';

// ── WebSocket messages ──

export interface WsMessage<T = unknown> {
  type: string;
  data: T;
  timestamp?: number;
}

export interface WsCommand {
  command: string;
  params: Record<string, unknown>;
}

// ── Aircraft / Trajectory ──

export interface AircraftPosition {
  timestamp: number;
  icao24: string;
  latitude: number;
  longitude: number;
  altitude: number | null;
  geoaltitude: number | null;
  groundspeed: number | null;
  track: number | null;
  vertical_rate: number | null;
  callsign: string | null;
  onground: boolean | null;
  alert: boolean | null;
  spi: boolean | null;
  squawk: string | null;
}

export interface TrajectoryData {
  icao24: string;
  callsign: string | null;
  positions: AircraftPosition[];
  color?: string;
  width?: number;
  glow_power?: number;
  opacity?: number;
  show_points?: boolean;
  point_size?: number;
  show_ground_track?: boolean;
  ground_track_opacity?: number;
}

export interface PositionUpdate {
  icao24: string;
  latitude: number;
  longitude: number;
  altitude: number | null;
  geoaltitude: number | null;
  callsign: string | null;
  track: number | null;
  groundspeed: number | null;
}

// ── Airspace ──

export interface AltitudeLimit {
  value: number;
  unit: number;       // 0=feet, 1=feet, 6=flight level
  referenceDatum: number; // 0=MSL, 1=GND, 2=STD
}

export interface AirspaceProperties {
  _id: string;
  name: string;
  type: number;
  icaoClass: number;
  lowerLimit: AltitudeLimit;
  upperLimit: AltitudeLimit;
  [key: string]: unknown;
}

export interface AirspaceFeature {
  type: 'Feature';
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
  properties: AirspaceProperties;
}

export interface AirspaceData {
  type: 'FeatureCollection';
  features: AirspaceFeature[];
  metadata?: {
    default_visible_ids?: string[];
    [key: string]: unknown;
  };
}

// ── Airports / Navaids / Reporting Points ──

export interface PointFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number, number?];
  };
  properties: Record<string, unknown>;
}

export interface PointFeatureCollection {
  type: 'FeatureCollection';
  features: PointFeature[];
  metadata?: {
    default_visible_ids?: string[];
    [key: string]: unknown;
  };
}

// ── Config from server ──

export interface ServerConfig {
  cesium_token: string;
  default_camera?: {
    longitude: number;
    latitude: number;
    height: number;
  };
  dark_mode?: boolean;
  kml_layers?: KmlLayerConfig[];
  airspace_name_filter?: string[];
  data_source?: 'openaip' | 'aixm';
  airports_with_procedures?: string[];
}

export interface KmlLayerConfig {
  url?: string;
  file?: string;
  name?: string;
}

// ── Session configuration (save/load) ──

export interface SessionConfig {
  camera: {
    position: { x: number; y: number; z: number };
    orientation: { heading: number; pitch: number; roll: number };
  };
  airspaces: string[];
  aircraft: string[];
  trajectoryFile: string | null;
  settings: {
    trackWidth: number;
    heightScale: number;
    playbackSpeed: number;
    vizMode: string;
  };
  procedures?: {
    loadedAirports: string[];
    visibleProcedures: string[];
  };
}

// ── Procedures (SID/STAR/IAP) ──

export interface ProcedureAltitudeConstraint {
  value: number;
  unit: 'FT' | 'FL';
}

export interface ProcedureLeg {
  seq: number;
  leg_type: string;
  waypoint_name: string | null;
  lat: number | null;
  lon: number | null;
  upper_limit: ProcedureAltitudeConstraint | null;
  lower_limit: ProcedureAltitudeConstraint | null;
  altitude_interpretation: string | null;
  course: number | null;
  speed_limit: number | null;
  trajectory_coords: [number, number][] | null;
}

export interface ProcedureTransitionData {
  id: string;
  type: 'COMMON' | 'RWY' | 'ENROUTE';
  runway: string | null;
  legs: ProcedureLeg[];
}

export interface ProcedureData {
  uuid: string;
  name: string;
  designator: string;
  type: 'SID' | 'STAR' | 'IAP';
  airport_uuid: string;
  airport_icao: string;
  runway: string | null;
  rnav: boolean;
  transitions: ProcedureTransitionData[];
}

export interface ProceduresResponse {
  airport_icao: string;
  procedures: ProcedureData[];
}

export interface RunwayData {
  uuid: string;
  designator: string;
  airport_icao: string;
  length: number | null;
  width: number | null;
  surface: string | null;
}

// ── KML ──

export interface KmlLayerInfo {
  dataSource: unknown; // Cesium.KmlDataSource
  name: string;
  source: string;
  visible: boolean;
}

// ── Panel state ──

export interface PanelState {
  visible: boolean;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
}

export type PanelStates = Record<string, PanelState>;

// ── UI elements ──

export interface UIElements {
  connectionStatus: HTMLElement;
  connectionText: HTMLElement;
  showAirports: HTMLInputElement;
  showAirspaces: HTMLInputElement;
  showNavaids: HTMLInputElement;
  showReportingPoints: HTMLInputElement;
  showLabels: HTMLInputElement;
  showTrails: HTMLInputElement;
  darkMode: HTMLInputElement;
  trajectoryFiles: HTMLSelectElement;
  loadTrajectory: HTMLButtonElement;
  vizModeRadios: NodeListOf<HTMLInputElement>;
  playBtn: HTMLButtonElement;
  stopBtn: HTMLButtonElement;
  playbackSpeed: HTMLInputElement;
  speedValue: HTMLElement;
  heightScale: HTMLInputElement;
  heightScaleValue: HTMLElement;
  airportCount: HTMLElement;
  airspaceCount: HTMLElement;
  navaidCount: HTMLElement;
  reportingPointCount: HTMLElement;
  aircraftCount: HTMLElement;
  pointCount: HTMLElement;
  activeAircraft: HTMLElement;
  fps: HTMLElement;
  infoPanel: HTMLElement;
  infoContent: HTMLElement;
  airspaceList: HTMLElement;
  airspaceSearch: HTMLInputElement;
  airspaceVisibleCount: HTMLElement;
  aircraftList: HTMLElement;
  aircraftSearch: HTMLInputElement;
  aircraftVisibleCount: HTMLElement;
  selectAllAircraft: HTMLInputElement;
  trackWidth: HTMLInputElement;
  trackWidthValue: HTMLElement;
  saveConfigBtn: HTMLButtonElement;
  loadConfigBtn: HTMLButtonElement;
  configFileInput: HTMLInputElement;
  kmlUrlInput: HTMLInputElement;
  loadKmlUrlBtn: HTMLButtonElement;
  kmlFileInput: HTMLInputElement;
  kmlLayerList: HTMLElement;
  kmlLayerCount: HTMLElement;
}

// ── Application state (shared across modules) ──

export interface AppState {
  viewer: Viewer | null;
  config: ServerConfig | null;

  // Data sources
  airportDataSource: CustomDataSource | null;
  airspaceDataSource: CustomDataSource | null;
  navaidDataSource: CustomDataSource | null;
  reportingPointDataSource: CustomDataSource | null;
  trajectoryDataSource: CustomDataSource | null;
  aircraftDataSource: CustomDataSource | null;

  // Imagery providers
  lightModeProvider: ImageryProvider | null;
  darkModeProvider: ImageryProvider | null;

  // State maps
  aircraft: Map<string, Entity>;
  trajectories: Map<string, AircraftPosition[]>;
  airspaceEntities: Map<string, Entity>;
  airspaceVisibility: Map<string, boolean>;
  aircraftVisibility: Map<string, boolean>;
  trajectoryAircraft: Set<string>;

  // KML
  kmlLayers: Map<string, KmlLayerInfo>;
  kmlLayerCounter: number;

  // Procedures
  procedureDataSource: CustomDataSource | null;
  procedures: Map<string, ProcedureData[]>;
  procedureVisibility: Map<string, boolean>;
  loadedProcedureAirports: Set<string>;
  runways: Map<string, RunwayData[]>;
  dataSource: 'openaip' | 'aixm';
  airportsWithProcedures: string[];

  // Selection
  selectedEntity: Entity | null;
  originalEntityMaterial: unknown | null;

  // Settings
  heightScale: number;
  trackWidth: number;
  isPlaying: boolean;
  currentTrajectoryFile: string | null;

  // Panel state
  panelStates: PanelStates;
  panelToggles: Map<string, HTMLButtonElement>;

  // UI elements
  elements: UIElements;
}
