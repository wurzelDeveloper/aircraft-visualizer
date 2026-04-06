import * as Cesium from 'cesium';
import type { AppState, KmlLayerConfig } from '../types';

export async function loadConfiguredKmlLayers(state: AppState, layers: KmlLayerConfig[]): Promise<void> {
  console.log('Loading configured KML layers:', layers);

  for (const layer of layers) {
    try {
      if (layer.url) {
        await loadKmlFromUrl(state, layer.url, layer.name ?? null, false);
      } else if (layer.file) {
        await loadKmlFromUrl(state, `/api/kml/${layer.file}`, layer.name ?? null, false);
      }
    } catch (error) {
      console.error('Failed to load KML layer:', layer, error);
    }
  }

  updateKmlLayerList(state);
}

export async function loadKmlFromUrl(
  state: AppState,
  url: string,
  customName: string | null = null,
  zoomToLayer = true,
): Promise<void> {
  if (!state.viewer) return;

  try {
    const layerId = `kml-${++state.kmlLayerCounter}`;

    const dataSource = await Cesium.KmlDataSource.load(url, {
      camera: state.viewer.camera,
      canvas: state.viewer.canvas,
      clampToGround: true,
    });

    await state.viewer.dataSources.add(dataSource);

    const name = customName || dataSource.name || extractNameFromUrl(url);

    state.kmlLayers.set(layerId, {
      dataSource: dataSource,
      name: name,
      source: url,
      visible: true,
    });

    updateKmlLayerList(state);

    if (zoomToLayer) {
      state.viewer.flyTo(dataSource);
    }

    console.log(`Loaded KML layer: ${name}`);
  } catch (error: unknown) {
    console.error('Error loading KML from URL:', error);
    alert(`Failed to load KML: ${(error as Error).message}`);
  }
}

export async function loadKmlFromFile(state: AppState, file: File): Promise<void> {
  if (!state.viewer) return;

  try {
    const layerId = `kml-${++state.kmlLayerCounter}`;
    const blob = await file.arrayBuffer();
    const blobUrl = URL.createObjectURL(new Blob([blob]));

    const dataSource = await Cesium.KmlDataSource.load(blobUrl, {
      camera: state.viewer.camera,
      canvas: state.viewer.canvas,
      clampToGround: true,
    });

    await state.viewer.dataSources.add(dataSource);

    const name = dataSource.name || file.name.replace(/\.(kml|kmz)$/i, '');

    state.kmlLayers.set(layerId, {
      dataSource: dataSource,
      name: name,
      source: file.name,
      visible: true,
    });

    updateKmlLayerList(state);
    state.viewer.flyTo(dataSource);
    URL.revokeObjectURL(blobUrl);

    console.log(`Loaded KML layer from file: ${name}`);
  } catch (error: unknown) {
    console.error('Error loading KML from file:', error);
    alert(`Failed to load KML file: ${(error as Error).message}`);
  }
}

function extractNameFromUrl(url: string): string {
  try {
    const urlObj = new URL(url, window.location.origin);
    const pathname = urlObj.pathname;
    const filename = pathname.substring(pathname.lastIndexOf('/') + 1);
    return filename.replace(/\.(kml|kmz)$/i, '') || 'KML Layer';
  } catch {
    return 'KML Layer';
  }
}

export function toggleKmlLayer(state: AppState, layerId: string, visible: boolean): void {
  const layer = state.kmlLayers.get(layerId);
  if (!layer) return;

  (layer.dataSource as Cesium.KmlDataSource).show = visible;
  layer.visible = visible;
  updateKmlLayerList(state);
}

export function removeKmlLayer(state: AppState, layerId: string): void {
  const layer = state.kmlLayers.get(layerId);
  if (!layer || !state.viewer) return;

  state.viewer.dataSources.remove(layer.dataSource as Cesium.KmlDataSource);
  state.kmlLayers.delete(layerId);
  updateKmlLayerList(state);

  console.log(`Removed KML layer: ${layer.name}`);
}

export function zoomToKmlLayer(state: AppState, layerId: string): void {
  const layer = state.kmlLayers.get(layerId);
  if (!layer || !state.viewer) return;

  state.viewer.flyTo(layer.dataSource as Cesium.DataSource);
}

export function updateKmlLayerList(state: AppState): void {
  const list = state.elements.kmlLayerList;
  if (!list) return;

  state.elements.kmlLayerCount.textContent = String(state.kmlLayers.size);
  list.innerHTML = '';

  if (state.kmlLayers.size === 0) {
    list.innerHTML = '<div class="empty-state">No KML layers loaded</div>';
    return;
  }

  state.kmlLayers.forEach((layer, layerId) => {
    const item = document.createElement('div');
    item.className = 'kml-layer-item';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = layer.visible;
    checkbox.addEventListener('change', () => toggleKmlLayer(state, layerId, checkbox.checked));

    const info = document.createElement('div');
    info.className = 'layer-info';

    const nameEl = document.createElement('div');
    nameEl.className = 'layer-name';
    nameEl.textContent = layer.name;
    nameEl.title = layer.name;

    const source = document.createElement('div');
    source.className = 'layer-source';
    source.textContent = layer.source;
    source.title = layer.source;

    info.appendChild(nameEl);
    info.appendChild(source);

    const actions = document.createElement('div');
    actions.className = 'layer-actions';

    const zoomBtn = document.createElement('button');
    zoomBtn.className = 'btn-icon';
    zoomBtn.textContent = '\uD83D\uDD0D'; // 🔍
    zoomBtn.title = 'Zoom to layer';
    zoomBtn.addEventListener('click', () => zoomToKmlLayer(state, layerId));

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-icon btn-remove';
    removeBtn.textContent = '\uD83D\uDDD1'; // 🗑
    removeBtn.title = 'Remove layer';
    removeBtn.addEventListener('click', () => {
      if (confirm(`Remove layer "${layer.name}"?`)) {
        removeKmlLayer(state, layerId);
      }
    });

    actions.appendChild(zoomBtn);
    actions.appendChild(removeBtn);

    item.appendChild(checkbox);
    item.appendChild(info);
    item.appendChild(actions);

    list.appendChild(item);
  });
}
