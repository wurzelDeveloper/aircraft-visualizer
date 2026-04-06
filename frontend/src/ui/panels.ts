import type { AppState, PanelState } from '../types';
import { savePanelStates } from '../state';

// ── Panel toggle buttons in Cesium toolbar ──

export function setupPanelToggles(state: AppState): void {
  // Wait for viewer to be initialized before creating toolbar buttons
  const checkViewer = setInterval(() => {
    if (state.viewer) {
      clearInterval(checkViewer);
      createPanelToggleButtons(state);
    }
  }, 100);

  // Close button handlers
  document.querySelectorAll<HTMLElement>('.panel-close-btn').forEach(btn => {
    const panel = btn.closest<HTMLElement>('.panel');
    const panelId = panel?.dataset.panelId;
    if (!panelId) return;

    btn.addEventListener('click', e => {
      e.stopPropagation();
      togglePanel(state, panelId, false);
    });
  });
}

function createPanelToggleButtons(state: AppState): void {
  const toolbar = document.querySelector('.cesium-viewer-toolbar');
  if (!toolbar) {
    console.warn('Cesium toolbar not found');
    return;
  }

  const panels = [
    { id: 'control', label: 'Visualizer', icon: '\u2699' },
    { id: 'airspace', label: 'Airspaces', icon: '\uD83D\uDDFA' },
    { id: 'aircraft', label: 'Aircraft', icon: '\u2708' },
    { id: 'kml', label: 'KML', icon: '\uD83D\uDCCD' },
  ];

  for (const panelConfig of panels) {
    const button = document.createElement('button');
    button.className = 'cesium-button cesium-toolbar-button panel-toggle-button';
    button.title = `Toggle ${panelConfig.label} Panel`;
    button.innerHTML = `<span>${panelConfig.icon}</span>`;

    const isVisible = state.panelStates[panelConfig.id]?.visible !== false;
    if (isVisible) button.classList.add('active');

    button.addEventListener('click', () => {
      const newState = !button.classList.contains('active');
      togglePanel(state, panelConfig.id, newState);
    });

    state.panelToggles.set(panelConfig.id, button);
    toolbar.appendChild(button);
  }
}

export function togglePanel(state: AppState, panelId: string, visible: boolean): void {
  const panel = document.querySelector<HTMLElement>(`[data-panel-id="${panelId}"]`);
  const button = state.panelToggles.get(panelId);
  if (!panel) return;

  if (!state.panelStates[panelId]) {
    state.panelStates[panelId] = { visible: true, x: null, y: null, width: null, height: null };
  }

  if (visible) {
    panel.classList.remove('panel-hidden');
    if (button) button.classList.add('active');
    state.panelStates[panelId].visible = true;
  } else {
    savePanelPosition(state, panelId, panel);
    panel.classList.add('panel-hidden');
    if (button) button.classList.remove('active');
    state.panelStates[panelId].visible = false;
  }

  savePanelStates(state.panelStates);
}

function savePanelPosition(state: AppState, panelId: string, panel: HTMLElement): void {
  if (!state.panelStates[panelId]) {
    state.panelStates[panelId] = { visible: true, x: null, y: null, width: null, height: null };
  }

  const ps = state.panelStates[panelId];
  const computed = window.getComputedStyle(panel);
  ps.x = panel.style.left ? parseInt(panel.style.left) : parseInt(computed.left);
  ps.y = panel.style.top ? parseInt(panel.style.top) : parseInt(computed.top);
  ps.width = panel.offsetWidth;
  ps.height = panel.offsetHeight;
}

export function restorePanelStates(state: AppState): void {
  for (const [panelId, ps] of Object.entries(state.panelStates)) {
    const panel = document.querySelector<HTMLElement>(`[data-panel-id="${panelId}"]`);
    if (!panel) continue;

    if (ps.visible === false) {
      panel.classList.add('panel-hidden');
      const button = state.panelToggles.get(panelId);
      if (button) button.classList.remove('active');
    }

    if (ps.x !== null && ps.x !== undefined) { panel.style.left = ps.x + 'px'; panel.style.right = 'auto'; }
    if (ps.y !== null && ps.y !== undefined) { panel.style.top = ps.y + 'px'; panel.style.bottom = 'auto'; }
    if (ps.width) panel.style.width = ps.width + 'px';
    if (ps.height) panel.style.height = ps.height + 'px';
  }
}

