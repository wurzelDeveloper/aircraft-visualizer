import * as Cesium from 'cesium';
import type { AppState, ServerConfig } from '../types';

/**
 * Initialize the Cesium Viewer with data sources and camera constraints.
 * Called once when the server config (with Cesium token) arrives.
 */
export function initializeViewer(state: AppState, cesiumToken: string): void {
  console.log('Initializing Cesium Viewer with token...');

  Cesium.Ion.defaultAccessToken = cesiumToken;

  state.viewer = new Cesium.Viewer('cesiumContainer', {
    baseLayer: new Cesium.ImageryLayer(
      new Cesium.OpenStreetMapImageryProvider({
        url: 'https://tile.openstreetmap.org/',
      })
    ),
    terrain: Cesium.Terrain.fromWorldTerrain(),
    baseLayerPicker: true,
    geocoder: false,
    homeButton: true,
    sceneModePicker: true,
    timeline: false,
    animation: false,
    navigationHelpButton: false,
    fullscreenButton: true,
    vrButton: false,
    msaaSamples: 4,
  });

  // Store light/dark mode providers
  state.lightModeProvider = new Cesium.OpenStreetMapImageryProvider({
    url: 'https://tile.openstreetmap.org/',
  });
  state.darkModeProvider = new Cesium.UrlTemplateImageryProvider({
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
    subdomains: ['a', 'b', 'c', 'd'],
    credit: '© OpenStreetMap contributors, © CARTO',
  });

  // Create data sources
  state.airportDataSource = new Cesium.CustomDataSource('airports');
  state.airspaceDataSource = new Cesium.CustomDataSource('airspaces');
  state.navaidDataSource = new Cesium.CustomDataSource('navaids');
  state.reportingPointDataSource = new Cesium.CustomDataSource('reporting-points');
  state.trajectoryDataSource = new Cesium.CustomDataSource('trajectories');
  state.aircraftDataSource = new Cesium.CustomDataSource('aircraft');

  const viewer = state.viewer;
  viewer.dataSources.add(state.airportDataSource);
  viewer.dataSources.add(state.airspaceDataSource);
  viewer.dataSources.add(state.navaidDataSource);
  viewer.dataSources.add(state.reportingPointDataSource);
  viewer.dataSources.add(state.trajectoryDataSource);
  viewer.dataSources.add(state.aircraftDataSource);

  // Camera constraints
  viewer.scene.screenSpaceCameraController.enableCollisionDetection = true;
  const ellipsoid = viewer.scene.globe.ellipsoid;
  viewer.camera.changed.addEventListener(() => {
    const cameraHeight = ellipsoid.cartesianToCartographic(viewer.camera.position).height;
    if (cameraHeight < 100) {
      const cartographic = ellipsoid.cartesianToCartographic(viewer.camera.position);
      cartographic.height = 100;
      viewer.camera.position = ellipsoid.cartographicToCartesian(cartographic);
    }
  });

  // FPS counter using requestAnimationFrame (fixes setInterval leak)
  startFpsCounter(state);

  console.log('Cesium Viewer initialized successfully');
}

/**
 * RAF-based FPS counter — replaces the leaky setInterval version.
 */
function startFpsCounter(state: AppState): void {
  let lastTime = performance.now();
  let frameCount = 0;

  const tick = () => {
    if (!state.viewer || state.viewer.isDestroyed()) return;

    frameCount++;
    const now = performance.now();
    const elapsed = now - lastTime;

    if (elapsed >= 1000) {
      const fps = Math.round((frameCount * 1000) / elapsed);
      state.elements.fps.textContent = String(fps);
      frameCount = 0;
      lastTime = now;
    }
    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

/**
 * Toggle dark mode imagery layer.
 */
export function toggleDarkMode(state: AppState, isDark: boolean): void {
  if (!state.viewer) return;

  const layers = state.viewer.imageryLayers;
  const baseLayer = layers.get(0);

  if (isDark && state.darkModeProvider) {
    layers.remove(baseLayer);
    layers.addImageryProvider(state.darkModeProvider, 0);
  } else if (state.lightModeProvider) {
    layers.remove(baseLayer);
    layers.addImageryProvider(state.lightModeProvider, 0);
  }
}

/**
 * Apply server config: init viewer, set camera, dark mode, KML layers.
 */
export function handleServerConfig(
  state: AppState,
  data: ServerConfig,
  loadKmlLayers: (layers: ServerConfig['kml_layers']) => void,
): void {
  state.config = data;
  console.log('Received config:', data);

  if (!state.viewer && data.cesium_token) {
    initializeViewer(state, data.cesium_token);

    if (data.default_camera) {
      const { longitude, latitude, height } = data.default_camera;
      state.viewer!.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(longitude, latitude, height),
      });
    }

    if (data.dark_mode) {
      state.elements.darkMode.checked = true;
      toggleDarkMode(state, true);
    }

    if (data.kml_layers && data.kml_layers.length > 0) {
      setTimeout(() => loadKmlLayers(data.kml_layers!), 1000);
    }
  }

  if (data.airspace_name_filter?.length && state.elements.airspaceSearch) {
    state.elements.airspaceSearch.value = data.airspace_name_filter.join(', ');
  }
}