// ── Draggable / resizable panels ──

export function makePanelsDraggable(state: AppState): void {
  const panels = document.querySelectorAll<HTMLElement>('.panel');

  panels.forEach(panel => {
    addResizeHandles(state, panel);

    const header = panel.querySelector<HTMLElement>('.panel-header');
    if (!header) return;

    let isDragging = false;
    let initialX: number;
    let initialY: number;

    header.addEventListener('mousedown', e => {
      if ((e.target as HTMLElement).classList.contains('panel-close-btn')) return;
      if (e.target === header || (e.target as HTMLElement).tagName === 'H2') {
        isDragging = true;
        initialX = e.clientX - panel.offsetLeft;
        initialY = e.clientY - panel.offsetTop;
        panel.style.zIndex = '1001';
      }
    });

    document.addEventListener('mousemove', e => {
      if (!isDragging) return;
      e.preventDefault();

      let currentX = e.clientX - initialX;
      let currentY = e.clientY - initialY;

      currentX = Math.max(0, Math.min(currentX, window.innerWidth - panel.offsetWidth));
      currentY = Math.max(0, Math.min(currentY, window.innerHeight - panel.offsetHeight));

      panel.style.left = currentX + 'px';
      panel.style.top = currentY + 'px';
      panel.style.right = 'auto';
      panel.style.bottom = 'auto';
    });

    document.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        panel.style.zIndex = '1000';

        const panelId = panel.dataset.panelId;
        if (panelId) {
          savePanelPosition(state, panelId, panel);
          savePanelStates(state.panelStates);
        }
      }
    });
  });
}

function addResizeHandles(state: AppState, panel: HTMLElement): void {
  const handles = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'] as const;

  for (const handle of handles) {
    const div = document.createElement('div');
    div.className = `resize-handle resize-handle-${handle}`;
    panel.appendChild(div);

    let isResizing = false;
    let startX: number, startY: number, startWidth: number, startHeight: number, startLeft: number, startTop: number;

    div.addEventListener('mousedown', e => {
      isResizing = true;
      startX = e.clientX; startY = e.clientY;
      startWidth = panel.offsetWidth; startHeight = panel.offsetHeight;
      startLeft = panel.offsetLeft; startTop = panel.offsetTop;
      e.preventDefault(); e.stopPropagation();
    });

    document.addEventListener('mousemove', e => {
      if (!isResizing) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      let newWidth = startWidth, newHeight = startHeight;
      let newLeft = startLeft, newTop = startTop;

      if (handle.includes('e')) newWidth = startWidth + dx;
      else if (handle.includes('w')) { newWidth = startWidth - dx; newLeft = startLeft + dx; }

      if (handle.includes('s')) newHeight = startHeight + dy;
      else if (handle.includes('n')) { newHeight = startHeight - dy; newTop = startTop + dy; }

      const minW = 280, minH = 200;
      const maxW = window.innerWidth * 0.9, maxH = window.innerHeight * 0.9;
      newWidth = Math.max(minW, Math.min(newWidth, maxW));
      newHeight = Math.max(minH, Math.min(newHeight, maxH));

      if (handle.includes('w') && newWidth >= minW) { panel.style.left = newLeft + 'px'; panel.style.width = newWidth + 'px'; }
      else if (handle.includes('e')) panel.style.width = newWidth + 'px';

      if (handle.includes('n') && newHeight >= minH) { panel.style.top = newTop + 'px'; panel.style.height = newHeight + 'px'; }
      else if (handle.includes('s')) panel.style.height = newHeight + 'px';
    });

    document.addEventListener('mouseup', () => {
      if (isResizing) {
        isResizing = false;
        const panelId = panel.dataset.panelId;
        if (panelId) {
          savePanelPosition(state, panelId, panel);
          savePanelStates(state.panelStates);
        }
      }
    });
  }
}
