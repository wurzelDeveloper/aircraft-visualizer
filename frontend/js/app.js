/**
 * Airspace Visualizer
 * Manages Cesium viewer and airspace/trajectory visualization
 * 
 * HOVER INFO SYSTEM:
 * To add hover information for new entity types:
 * 1. Add 'entityType' property when creating entities (e.g., properties: { entityType: 'yourType', ... })
 * 2. Create a formatter method: formatYourTypeInfo(entity, properties)
 * 3. Add a case in getEntityInfoHTML() switch statement
 * 
 * CLICK HANDLER SYSTEM:
 * To add click handlers for new entity types:
 * 1. Ensure entity has 'entityType' property
 * 2. Create a handler method: handleYourTypeClick(entity)
 * 3. Add a case in handleEntityClick() switch statement
 * 4. Implement selection/highlighting logic as needed
 * 
 * Current supported types: airspace, trajectory, aircraft
 */

import { WebSocketManager } from './websocket.js';

class AirspaceVisualizer {
    constructor() {
        this.viewer = null;
        this.ws = null;
        this.config = null;
        
        // Data sources
        this.airportDataSource = null;
        this.airspaceDataSource = null;
        this.navaidDataSource = null;
        this.reportingPointDataSource = null;
        this.trajectoryDataSource = null;
        this.aircraftDataSource = null;
        
        // State
        this.aircraft = new Map(); // icao24 -> entity
        this.trajectories = new Map(); // icao24 -> positions
        this.isPlaying = false;
        this.currentTrajectoryFile = null;
        this.heightScale = 1; // Vertical exaggeration factor
        
        // Airspace management
        this.airspaceEntities = new Map(); // airspace ID -> entity
        this.airspaceVisibility = new Map(); // airspace ID -> boolean
        
        // Aircraft management
        this.aircraftVisibility = new Map(); // callsign -> boolean
        this.trajectoryAircraft = new Set(); // Set of callsigns from loaded trajectories
        
        // Panel state management
        this.panelStates = this.loadPanelStates();
        this.panelToggles = new Map(); // panel-id -> button element
        this.trackWidth = 4.5; // Default track width
        
        // KML layers management
        this.kmlLayers = new Map(); // layer-id -> { dataSource, name, source, visible }
        this.kmlLayerCounter = 0;
        
        // Selection management
        this.selectedEntity = null; // Currently selected entity
        this.originalEntityMaterial = null; // Store original material for restoration
        
        // UI elements
        this.initUIElements();
        this.setupEventListeners();
    }

    initUIElements() {
        this.elements = {
            connectionStatus: document.getElementById('connectionStatus'),
            connectionText: document.getElementById('connectionText'),
            showAirports: document.getElementById('showAirports'),
            showAirspaces: document.getElementById('showAirspaces'),
            showNavaids: document.getElementById('showNavaids'),
            showReportingPoints: document.getElementById('showReportingPoints'),
            showLabels: document.getElementById('showLabels'),
            showTrails: document.getElementById('showTrails'),
            darkMode: document.getElementById('darkMode'),
            trajectoryFiles: document.getElementById('trajectoryFiles'),
            loadTrajectory: document.getElementById('loadTrajectory'),
            vizModeRadios: document.querySelectorAll('input[name="vizMode"]'),
            playBtn: document.getElementById('playBtn'),
            stopBtn: document.getElementById('stopBtn'),
            playbackSpeed: document.getElementById('playbackSpeed'),
            speedValue: document.getElementById('speedValue'),
            heightScale: document.getElementById('heightScale'),
            heightScaleValue: document.getElementById('heightScaleValue'),
            airportCount: document.getElementById('airportCount'),
            airspaceCount: document.getElementById('airspaceCount'),
            navaidCount: document.getElementById('navaidCount'),
            reportingPointCount: document.getElementById('reportingPointCount'),
            aircraftCount: document.getElementById('aircraftCount'),
            pointCount: document.getElementById('pointCount'),
            activeAircraft: document.getElementById('activeAircraft'),
            fps: document.getElementById('fps'),
            infoPanel: document.getElementById('infoPanel'),
            infoContent: document.getElementById('infoContent'),
            airspaceList: document.getElementById('airspaceList'),
            airspaceSearch: document.getElementById('airspaceSearch'),
            airspaceVisibleCount: document.getElementById('airspaceVisibleCount'),
            aircraftList: document.getElementById('aircraftList'),
            aircraftSearch: document.getElementById('aircraftSearch'),
            aircraftVisibleCount: document.getElementById('aircraftVisibleCount'),
            selectAllAircraft: document.getElementById('selectAllAircraft'),
            trackWidth: document.getElementById('trackWidth'),
            trackWidthValue: document.getElementById('trackWidthValue'),
            saveConfigBtn: document.getElementById('saveConfigBtn'),
            loadConfigBtn: document.getElementById('loadConfigBtn'),
            configFileInput: document.getElementById('configFileInput'),
            kmlUrlInput: document.getElementById('kmlUrlInput'),
            loadKmlUrlBtn: document.getElementById('loadKmlUrlBtn'),
            kmlFileInput: document.getElementById('kmlFileInput'),
            kmlLayerList: document.getElementById('kmlLayerList'),
            kmlLayerCount: document.getElementById('kmlLayerCount')
        };
    }

    setupEventListeners() {
        // Layer toggles
        this.elements.showAirports.addEventListener('change', () => {
            if (this.airportDataSource) {
                this.airportDataSource.show = this.elements.showAirports.checked;
            }
        });

        this.elements.showAirspaces.addEventListener('change', () => {
            if (this.airspaceDataSource) {
                this.airspaceDataSource.show = this.elements.showAirspaces.checked;
            }
        });

        this.elements.showNavaids.addEventListener('change', () => {
            if (this.navaidDataSource) {
                this.navaidDataSource.show = this.elements.showNavaids.checked;
            }
        });

        this.elements.showReportingPoints.addEventListener('change', () => {
            if (this.reportingPointDataSource) {
                this.reportingPointDataSource.show = this.elements.showReportingPoints.checked;
            }
        });

        // Dark mode toggle
        this.elements.darkMode.addEventListener('change', () => {
            this.toggleDarkMode(this.elements.darkMode.checked);
        });

        // Trajectory controls
        this.elements.loadTrajectory.addEventListener('click', () => this.loadTrajectory());
        this.elements.playBtn.addEventListener('click', () => this.startPlayback());
        this.elements.stopBtn.addEventListener('click', () => this.stopPlayback());
        
        // Playback speed
        this.elements.playbackSpeed.addEventListener('input', (e) => {
            this.elements.speedValue.textContent = `${parseFloat(e.target.value).toFixed(1)}x`;
        });

        // Height scale
        this.elements.heightScale.addEventListener('input', (e) => {
            const scale = parseInt(e.target.value);
            this.elements.heightScaleValue.textContent = `${scale}x`;
            this.heightScale = scale;
            this.updateHeightScale();
        });

        // Dark mode toggle
        this.elements.darkMode.addEventListener('change', () => {
            this.toggleDarkMode(this.elements.darkMode.checked);
        });

        // Trajectory controls
        if (this.elements.airspaceSearch) {
            this.elements.airspaceSearch.addEventListener('input', (e) => {
                this.filterAirspaceList(e.target.value);
            });
        }
        
        // Aircraft panel controls
        if (this.elements.aircraftSearch) {
            this.elements.aircraftSearch.addEventListener('input', (e) => {
                this.filterAircraftList(e.target.value);
            });
        }
        
        if (this.elements.selectAllAircraft) {
            this.elements.selectAllAircraft.addEventListener('change', (e) => {
                this.toggleAllAircraft(e.target.checked);
            });
        }
        
        // Track width slider
        if (this.elements.trackWidth) {
            this.elements.trackWidth.addEventListener('input', (e) => {
                const width = parseFloat(e.target.value);
                this.elements.trackWidthValue.textContent = `${width}px`;
                this.trackWidth = width;
                this.updateTrackWidth();
            });
        }
        
        // Setup drag-and-drop for trajectory files
        this.setupFileDropZone();
        
        // Configuration
        if (this.elements.saveConfigBtn) {
            this.elements.saveConfigBtn.addEventListener('click', () => {
                this.saveConfiguration();
            });
        }
        
        if (this.elements.loadConfigBtn) {
            this.elements.loadConfigBtn.addEventListener('click', () => {
                this.elements.configFileInput.click();
            });
        }
        
        if (this.elements.configFileInput) {
            this.elements.configFileInput.addEventListener('change', (e) => {
                if (e.target.files.length > 0) {
                    this.loadConfiguration(e.target.files[0]);
                    e.target.value = ''; // Reset
                }
            });
        }
        
        // KML layer controls
        if (this.elements.loadKmlUrlBtn) {
            this.elements.loadKmlUrlBtn.addEventListener('click', () => {
                const url = this.elements.kmlUrlInput.value.trim();
                if (url) {
                    this.loadKmlFromUrl(url);
                    this.elements.kmlUrlInput.value = '';
                }
            });
        }
        
        if (this.elements.kmlUrlInput) {
            this.elements.kmlUrlInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    const url = this.elements.kmlUrlInput.value.trim();
                    if (url) {
                        this.loadKmlFromUrl(url);
                        this.elements.kmlUrlInput.value = '';
                    }
                }
            });
        }
        
        if (this.elements.kmlFileInput) {
            this.elements.kmlFileInput.addEventListener('change', (e) => {
                if (e.target.files.length > 0) {
                    this.loadKmlFromFile(e.target.files[0]);
                    e.target.value = ''; // Reset
                }
            });
        }
    }
    
    setupFileDropZone() {
        const dropZone = document.getElementById('trajectoryDropZone');
        const dropOverlay = document.getElementById('dropOverlay');
        
        if (!dropZone || !dropOverlay) return;
        
        // Prevent default drag behaviors on the whole document
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            document.body.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
            }, false);
        });
        
        // Highlight drop zone when file is dragged over it
        ['dragenter', 'dragover'].forEach(eventName => {
            dropZone.addEventListener(eventName, (e) => {
                e.preventDefault();
                dropZone.classList.add('drag-over');
            }, false);
        });
        
        ['dragleave', 'drop'].forEach(eventName => {
            dropZone.addEventListener(eventName, (e) => {
                e.preventDefault();
                dropZone.classList.remove('drag-over');
            }, false);
        });
        
        // Handle dropped files
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            
            const files = e.dataTransfer.files;
            
            if (files.length === 0) {
                console.log('No files dropped');
                return;
            }
            
            const file = files[0];
            console.log('File dropped:', file.name);
            
            // Check file type
            const fileName = file.name.toLowerCase();
            if (!fileName.endsWith('.parquet') && !fileName.endsWith('.csv')) {
                alert('Please drop a Parquet (.parquet) or CSV (.csv) file');
                return;
            }
            
            // Load the dropped file
            this.loadDroppedFile(file);
        }, false);
    }
    
    async loadDroppedFile(file) {
        try {
            console.log(`Loading dropped file: ${file.name}`);
            
            // Show loading state
            this.elements.loadTrajectory.disabled = true;
            this.elements.loadTrajectory.textContent = 'Loading...';
            
            // Read file
            const formData = new FormData();
            formData.append('file', file);
            
            // Upload file to server
            const response = await fetch('/api/upload_trajectory', {
                method: 'POST',
                body: formData
            });
            
            if (!response.ok) {
                throw new Error(`Upload failed: ${response.statusText}`);
            }
            
            const result = await response.json();
            console.log('Upload result:', result);
            
            // Add to dropdown and select it
            const option = document.createElement('option');
            option.value = result.filename;
            option.textContent = result.filename;
            option.selected = true;
            this.elements.trajectoryFiles.appendChild(option);
            
            // Automatically load the file
            this.currentTrajectoryFile = result.filename;
            
            // Get visualization mode
            const mode = document.querySelector('input[name="vizMode"]:checked')?.value || 'static';
            
            // Request trajectory data from server
            this.ws.send('load_trajectory', {
                file_path: result.filename,
                mode: mode
            });
            
        } catch (error) {
            console.error('Error loading dropped file:', error);
            alert(`Failed to load file: ${error.message}`);
        } finally {
            this.elements.loadTrajectory.disabled = false;
            this.elements.loadTrajectory.textContent = 'Load';
        }
    }

    getCurrentConfiguration() {
        // Camera state
        const camera = this.viewer.camera;
        const position = camera.position;
        const heading = camera.heading;
        const pitch = camera.pitch;
        const roll = camera.roll;
        
        // Airspace visibility
        const airspaces = Array.from(this.airspaceVisibility.entries())
            .filter(([id, visible]) => visible)
            .map(([id]) => id);
            
        // Aircraft visibility
        const aircraft = Array.from(this.aircraftVisibility.entries())
            .filter(([callsign, visible]) => visible)
            .map(([callsign]) => callsign);
            
        return {
            camera: {
                position: { x: position.x, y: position.y, z: position.z },
                orientation: { heading, pitch, roll }
            },
            airspaces: airspaces,
            aircraft: aircraft,
            trajectoryFile: this.currentTrajectoryFile,
            settings: {
                trackWidth: this.trackWidth,
                heightScale: this.heightScale,
                playbackSpeed: parseFloat(this.elements.playbackSpeed.value),
                vizMode: document.querySelector('input[name="vizMode"]:checked')?.value || 'static'
            }
        };
    }
    
    saveConfiguration() {
        const config = this.getCurrentConfiguration();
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
    
    loadConfiguration(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const config = JSON.parse(e.target.result);
                this.applyConfiguration(config);
            } catch (err) {
                console.error('Error parsing configuration:', err);
                alert('Invalid configuration file');
            }
        };
        reader.readAsText(file);
    }
    
    applyConfiguration(config) {
        console.log('Applying configuration:', config);
        
        // Apply settings
        if (config.settings) {
            if (config.settings.trackWidth !== undefined) {
                this.trackWidth = config.settings.trackWidth;
                this.elements.trackWidth.value = this.trackWidth;
                this.elements.trackWidthValue.textContent = `${this.trackWidth}px`;
                this.updateTrackWidth();
            }
            
            if (config.settings.heightScale !== undefined) {
                this.heightScale = config.settings.heightScale;
                this.elements.heightScale.value = this.heightScale;
                this.elements.heightScaleValue.textContent = `${this.heightScale}x`;
                this.updateHeightScale();
            }
            
            if (config.settings.playbackSpeed !== undefined) {
                this.elements.playbackSpeed.value = config.settings.playbackSpeed;
                this.elements.speedValue.textContent = `${config.settings.playbackSpeed}x`;
            }
            
            if (config.settings.vizMode) {
                const radio = document.querySelector(`input[name="vizMode"][value="${config.settings.vizMode}"]`);
                if (radio) radio.checked = true;
            }
        }
        
        // Apply camera
        if (config.camera && this.viewer) {
            this.viewer.camera.flyTo({
                destination: new Cesium.Cartesian3(
                    config.camera.position.x,
                    config.camera.position.y,
                    config.camera.position.z
                ),
                orientation: {
                    heading: config.camera.orientation.heading,
                    pitch: config.camera.orientation.pitch,
                    roll: config.camera.orientation.roll
                },
                duration: 1.0
            });
        }
        
        // Apply airspaces
        if (config.airspaces) {
            this.airspaceVisibility.forEach((v, id) => {
                const shouldBeVisible = config.airspaces.includes(id);
                if (v !== shouldBeVisible) {
                    this.toggleAirspace(id, shouldBeVisible);
                }
            });
            this.updateAirspaceList(); 
        }
        
        // Apply aircraft
        if (config.aircraft) {
            this.aircraftVisibility.forEach((v, callsign) => {
                const shouldBeVisible = config.aircraft.includes(callsign);
                if (v !== shouldBeVisible) {
                    this.toggleAircraft(callsign, shouldBeVisible);
                }
            });
            this.updateAircraftList();
        }
        
        // Load trajectory file
        if (config.trajectoryFile && config.trajectoryFile !== this.currentTrajectoryFile) {
            const options = Array.from(this.elements.trajectoryFiles.options).map(o => o.value);
            if (options.includes(config.trajectoryFile)) {
                this.elements.trajectoryFiles.value = config.trajectoryFile;
                this.currentTrajectoryFile = config.trajectoryFile;
                this.loadTrajectory();
            } else {
                console.warn(`Trajectory file ${config.trajectoryFile} not found in available files.`);
            }
        }
    }

    async initialize() {
        console.log('Initializing Airspace Visualizer...');

        // Connect to WebSocket first - viewer will be initialized when we receive config
        this.connectWebSocket();
        
        // Setup UI event handlers
        this.setupEventListeners();
        
        // Setup panel toggle buttons and restore states
        this.setupPanelToggles();
        
        // Make panels draggable
        this.makePanelsDraggable();
        
        // Restore panel states after a short delay to ensure viewer is ready
        setTimeout(() => this.restorePanelStates(), 500);
    }
    
    loadPanelStates() {
        const savedStates = localStorage.getItem('airspace-visualizer-panel-states');
        if (savedStates) {
            try {
                return JSON.parse(savedStates);
            } catch (e) {
                console.warn('Failed to parse saved panel states:', e);
            }
        }
        return {
            control: { visible: true, x: 20, y: 20, width: 320, height: null },
            airspace: { visible: true, x: 20, y: null, width: 320, height: null },
            aircraft: { visible: true, x: null, y: 20, width: 320, height: null },
            kml: { visible: false, x: null, y: null, width: 360, height: null }
        };
    }
    
    savePanelStates() {
        localStorage.setItem('airspace-visualizer-panel-states', JSON.stringify(this.panelStates));
    }
    
    setupPanelToggles() {
        // Wait for viewer to be initialized
        const checkViewer = setInterval(() => {
            if (this.viewer) {
                clearInterval(checkViewer);
                this.createPanelToggleButtons();
            }
        }, 100);
        
        // Setup close button handlers
        document.querySelectorAll('.panel-close-btn').forEach(btn => {
            const panel = btn.closest('.panel');
            const panelId = panel.dataset.panelId;
            
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.togglePanel(panelId, false);
            });
        });
    }
    
    createPanelToggleButtons() {
        const toolbar = document.querySelector('.cesium-viewer-toolbar');
        if (!toolbar) {
            console.warn('Cesium toolbar not found');
            return;
        }
        
        const panels = [
            { id: 'control', label: 'Visualizer', icon: '⚙' },
            { id: 'airspace', label: 'Airspaces', icon: '🗺' },
            { id: 'aircraft', label: 'Aircraft', icon: '✈' },
            { id: 'kml', label: 'KML', icon: '📍' }
        ];
        
        panels.forEach(panelConfig => {
            const button = document.createElement('button');
            button.className = 'cesium-button cesium-toolbar-button panel-toggle-button';
            button.title = `Toggle ${panelConfig.label} Panel`;
            button.innerHTML = `<span>${panelConfig.icon}</span>`;
            
            const isVisible = this.panelStates[panelConfig.id]?.visible !== false;
            if (isVisible) {
                button.classList.add('active');
            }
            
            button.addEventListener('click', () => {
                const newState = !button.classList.contains('active');
                this.togglePanel(panelConfig.id, newState);
            });
            
            this.panelToggles.set(panelConfig.id, button);
            toolbar.appendChild(button);
        });
    }
    
    togglePanel(panelId, visible) {
        const panel = document.querySelector(`[data-panel-id="${panelId}"]`);
        const button = this.panelToggles.get(panelId);
        
        if (!panel) return;
        
        // Ensure panel state exists
        if (!this.panelStates[panelId]) {
            this.panelStates[panelId] = { visible: true, x: null, y: null, width: null, height: null };
        }
        
        if (visible) {
            panel.classList.remove('panel-hidden');
            if (button) button.classList.add('active');
            this.panelStates[panelId].visible = true;
        } else {
            // Save current position and size before hiding
            this.savePanelPosition(panelId, panel);
            panel.classList.add('panel-hidden');
            if (button) button.classList.remove('active');
            this.panelStates[panelId].visible = false;
        }
        
        this.savePanelStates();
    }
    
    savePanelPosition(panelId, panel) {
        // Ensure panel state exists
        if (!this.panelStates[panelId]) {
            this.panelStates[panelId] = { visible: true, x: null, y: null, width: null, height: null };
        }
        
        const state = this.panelStates[panelId];
        
        // Save position (use computed values if inline styles aren't set)
        const computedStyle = window.getComputedStyle(panel);
        state.x = panel.style.left ? parseInt(panel.style.left) : parseInt(computedStyle.left);
        state.y = panel.style.top ? parseInt(panel.style.top) : parseInt(computedStyle.top);
        state.width = panel.offsetWidth;
        state.height = panel.offsetHeight;
    }
    
    restorePanelStates() {
        Object.entries(this.panelStates).forEach(([panelId, state]) => {
            const panel = document.querySelector(`[data-panel-id="${panelId}"]`);
            if (!panel) return;
            
            // Restore visibility
            if (state.visible === false) {
                panel.classList.add('panel-hidden');
                const button = this.panelToggles.get(panelId);
                if (button) button.classList.remove('active');
            }
            
            // Restore position and size
            if (state.x !== null && state.x !== undefined) {
                panel.style.left = state.x + 'px';
                panel.style.right = 'auto';
            }
            if (state.y !== null && state.y !== undefined) {
                panel.style.top = state.y + 'px';
                panel.style.bottom = 'auto';
            }
            if (state.width) {
                panel.style.width = state.width + 'px';
            }
            if (state.height) {
                panel.style.height = state.height + 'px';
            }
        });
    }
    
    makePanelsDraggable() {
        const panels = document.querySelectorAll('.panel');
        
        panels.forEach(panel => {
            // Add resize handles
            this.addResizeHandles(panel);
            
            const header = panel.querySelector('.panel-header');
            let isDragging = false;
            let currentX;
            let currentY;
            let initialX;
            let initialY;
            
            header.addEventListener('mousedown', (e) => {
                // Don't drag if clicking on close button or other interactive elements
                if (e.target.classList.contains('panel-close-btn')) {
                    return;
                }
                
                // Only drag on header, not on child elements
                if (e.target === header || e.target.tagName === 'H2') {
                    isDragging = true;
                    initialX = e.clientX - panel.offsetLeft;
                    initialY = e.clientY - panel.offsetTop;
                    panel.style.zIndex = 1001; // Bring to front
                }
            });
            
            document.addEventListener('mousemove', (e) => {
                if (!isDragging) return;
                
                e.preventDefault();
                currentX = e.clientX - initialX;
                currentY = e.clientY - initialY;
                
                // Keep panel within viewport
                const maxX = window.innerWidth - panel.offsetWidth;
                const maxY = window.innerHeight - panel.offsetHeight;
                
                currentX = Math.max(0, Math.min(currentX, maxX));
                currentY = Math.max(0, Math.min(currentY, maxY));
                
                panel.style.left = currentX + 'px';
                panel.style.top = currentY + 'px';
                panel.style.right = 'auto';
                panel.style.bottom = 'auto';
            });
            
            document.addEventListener('mouseup', () => {
                if (isDragging) {
                    isDragging = false;
                    panel.style.zIndex = 1000; // Reset z-index
                    
                    // Save position after drag
                    const panelId = panel.dataset.panelId;
                    if (panelId) {
                        this.savePanelPosition(panelId, panel);
                        this.savePanelStates();
                    }
                }
            });
        });
    }
    
    addResizeHandles(panel) {
        const handles = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'];
        
        handles.forEach(handle => {
            const div = document.createElement('div');
            div.className = `resize-handle resize-handle-${handle}`;
            panel.appendChild(div);
            
            let isResizing = false;
            let startX, startY, startWidth, startHeight, startLeft, startTop;
            
            div.addEventListener('mousedown', (e) => {
                isResizing = true;
                startX = e.clientX;
                startY = e.clientY;
                startWidth = panel.offsetWidth;
                startHeight = panel.offsetHeight;
                startLeft = panel.offsetLeft;
                startTop = panel.offsetTop;
                e.preventDefault();
                e.stopPropagation();
            });
            
            document.addEventListener('mousemove', (e) => {
                if (!isResizing) return;
                
                const dx = e.clientX - startX;
                const dy = e.clientY - startY;
                
                let newWidth = startWidth;
                let newHeight = startHeight;
                let newLeft = startLeft;
                let newTop = startTop;
                
                // Handle horizontal resize
                if (handle.includes('e')) {
                    newWidth = startWidth + dx;
                } else if (handle.includes('w')) {
                    newWidth = startWidth - dx;
                    newLeft = startLeft + dx;
                }
                
                // Handle vertical resize
                if (handle.includes('s')) {
                    newHeight = startHeight + dy;
                } else if (handle.includes('n')) {
                    newHeight = startHeight - dy;
                    newTop = startTop + dy;
                }
                
                // Apply constraints
                const minWidth = 280;
                const minHeight = 200;
                const maxWidth = window.innerWidth * 0.9;
                const maxHeight = window.innerHeight * 0.9;
                
                newWidth = Math.max(minWidth, Math.min(newWidth, maxWidth));
                newHeight = Math.max(minHeight, Math.min(newHeight, maxHeight));
                
                // Apply new dimensions
                if (handle.includes('w') && newWidth >= minWidth) {
                    panel.style.left = newLeft + 'px';
                    panel.style.width = newWidth + 'px';
                } else if (handle.includes('e')) {
                    panel.style.width = newWidth + 'px';
                }
                
                if (handle.includes('n') && newHeight >= minHeight) {
                    panel.style.top = newTop + 'px';
                    panel.style.height = newHeight + 'px';
                } else if (handle.includes('s')) {
                    panel.style.height = newHeight + 'px';
                }
            });
            
            document.addEventListener('mouseup', () => {
                if (isResizing) {
                    isResizing = false;
                    
                    // Save size after resize
                    const panelId = panel.dataset.panelId;
                    if (panelId) {
                        this.savePanelPosition(panelId, panel);
                        this.savePanelStates();
                    }
                }
            });
        });
    }

    initializeViewer(cesiumToken) {
        console.log('Initializing Cesium Viewer with token...');
        
        // Set Cesium Ion token
        Cesium.Ion.defaultAccessToken = cesiumToken;

        // Initialize Cesium viewer with OpenStreetMap as default
        this.viewer = new Cesium.Viewer('cesiumContainer', {
            baseLayer: new Cesium.ImageryLayer(
                new Cesium.OpenStreetMapImageryProvider({
                    url: 'https://tile.openstreetmap.org/'
                })
            ),
            terrain: Cesium.Terrain.fromWorldTerrain(),
            baseLayerPicker: true,
            geocoder: false,  // Disabled to avoid sandboxed iframe warnings
            homeButton: true,
            sceneModePicker: true,
            timeline: false,
            animation: false,
            navigationHelpButton: false,
            fullscreenButton: true,
            vrButton: false,
            msaaSamples: 4  // Enable 4x MSAA anti-aliasing for smoother lines
        });

        // Store light and dark mode providers
        this.lightModeProvider = new Cesium.OpenStreetMapImageryProvider({
            url: 'https://tile.openstreetmap.org/'
        });
        
        this.darkModeProvider = new Cesium.UrlTemplateImageryProvider({
            url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
            subdomains: ['a', 'b', 'c', 'd'],
            credit: '© OpenStreetMap contributors, © CARTO'
        });

        // Create data sources
        this.airportDataSource = new Cesium.CustomDataSource('airports');
        this.airspaceDataSource = new Cesium.CustomDataSource('airspaces');
        this.navaidDataSource = new Cesium.CustomDataSource('navaids');
        this.reportingPointDataSource = new Cesium.CustomDataSource('reporting-points');
        this.trajectoryDataSource = new Cesium.CustomDataSource('trajectories');
        this.aircraftDataSource = new Cesium.CustomDataSource('aircraft');

        this.viewer.dataSources.add(this.airportDataSource);
        this.viewer.dataSources.add(this.airspaceDataSource);
        this.viewer.dataSources.add(this.navaidDataSource);
        this.viewer.dataSources.add(this.reportingPointDataSource);
        this.viewer.dataSources.add(this.trajectoryDataSource);
        this.viewer.dataSources.add(this.aircraftDataSource);

        // Prevent camera from going underground
        this.viewer.scene.screenSpaceCameraController.enableCollisionDetection = true;
        
        // Constrain the camera to stay above the surface
        const ellipsoid = this.viewer.scene.globe.ellipsoid;
        this.viewer.camera.changed.addEventListener(() => {
            const cameraHeight = ellipsoid.cartesianToCartographic(this.viewer.camera.position).height;
            if (cameraHeight < 100) { // Minimum height of 100 meters
                const cartographic = ellipsoid.cartesianToCartographic(this.viewer.camera.position);
                cartographic.height = 100;
                this.viewer.camera.position = ellipsoid.cartographicToCartesian(cartographic);
            }
        });

        // Setup entity selection
        this.setupEntitySelection();

        // Update FPS counter
        this.updateFPS();
        
        console.log('Cesium Viewer initialized successfully');
    }

    connectWebSocket() {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws`;
        
        this.ws = new WebSocketManager(wsUrl);

        // Connection handlers
        this.ws.onConnect = () => {
            this.updateConnectionStatus(true);
        };

        this.ws.onDisconnect = () => {
            this.updateConnectionStatus(false);
        };

        // Message handlers
        this.ws.on('config', (data) => this.handleConfig(data));
        this.ws.on('airspace_airports', (data) => this.handleAirports(data));
        this.ws.on('airspace_airspaces', (data) => this.handleAirspaces(data));
        this.ws.on('airspace_navaids', (data) => this.handleNavaids(data));
        this.ws.on('airspace_reporting-points', (data) => this.handleReportingPoints(data));
        this.ws.on('trajectory_list', (data) => this.handleTrajectoryList(data));
        this.ws.on('trajectory_metadata', (data) => this.handleTrajectoryMetadata(data));
        this.ws.on('trajectory_data', (data) => this.handleTrajectoryData(data));
        this.ws.on('position_update', (data) => this.handlePositionUpdate(data));
        this.ws.on('error', (data) => this.handleError(data));
        
        // Remote control handlers
        this.ws.on('set_camera', (data) => {
            if (this.viewer && data.position && data.orientation) {
                this.viewer.camera.flyTo({
                    destination: new Cesium.Cartesian3(
                        data.position.x, data.position.y, data.position.z
                    ),
                    orientation: data.orientation,
                    duration: 1.0
                });
            }
        });
        
        this.ws.on('set_airspaces', (data) => {
            if (data.visible_ids) {
                this.airspaceVisibility.forEach((v, id) => {
                    const shouldBeVisible = data.visible_ids.includes(id);
                    if (v !== shouldBeVisible) {
                        this.toggleAirspace(id, shouldBeVisible);
                    }
                });
                this.updateAirspaceList();
            }
        });
        
        this.ws.on('set_aircraft', (data) => {
            if (data.visible_callsigns) {
                this.aircraftVisibility.forEach((v, callsign) => {
                    const shouldBeVisible = data.visible_callsigns.includes(callsign);
                    if (v !== shouldBeVisible) {
                        this.toggleAircraft(callsign, shouldBeVisible);
                    }
                });
                this.updateAircraftList();
            }
        });
        
        this.ws.on('set_config', (data) => this.applyConfiguration(data));

        this.ws.connect();

        // Request trajectory list
        setTimeout(() => {
            this.ws.send('list_trajectories');
        }, 1000);
    }

    updateConnectionStatus(connected) {
        this.elements.connectionStatus.className = `status-dot ${connected ? 'connected' : 'disconnected'}`;
        this.elements.connectionText.textContent = connected ? 'Connected' : 'Disconnected';
    }

    toggleDarkMode(isDark) {
        if (!this.viewer) return;
        
        const layers = this.viewer.imageryLayers;
        const baseLayer = layers.get(0);
        
        if (isDark) {
            layers.remove(baseLayer);
            layers.addImageryProvider(this.darkModeProvider, 0);
        } else {
            layers.remove(baseLayer);
            layers.addImageryProvider(this.lightModeProvider, 0);
        }
    }

    handleConfig(data) {
        this.config = data;
        console.log('Received config:', data);

        // Initialize viewer with the correct token if not already initialized
        if (!this.viewer && data.cesium_token) {
            this.initializeViewer(data.cesium_token);
            
            // Set default camera position
            if (data.default_camera) {
                const { longitude, latitude, height } = data.default_camera;
                this.viewer.camera.setView({
                    destination: Cesium.Cartesian3.fromDegrees(longitude, latitude, height)
                });
            }
            
            // Apply dark mode setting from config
            if (data.dark_mode) {
                this.elements.darkMode.checked = true;
                this.toggleDarkMode(true);
            }
            
            // Load KML layers from config after viewer is initialized
            if (data.kml_layers && data.kml_layers.length > 0) {
                // Wait a bit for viewer to be fully initialized
                setTimeout(() => this.loadConfiguredKmlLayers(data.kml_layers), 1000);
            }
        }

        // Populate airspace search field with filter from config
        if (data.airspace_name_filter && data.airspace_name_filter.length > 0 && this.elements.airspaceSearch) {
            this.elements.airspaceSearch.value = data.airspace_name_filter.join(', ');
            this.filterAirspaceList(this.elements.airspaceSearch.value);
        }
    }

    handleAirports(data) {
        if (!this.viewer) return; // Wait for viewer to be initialized
        
        console.log('Loading airports:', data.features?.length || 0);
        this.airportDataSource.entities.removeAll();

        if (!data.features) return;

        data.features.forEach(feature => {
            const { geometry, properties } = feature;
            const [lon, lat, alt] = geometry.coordinates;

            const entity = this.airportDataSource.entities.add({
                position: Cesium.Cartesian3.fromDegrees(lon, lat, alt || 0),
                point: {
                    pixelSize: 12,
                    color: Cesium.Color.CYAN,
                    outlineColor: Cesium.Color.WHITE,
                    outlineWidth: 1,
                    disableDepthTestDistance: Number.POSITIVE_INFINITY
                },
                label: {
                    text: (properties.icaoCode || 'N/A') + '\n' + (properties.name || ''),
                    font: '14px sans-serif',
                    fillColor: Cesium.Color.WHITE,
                    outlineColor: Cesium.Color.BLACK,
                    outlineWidth: 2,
                    style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                    verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                    pixelOffset: new Cesium.Cartesian2(0, -10),
                    distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 100000),
                    disableDepthTestDistance: Number.POSITIVE_INFINITY
                },
                properties: properties
            });
        });

        this.elements.airportCount.textContent = data.features.length;
    }

    handleAirspaces(data) {
        if (!this.viewer) return; // Wait for viewer to be initialized
        
        console.log('Loading airspaces:', data.features?.length || 0);
        this.airspaceDataSource.entities.removeAll();
        this.airspaceEntities.clear();

        if (!data.features) return;

        // Get default visible IDs from metadata (if filter is configured)
        const defaultVisibleIds = data.metadata?.default_visible_ids || null;
        
        data.features.forEach((feature, index) => {
            const { geometry, properties } = feature;
            const airspaceId = properties._id || `airspace_${index}`;
            
            // Set default visibility based on filter metadata
            if (!this.airspaceVisibility.has(airspaceId)) {
                if (defaultVisibleIds !== null) {
                    // Use filter to determine initial visibility
                    this.airspaceVisibility.set(airspaceId, defaultVisibleIds.includes(airspaceId));
                } else {
                    // No filter, show all by default
                    this.airspaceVisibility.set(airspaceId, true);
                }
            }

            // Convert altitude limits to meters and apply height scale
            const lowerAltitude = this.convertAltitudeToMeters(properties.lowerLimit) * this.heightScale;
            const upperAltitude = this.convertAltitudeToMeters(properties.upperLimit) * this.heightScale;
            
            // Debug logging for specific airspaces
            if (properties.name === 'CTR HAMBURG' || properties.name === 'HAMBURG K') {
                console.log(`${properties.name}: lower=${lowerAltitude}m, upper=${upperAltitude}m (scale: ${this.heightScale}x)`);
            }
            
            // Get airspace color based on type
            const color = this.getAirspaceColor(properties.type, properties.icaoClass);
            
            let entity = null;

            if (geometry.type === 'Polygon') {
                // Create 3D volume using height and extrudedHeight
                // Positions defined at ground level (0), height properties control the 3D volume
                const positions = geometry.coordinates[0].map(coord => 
                    Cesium.Cartesian3.fromDegrees(coord[0], coord[1], 0)
                );

                entity = this.airspaceDataSource.entities.add({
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
                        perPositionHeight: false
                    },
                    show: this.airspaceVisibility.get(airspaceId),
                    properties: {
                        entityType: 'airspace',
                        ...properties,
                        lowerAltitudeMeters: lowerAltitude,
                        upperAltitudeMeters: upperAltitude,
                        lowerAltitudeFeet: properties.lowerLimit,
                        upperAltitudeFeet: properties.upperLimit
                    }
                });
            } else if (geometry.type === 'MultiPolygon') {
                // Handle MultiPolygon - create multiple polygon entities
                geometry.coordinates.forEach((polygonCoords, polyIndex) => {
                    const positions = polygonCoords[0].map(coord => 
                        Cesium.Cartesian3.fromDegrees(coord[0], coord[1], 0)
                    );

                    const subEntity = this.airspaceDataSource.entities.add({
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
                            perPositionHeight: false
                        },
                        show: this.airspaceVisibility.get(airspaceId),
                        properties: {
                            entityType: 'airspace',
                            ...properties,
                            lowerAltitudeMeters: lowerAltitude,
                            upperAltitudeMeters: upperAltitude,
                            lowerAltitudeFeet: properties.lowerLimit,
                            upperAltitudeFeet: properties.upperLimit
                        }
                    });
                    
                    // Store the first polygon as the main entity for reference
                    if (polyIndex === 0) {
                        entity = subEntity;
                    }
                });
            } else {
                console.warn(`Unsupported geometry type for airspace ${airspaceId}: ${geometry.type}`);
            }
            
            if (entity) {
                this.airspaceEntities.set(airspaceId, entity);
            }
        });

        this.elements.airspaceCount.textContent = data.features.length;
        
        // Update airspace list in UI
        this.updateAirspaceList();
        
        // Update visible count display
        this.updateAirspaceVisibleCount();
    }
    
    convertAltitudeToMeters(altitudeLimit) {
        if (!altitudeLimit) return 0;
        
        let altitudeInMeters = 0;
        
        // OpenAIP unit mapping (based on actual data):
        // Unit 0 = feet
        // Unit 1 = feet (not meters as documentation might suggest)
        // Unit 6 = flight level (FL * 100 feet)
        // OpenAIP referenceDatum: 0=MSL, 1=GND (Above Ground Level), 2=STD (Standard Pressure)
        switch (altitudeLimit.unit) {
            case 0: // feet
            case 1: // feet
                altitudeInMeters = altitudeLimit.value * 0.3048;
                break;
            case 6: // flight level (FL * 100 feet)
                altitudeInMeters = altitudeLimit.value * 100 * 0.3048;
                break;
            default:
                console.warn(`Unknown altitude unit: ${altitudeLimit.unit}, value: ${altitudeLimit.value}`);
                altitudeInMeters = altitudeLimit.value * 0.3048; // assume feet
        }
        
        // Handle reference datum
        // For visualization purposes, assume QNH = 1013 hPa (standard), so MSL and STD are equivalent
        // referenceDatum: 0=MSL (Mean Sea Level), 1=GND (Ground), 2=STD (Standard Pressure)
        if (altitudeLimit.referenceDatum === 1) {
            // GND reference - altitude above ground level
            // For now, treat as MSL since we don't have terrain data
            // This is a simplification and may cause inaccuracies over elevated terrain
            // TODO: Integrate terrain elevation data for accurate GND visualization
            return altitudeInMeters;
        }
        
        // For MSL (0) and STD (2), return the altitude as-is
        // With QNH=1013, MSL and pressure altitude are equivalent
        return altitudeInMeters;
    }
    
    updateHeightScale() {
        console.log(`Updating height scale to ${this.heightScale}x`);
        
        // Update all airspace entities
        if (this.airspaceDataSource) {
            this.airspaceDataSource.entities.values.forEach(entity => {
                if (entity.polygon && entity.properties) {
                    const props = entity.properties;
                    const lowerLimit = props.lowerLimit?._value;
                    const upperLimit = props.upperLimit?._value;
                    
                    if (lowerLimit && upperLimit) {
                        const lowerAltitude = this.convertAltitudeToMeters(lowerLimit) * this.heightScale;
                        const upperAltitude = this.convertAltitudeToMeters(upperLimit) * this.heightScale;
                        
                        entity.polygon.height = lowerAltitude;
                        entity.polygon.extrudedHeight = upperAltitude;
                    }
                }
            });
        }
        
        // Update all trajectory polylines
        if (this.trajectoryDataSource) {
            this.trajectoryDataSource.entities.values.forEach(entity => {
                if (entity.polyline && entity.properties?.icao24) {
                    const icao24 = entity.properties.icao24._value;
                    const trajectoryData = this.trajectories.get(icao24);
                    
                    if (trajectoryData) {
                        // Recreate positions with new height scale
                        const positions = trajectoryData.map(pos => 
                            Cesium.Cartesian3.fromDegrees(
                                pos.longitude,
                                pos.latitude,
                                (pos.altitude || pos.geoaltitude || 0) * 0.3048 * this.heightScale
                            )
                        );
                        entity.polyline.positions = positions;
                    }
                }
                
                // Update individual point entities if they exist
                if (entity.point && !entity.polyline) {
                    const props = entity.properties;
                    if (props?.icao24 && props?.pointIndex !== undefined) {
                        const icao24 = props.icao24._value;
                        const pointIndex = props.pointIndex._value;
                        const trajectoryData = this.trajectories.get(icao24);
                        
                        if (trajectoryData && trajectoryData[pointIndex]) {
                            const pos = trajectoryData[pointIndex];
                            entity.position = Cesium.Cartesian3.fromDegrees(
                                pos.longitude,
                                pos.latitude,
                                (pos.altitude || pos.geoaltitude || 0) * 0.3048 * this.heightScale
                            );
                        }
                    }
                }
            });
        }
        
        // Update all active aircraft
        this.aircraft.forEach((entity, icao24) => {
            // We need to store the original altitude for updating
            // For now, we'll rely on new position updates to use the new scale
        });
    }
    
    getAirspaceColor(type, icaoClass) {
        // Color coding based on airspace type and ICAO class
        // Reference: https://www.openaip.net/docs
        
        // ICAO Classes: 0=A, 1=B, 2=C, 3=D, 4=E, 5=F, 6=G, 7=UNCLASSIFIED, 8=RESTRICTED
        if (icaoClass !== undefined) {
            switch (icaoClass) {
                case 0: return Cesium.Color.RED;      // Class A - red
                case 1: return Cesium.Color.ORANGE;   // Class B - orange
                case 2: return Cesium.Color.MAGENTA;  // Class C - magenta
                case 3: return Cesium.Color.BLUE;     // Class D - blue
                case 4: return Cesium.Color.CYAN;     // Class E - cyan
                case 5: return Cesium.Color.YELLOW;   // Class F - yellow
                case 6: return Cesium.Color.GREEN;    // Class G - green
                case 8: return Cesium.Color.fromBytes(255, 100, 100); // Restricted - light red
                default: return Cesium.Color.GRAY;    // Unclassified
            }
        }
        
        // Types: 0=OTHER, 1=RESTRICTED, 2=DANGER, 3=PROHIBITED, 4=CTR, etc.
        switch (type) {
            case 1: return Cesium.Color.fromBytes(255, 150, 0);  // Restricted - orange
            case 2: return Cesium.Color.fromBytes(255, 0, 0);    // Danger - red
            case 3: return Cesium.Color.fromBytes(180, 0, 0);    // Prohibited - dark red
            case 4: return Cesium.Color.fromBytes(0, 150, 255);  // CTR - light blue
            case 5: return Cesium.Color.fromBytes(255, 255, 0);  // TMZ - yellow
            default: return Cesium.Color.YELLOW;                  // Default
        }
    }
    
    updateAirspaceList() {
        if (!this.elements.airspaceList) return;
        
        // Group airspaces by type
        const airspacesByType = new Map();
        
        // Iterate through all airspaces (including those that might not have been rendered)
        this.airspaceEntities.forEach((entity, id) => {
            const props = entity.properties;
            const type = props.type?._value;
            const icaoClass = props.icaoClass?._value;
            const name = props.name?._value || 'Unnamed';
            
            // Skip if type is undefined
            if (type === undefined) return;
            
            if (!airspacesByType.has(type)) {
                airspacesByType.set(type, []);
            }
            
            airspacesByType.get(type).push({
                id,
                name,
                entity,
                type,
                icaoClass,
                lowerAlt: props.lowerAltitudeFeet?._value,
                upperAlt: props.upperAltitudeFeet?._value
            });
        });
        
        // Clear list
        this.elements.airspaceList.innerHTML = '';
        
        // Create collapsible sections for each type
        const sortedTypes = Array.from(airspacesByType.entries()).sort((a, b) => a[0] - b[0]);
        
        sortedTypes.forEach(([type, airspaces]) => {
            // Sort airspaces within type by name
            airspaces.sort((a, b) => a.name.localeCompare(b.name));
            
            // Create group container
            const groupContainer = document.createElement('div');
            groupContainer.className = 'airspace-group';
            
            // Create group header with checkbox and toggle
            const groupHeader = document.createElement('div');
            groupHeader.className = 'airspace-group-header';
            
            // Group checkbox (master checkbox for all airspaces in this type)
            const groupCheckbox = document.createElement('input');
            groupCheckbox.type = 'checkbox';
            groupCheckbox.className = 'group-checkbox';
            groupCheckbox.checked = airspaces.every(a => this.airspaceVisibility.get(a.id));
            groupCheckbox.addEventListener('change', (e) => {
                airspaces.forEach(airspace => {
                    this.toggleAirspace(airspace.id, e.target.checked);
                });
                this.updateAirspaceList(); // Refresh to update individual checkboxes
            });
            
            // Group label
            const groupLabel = document.createElement('span');
            groupLabel.className = 'group-label';
            const visibleInGroup = airspaces.filter(a => this.airspaceVisibility.get(a.id)).length;
            groupLabel.textContent = `${this.getAirspaceTypeName(type)} (${visibleInGroup}/${airspaces.length})`;
            groupLabel.dataset.airspaceType = type; // Store type for later updates
            
            // Collapse toggle button
            const collapseToggle = document.createElement('button');
            collapseToggle.className = 'collapse-toggle';
            collapseToggle.textContent = '▶'; // Start collapsed
            collapseToggle.addEventListener('click', () => {
                groupContent.classList.toggle('collapsed');
                collapseToggle.textContent = groupContent.classList.contains('collapsed') ? '▶' : '▼';
            });
            
            groupHeader.appendChild(groupCheckbox);
            groupHeader.appendChild(groupLabel);
            groupHeader.appendChild(collapseToggle);
            
            // Create group content (list of airspaces)
            const groupContent = document.createElement('div');
            groupContent.className = 'airspace-group-content collapsed'; // Start collapsed

            
            airspaces.forEach(airspace => {
                const item = document.createElement('div');
                item.className = 'airspace-item';
                item.dataset.airspaceId = airspace.id;
                
                // Create checkbox
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.checked = this.airspaceVisibility.get(airspace.id);
                checkbox.addEventListener('change', (e) => {
                    this.toggleAirspace(airspace.id, e.target.checked);
                });
                
                // Create label with name and altitude info
                const label = document.createElement('label');
                const altInfo = this.formatAltitudeInfo(airspace.lowerAlt, airspace.upperAlt);
                label.textContent = `${airspace.name} ${altInfo}`;
                label.title = `Type: ${airspace.type}, Class: ${this.getICAOClassName(airspace.icaoClass)}`;
                
                item.appendChild(checkbox);
                item.appendChild(label);
                groupContent.appendChild(item);
            });
            
            // Add header and content to group container
            groupContainer.appendChild(groupHeader);
            groupContainer.appendChild(groupContent);
            this.elements.airspaceList.appendChild(groupContainer);
        });
        
        // Update panel maxHeight after content changes
        const airspacePanel = document.getElementById('airspacePanel');
        const airspaceContent = airspacePanel.querySelector('.panel-content');
        if (airspaceContent && airspaceContent.style.maxHeight && airspaceContent.style.maxHeight !== '0px') {
            // Only update if panel is currently expanded
            airspaceContent.style.maxHeight = airspaceContent.scrollHeight + 'px';
        }

        // Apply search filter if there's text in the search field
        if (this.elements.airspaceSearch && this.elements.airspaceSearch.value) {
            this.filterAirspaceList(this.elements.airspaceSearch.value);
        }
    }
    
    getAirspaceTypeName(type) {
        const typeNames = {
            0: 'Other',
            1: 'Restricted',
            2: 'Danger',
            3: 'Prohibited',
            4: 'CTR',
            5: 'TMZ',
            6: 'RMZ',
            7: 'TMA',
            8: 'TRA',
            9: 'TSA',
            10: 'FIR',
            11: 'UIR',
            12: 'ADIZ',
            13: 'ATZ',
            14: 'MATZ',
            15: 'Airway',
            16: 'MTR',
            17: 'Alert Area',
            18: 'Warning Area',
            19: 'Protected Area',
            20: 'HTZ',
            21: 'Gliding Sector',
            22: 'TRP',
            23: 'TIZ',
            24: 'TIA',
            25: 'MRT',
            26: 'TFR',
            27: 'VFR Sector',
            28: 'FIS Sector',
            29: 'ADVU',
            30: 'AMA',
            31: 'ASR',
            32: 'ADR',
            33: 'Radio Mandatory Zone'
        };
        return typeNames[type] || `Type ${type}`;
    }
    
    getICAOClassName(icaoClass) {
        const classes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'Unclassified', 'Restricted'];
        return classes[icaoClass] || 'Unknown';
    }
    
    formatAltitudeInfo(lowerLimit, upperLimit) {
        if (!lowerLimit || !upperLimit) return '';
        
        const formatAlt = (limit) => {
            if (!limit) return '?';
            const unit = limit.unit;
            const value = limit.value;
            
            // OpenAIP unit types: 0 = feet, 1 = meters, 6 = flight level
            // NOTE: Testing confirms 0=feet (not meters as some docs suggest)
            if (unit === 6) {
                return `FL${value}`;
            } else if (unit === 1) {
                return `${value}m`;
            } else {
                // unit 0 = feet (verified with CTR Hamburg: 0ft-2500ft)
                return `${value}ft`;
            }
        };
        
        return `(${formatAlt(lowerLimit)} - ${formatAlt(upperLimit)})`;
    }
    
    toggleAirspace(airspaceId, visible) {
        this.airspaceVisibility.set(airspaceId, visible);
        const entity = this.airspaceEntities.get(airspaceId);
        if (entity) {
            entity.show = visible;
        }
        
        // Also toggle any MultiPolygon sub-entities (airspaceId_0, airspaceId_1, etc.)
        this.airspaceDataSource.entities.values.forEach(e => {
            if (e.id.startsWith(airspaceId + '_')) {
                e.show = visible;
            }
        });
        
        this.updateAirspaceVisibleCount();
    }
    
    updateAirspaceVisibleCount() {
        // Update count for each airspace type group
        const groupLabels = document.querySelectorAll('.group-label[data-airspace-type]');
        
        groupLabels.forEach(label => {
            const type = parseInt(label.dataset.airspaceType);
            
            // Count visible and total airspaces of this type
            let visibleCount = 0;
            let totalCount = 0;
            
            this.airspaceEntities.forEach((entity, id) => {
                const entityType = entity.properties?.type?._value;
                if (entityType === type) {
                    totalCount++;
                    if (this.airspaceVisibility.get(id)) {
                        visibleCount++;
                    }
                }
            });
            
            // Update the label text (preserve the type name)
            const typeName = this.getAirspaceTypeName(type);
            label.textContent = `${typeName} (${visibleCount}/${totalCount})`;
        });
        
        // Also update the main counter in the panel header if it exists
        if (this.elements.airspaceVisibleCount) {
            let totalVisible = 0;
            this.airspaceVisibility.forEach((isVisible) => {
                if (isVisible) totalVisible++;
            });
            
            const totalCount = this.airspaceVisibility.size;
            this.elements.airspaceVisibleCount.textContent = `(${totalVisible}/${totalCount})`;
        }
    }
    
    filterAirspaceList(searchTerm) {
        if (!this.elements.airspaceList) return;
        
        // Split by comma, trim whitespace from each term, convert to lowercase, filter out empty strings
        const terms = searchTerm
            .split(',')
            .map(t => t.trim().toLowerCase())
            .filter(t => t.length > 0);
        
        const items = this.elements.airspaceList.querySelectorAll('.airspace-item');
        
        // Filter individual airspace items
        items.forEach(item => {
            const label = item.querySelector('label');
            const text = label.textContent.toLowerCase();
            
            // Show item if any of the search terms is found in the text, or if there are no search terms
            const shouldShow = terms.length === 0 || terms.some(term => text.includes(term));
            item.style.display = shouldShow ? 'flex' : 'none';
        });

        // Show/hide group containers based on whether they have any visible items
        const groups = this.elements.airspaceList.querySelectorAll('.airspace-group');
        groups.forEach(group => {
            const groupContent = group.querySelector('.airspace-group-content');
            const visibleItems = Array.from(groupContent.querySelectorAll('.airspace-item'))
                .filter(item => item.style.display !== 'none');
            
            // Hide the entire group if no items are visible, show it otherwise
            group.style.display = visibleItems.length > 0 ? 'block' : 'none';
        });
    }
    
    updateAircraftList() {
        if (!this.elements.aircraftList) return;
        
        // Get all unique callsigns from trajectories
        const callsigns = Array.from(this.trajectoryAircraft).sort();
        
        // Clear the list
        this.elements.aircraftList.innerHTML = '';
        
        if (callsigns.length === 0) {
            this.elements.aircraftList.innerHTML = '<div style="padding: 8px; color: #aaa; text-align: center;">No aircraft loaded</div>';
            this.elements.aircraftVisibleCount.textContent = '';
            return;
        }
        
        // Create list items
        callsigns.forEach(callsign => {
            const item = document.createElement('div');
            item.className = 'aircraft-item';
            item.dataset.callsign = callsign;
            
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = this.aircraftVisibility.get(callsign) !== false; // Default to visible
            checkbox.addEventListener('change', (e) => {
                this.toggleAircraft(callsign, e.target.checked);
            });
            
            const label = document.createElement('label');
            label.textContent = callsign || 'Unknown';
            label.addEventListener('click', () => {
                checkbox.checked = !checkbox.checked;
                this.toggleAircraft(callsign, checkbox.checked);
            });
            
            item.appendChild(checkbox);
            item.appendChild(label);
            this.elements.aircraftList.appendChild(item);
        });
        
        this.updateAircraftVisibleCount();
    }
    
    toggleAircraft(callsign, visible) {
        this.aircraftVisibility.set(callsign, visible);
        
        // Update all trajectory entities with this callsign
        if (this.trajectoryDataSource) {
            this.trajectoryDataSource.entities.values.forEach(entity => {
                if (entity.properties?.callsign?._value === callsign) {
                    entity.show = visible;
                }
            });
        }
        
        this.updateAircraftVisibleCount();
    }
    
    toggleAllAircraft(visible) {
        // Update all checkboxes
        const checkboxes = this.elements.aircraftList.querySelectorAll('input[type="checkbox"]');
        checkboxes.forEach(checkbox => {
            checkbox.checked = visible;
            const callsign = checkbox.parentElement.dataset.callsign;
            this.aircraftVisibility.set(callsign, visible);
        });
        
        // Update all entities
        if (this.trajectoryDataSource) {
            this.trajectoryDataSource.entities.values.forEach(entity => {
                if (entity.properties?.callsign) {
                    entity.show = visible;
                }
            });
        }
        
        this.updateAircraftVisibleCount();
    }
    
    filterAircraftList(searchText) {
        if (!this.elements.aircraftList) return;
        
        const terms = searchText.toLowerCase().split(/\s+/).filter(t => t.length > 0);
        const items = this.elements.aircraftList.querySelectorAll('.aircraft-item');
        
        items.forEach(item => {
            const label = item.querySelector('label');
            const text = label.textContent.toLowerCase();
            const shouldShow = terms.length === 0 || terms.some(term => text.includes(term));
            item.style.display = shouldShow ? 'flex' : 'none';
        });
    }
    
    updateAircraftVisibleCount() {
        const total = this.trajectoryAircraft.size;
        const visible = Array.from(this.aircraftVisibility.values()).filter(v => v).length;
        
        if (total > 0) {
            this.elements.aircraftVisibleCount.textContent = `(${visible}/${total})`;
        } else {
            this.elements.aircraftVisibleCount.textContent = '';
        }
    }
    
    updateTrackWidth() {
        console.log(`Updating track width to ${this.trackWidth}px`);
        
        // Update all trajectory polylines (except selected one)
        if (this.trajectoryDataSource) {
            this.trajectoryDataSource.entities.values.forEach(entity => {
                if (entity.polyline) {
                    // Don't update width of selected entity
                    if (this.selectedEntity !== entity) {
                        entity.polyline.width = this.trackWidth;
                    }
                }
            });
        }
    }

    handleNavaids(data) {
        if (!this.viewer) return; // Wait for viewer to be initialized
        
        console.log('Loading navaids:', data.features?.length || 0);
        this.navaidDataSource.entities.removeAll();

        if (!data.features) return;

        data.features.forEach(feature => {
            const { geometry, properties } = feature;
            const [lon, lat, alt] = geometry.coordinates;

            const entity = this.navaidDataSource.entities.add({
                position: Cesium.Cartesian3.fromDegrees(lon, lat, (alt || 0) + 100),
                point: {
                    pixelSize: 6,
                    color: Cesium.Color.MAGENTA,
                    outlineColor: Cesium.Color.WHITE,
                    outlineWidth: 1,
                    heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND
                },
                label: {
                    text: properties.name,
                    font: '10px sans-serif',
                    fillColor: Cesium.Color.WHITE,
                    outlineColor: Cesium.Color.BLACK,
                    outlineWidth: 2,
                    style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                    verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                    pixelOffset: new Cesium.Cartesian2(0, -8),
                    distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 500000),
                    heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND
                },
                properties: properties
            });
        });

        this.elements.navaidCount.textContent = data.features.length;
    }

    handleReportingPoints(data) {
        if (!this.viewer) return; // Wait for viewer to be initialized
        
        console.log('Loading reporting points:', data.features?.length || 0);
        this.reportingPointDataSource.entities.removeAll();

        if (!data.features) return;

        // Get default visible IDs from metadata (if filter is configured)
        const defaultVisibleIds = data.metadata?.default_visible_ids || null;
        
        data.features.forEach(feature => {
            const { geometry, properties } = feature;
            const [lon, lat, alt] = geometry.coordinates;
            const rpId = properties._id;
            
            // Determine if this reporting point should be visible by default
            let defaultVisible = true;
            if (defaultVisibleIds !== null) {
                defaultVisible = defaultVisibleIds.includes(rpId);
            }

            const entity = this.reportingPointDataSource.entities.add({
                position: Cesium.Cartesian3.fromDegrees(lon, lat, (alt || 0) + 100),
                point: {
                    pixelSize: 12,
                    color: Cesium.Color.ORANGE,
                    outlineColor: Cesium.Color.WHITE,
                    outlineWidth: 1,
                    heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND
                },
                label: {
                    text: properties.name || properties.icao || 'RP',
                    font: '11px sans-serif',
                    fillColor: Cesium.Color.ORANGE,
                    outlineColor: Cesium.Color.BLACK,
                    outlineWidth: 2,
                    style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                    verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                    pixelOffset: new Cesium.Cartesian2(0, -8),
                    distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 500000),
                    heightReference: Cesium.HeightReference.RELATIVE_TO_GROUND
                },
                show: defaultVisible,
                properties: properties
            });
        });

        this.elements.reportingPointCount.textContent = data.features.length;
    }

    handleTrajectoryList(data) {
        console.log('Available trajectories:', data.files);
        
        // Clear and populate dropdown
        this.elements.trajectoryFiles.innerHTML = '<option value="">Select trajectory file...</option>';
        
        data.files.forEach(file => {
            const option = document.createElement('option');
            option.value = file;
            option.textContent = file;
            this.elements.trajectoryFiles.appendChild(option);
        });
    }

    handleTrajectoryMetadata(data) {
        console.log('Trajectory metadata:', data);
        this.elements.aircraftCount.textContent = data.aircraft_count;
        this.elements.pointCount.textContent = data.total_points;
        
        // Enable playback controls
        this.elements.playBtn.disabled = false;
    }

    handleTrajectoryData(data) {
        console.log(`Received trajectory for ${data.icao24}:`, data.positions.length, 'positions');
        
        // Add to trajectory aircraft set
        const callsign = data.callsign || data.icao24;
        this.trajectoryAircraft.add(callsign);
        
        // Set default visibility
        if (!this.aircraftVisibility.has(callsign)) {
            this.aircraftVisibility.set(callsign, true);
        }
        
        // Update aircraft list
        this.updateAircraftList();
        
        // Store trajectory
        this.trajectories.set(data.icao24, data.positions);

        // Create polyline for trajectory
        // Convert altitude from feet to meters and apply height scale (Cesium expects meters)
        const positions = data.positions.map(pos => 
            Cesium.Cartesian3.fromDegrees(
                pos.longitude,
                pos.latitude,
                (pos.altitude || pos.geoaltitude || 0) * 0.3048 * this.heightScale
            )
        );

        // Get styling options with defaults
        // Use current track width setting if not specified in data
        const width = data.width !== undefined ? data.width : this.trackWidth;
        const glowPower = data.glow_power !== undefined ? data.glow_power : 0.2;
        const opacity = data.opacity !== undefined ? data.opacity : 0.7;
        const showPoints = data.show_points || false;
        const pointSize = data.point_size !== undefined ? data.point_size : 5;
        const showGroundTrack = data.show_ground_track || false;
        const groundTrackOpacity = data.ground_track_opacity !== undefined ? data.ground_track_opacity : 0.1;

        // Determine color - use provided color or generate random one
        let color;
        if (data.color) {
            // Parse color from hex string or CSS color name
            color = Cesium.Color.fromCssColorString(data.color);
        } else {
            // Generate random color with specified opacity
            color = Cesium.Color.fromRandom({ alpha: opacity });
        }
        
        // Apply opacity if color was provided
        if (data.color && opacity !== undefined) {
            color = color.withAlpha(opacity);
        }

        // Create entity configuration
        const isVisible = this.aircraftVisibility.get(callsign) !== false;
        const entityConfig = {
            polyline: {
                positions: positions,
                width: width,
                material: new Cesium.PolylineGlowMaterialProperty({
                    glowPower: glowPower,
                    color: color
                })
            },
            show: isVisible,
            properties: {
                entityType: 'trajectory',
                icao24: data.icao24,
                callsign: data.callsign
            }
        };

        // Add point visualization if requested
        if (showPoints) {
            entityConfig.position = positions[0]; // Use first position as entity position
            entityConfig.point = {
                pixelSize: pointSize,
                color: color,
                outlineColor: Cesium.Color.WHITE,
                outlineWidth: 1,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            };
            
            // Add points for each position
            positions.forEach((position, index) => {
                this.trajectoryDataSource.entities.add({
                    position: position,
                    point: {
                        pixelSize: pointSize,
                        color: color,
                        outlineColor: Cesium.Color.WHITE.withAlpha(0.5),
                        outlineWidth: 1,
                        disableDepthTestDistance: Number.POSITIVE_INFINITY
                    },
                    show: isVisible,
                    properties: {
                        entityType: 'trajectory',
                        icao24: data.icao24,
                        callsign: data.callsign,
                        pointIndex: index
                    }
                });
            });
        }

        this.trajectoryDataSource.entities.add(entityConfig);

        // Add ground track visualization if requested
        if (showGroundTrack && positions.length > 0) {
            // Create ground positions (altitude = 0)
            const groundPositions = positions.map(pos => {
                const cartographic = Cesium.Cartographic.fromCartesian(pos);
                return Cesium.Cartesian3.fromRadians(
                    cartographic.longitude,
                    cartographic.latitude,
                    0 // Ground level
                );
            });

            // Add ground track polyline
            this.trajectoryDataSource.entities.add({
                polyline: {
                    positions: groundPositions,
                    width: width,
                    material: color.withAlpha(groundTrackOpacity * 2) // Slightly more visible than wall
                },
                show: isVisible,
                properties: {
                    icao24: data.icao24,
                    callsign: data.callsign,
                    type: 'groundTrack'
                }
            });

            // Create vertical wall connecting trajectory to ground track
            // We'll create a wall using the original positions
            const minimumHeights = new Array(positions.length).fill(0);
            const maximumHeights = positions.map(pos => {
                const cartographic = Cesium.Cartographic.fromCartesian(pos);
                return cartographic.height;
            });

            this.trajectoryDataSource.entities.add({
                wall: {
                    positions: positions,
                    minimumHeights: minimumHeights,
                    maximumHeights: maximumHeights,
                    material: color.withAlpha(groundTrackOpacity)
                },
                show: isVisible,
                properties: {
                    icao24: data.icao24,
                    callsign: data.callsign,
                    type: 'groundTrackWall'
                }
            });
        }
    }

    handlePositionUpdate(data) {
        const { icao24, latitude, longitude, altitude, geoaltitude, callsign, track, groundspeed } = data;

        // Convert altitude from feet to meters and apply height scale (Cesium expects meters)
        const altitudeMeters = (altitude || geoaltitude || 0) * 0.3048 * this.heightScale;

        // Get or create aircraft entity
        let aircraft = this.aircraft.get(icao24);

        if (!aircraft) {
            aircraft = this.aircraftDataSource.entities.add({
                position: Cesium.Cartesian3.fromDegrees(longitude, latitude, altitudeMeters),
                point: {
                    pixelSize: 10,
                    color: Cesium.Color.RED
                },
                label: {
                    text: callsign || icao24,
                    font: '14px sans-serif',
                    fillColor: Cesium.Color.WHITE,
                    outlineColor: Cesium.Color.BLACK,
                    outlineWidth: 2,
                    style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                    verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                    pixelOffset: new Cesium.Cartesian2(0, -12),
                    show: this.elements.showLabels.checked
                },
                path: this.elements.showTrails.checked ? {
                    resolution: 1,
                    material: new Cesium.PolylineGlowMaterialProperty({
                        glowPower: 0.1,
                        color: Cesium.Color.RED.withAlpha(0.9)
                    }),
                    width: 3,
                    leadTime: 0,
                    trailTime: 60
                } : undefined,
                properties: {
                    icao24,
                    callsign,
                    groundspeed,
                    track
                }
            });

            this.aircraft.set(icao24, aircraft);
        } else {
            // Update position
            aircraft.position = Cesium.Cartesian3.fromDegrees(longitude, latitude, altitudeMeters);
            
            // Update label
            if (aircraft.label) {
                aircraft.label.text = callsign || icao24;
                aircraft.label.show = this.elements.showLabels.checked;
            }
        }

        this.elements.activeAircraft.textContent = this.aircraft.size;
    }

    handleError(data) {
        console.error('Server error:', data.message);
        alert(`Error: ${data.message}`);
    }

    loadTrajectory() {
        const file = this.elements.trajectoryFiles.value;
        if (!file) {
            alert('Please select a trajectory file');
            return;
        }

        // Get selected visualization mode
        const vizMode = document.querySelector('input[name="vizMode"]:checked').value;

        console.log('Loading trajectory:', file, 'Mode:', vizMode);
        this.currentTrajectoryFile = file;
        
        // Clear existing data
        this.trajectoryDataSource.entities.removeAll();
        this.trajectories.clear();

        // Request trajectory data
        this.ws.send('load_trajectory', { 
            file_path: file,
            mode: vizMode
        });
    }

    startPlayback() {
        if (!this.currentTrajectoryFile) {
            alert('Please load a trajectory first');
            return;
        }

        const speed = parseFloat(this.elements.playbackSpeed.value);
        console.log('Starting playback at', speed, 'x speed');

        this.isPlaying = true;
        this.elements.playBtn.disabled = true;
        this.elements.stopBtn.disabled = false;

        // Clear aircraft
        this.aircraftDataSource.entities.removeAll();
        this.aircraft.clear();

        this.ws.send('start_playback', {
            file_path: this.currentTrajectoryFile,
            speed: speed
        });
    }

    stopPlayback() {
        console.log('Stopping playback');
        this.isPlaying = false;
        this.elements.playBtn.disabled = false;
        this.elements.stopBtn.disabled = true;

        this.ws.send('stop_playback');
    }

    setupEntitySelection() {
        const handler = new Cesium.ScreenSpaceEventHandler(this.viewer.scene.canvas);
        
        // Hover handler - shows info tooltip near cursor
        handler.setInputAction((movement) => {
            const pickedObject = this.viewer.scene.pick(movement.endPosition);

            if (Cesium.defined(pickedObject) && Cesium.defined(pickedObject.id)) {
                const entity = pickedObject.id;
                this.showEntityInfo(entity, movement.endPosition);
            } else {
                this.hideEntityInfo();
            }
        }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
        
        // Click handler - selects and highlights entities
        handler.setInputAction((movement) => {
            const pickedObject = this.viewer.scene.pick(movement.position);

            if (Cesium.defined(pickedObject) && Cesium.defined(pickedObject.id)) {
                const entity = pickedObject.id;
                this.handleEntityClick(entity);
            } else {
                // Clicked on empty space - deselect
                this.clearEntitySelection();
            }
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    }
    
    /**
     * Extensible click handler system
     * Add new handlers here for different entity types
     */
    handleEntityClick(entity) {
        const properties = entity.properties;
        if (!properties) return;
        
        // Determine entity type
        const entityType = properties.entityType?._value || this.detectEntityType(entity, properties);
        
        console.log(`Clicked on ${entityType}:`, entity);
        
        // Clear previous selection
        this.clearEntitySelection();
        
        // Route to type-specific click handler
        switch(entityType) {
            case 'trajectory':
                this.handleTrajectoryClick(entity);
                break;
            case 'airspace':
                this.handleAirspaceClick(entity);
                break;
            case 'aircraft':
                this.handleAircraftClick(entity);
                break;
            default:
                console.log('No specific handler for entity type:', entityType);
        }
    }
    
    /**
     * Handle click on trajectory polyline
     */
    handleTrajectoryClick(entity) {
        if (!entity.polyline) return;
        
        // Store original material
        this.selectedEntity = entity;
        this.originalEntityMaterial = entity.polyline.material;
        
        // Get current color or use default yellow
        let highlightColor = Cesium.Color.YELLOW;
        
        // Highlight with yellow glow
        entity.polyline.material = new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.3,
            color: highlightColor
        });
        
        // Also increase width slightly for emphasis
        const currentWidth = entity.polyline.width?._value || this.trackWidth;
        entity.polyline.width = currentWidth * 1.5;
        
        console.log(`Highlighted trajectory: ${entity.properties.callsign?._value || entity.properties.icao24?._value}`);
    }
    
    /**
     * Handle click on airspace (extensible for future features)
     */
    handleAirspaceClick(entity) {
        console.log('Airspace clicked:', entity.properties.name?._value);
        // Future: Could highlight airspace boundary, show detailed info panel, etc.
    }
    
    /**
     * Handle click on aircraft (extensible for future features)
     */
    handleAircraftClick(entity) {
        console.log('Aircraft clicked:', entity.properties.callsign?._value);
        // Future: Could highlight aircraft, follow camera, show flight path, etc.
    }
    
    /**
     * Clear current entity selection and restore original appearance
     */
    clearEntitySelection() {
        if (this.selectedEntity) {
            // Restore original material and width
            if (this.selectedEntity.polyline) {
                if (this.originalEntityMaterial) {
                    this.selectedEntity.polyline.material = this.originalEntityMaterial;
                }
                // Restore original width
                const callsign = this.selectedEntity.properties.callsign?._value || 
                               this.selectedEntity.properties.icao24?._value;
                this.selectedEntity.polyline.width = this.trackWidth;
            }
            
            console.log('Cleared selection');
            this.selectedEntity = null;
            this.originalEntityMaterial = null;
        }
    }

    /**
     * Extensible info formatter system
     * Add new formatters here for different entity types
     */
    getEntityInfoHTML(entity) {
        const properties = entity.properties;
        if (!properties) return null;
        
        // Determine entity type and use appropriate formatter
        const entityType = properties.entityType?._value || this.detectEntityType(entity, properties);
        
        switch(entityType) {
            case 'airspace':
                return this.formatAirspaceInfo(entity, properties);
            case 'trajectory':
                return this.formatTrajectoryInfo(entity, properties);
            case 'aircraft':
                return this.formatAircraftInfo(entity, properties);
            default:
                return this.formatGenericInfo(entity, properties);
        }
    }
    
    /**
     * Detect entity type from entity structure
     */
    detectEntityType(entity, properties) {
        if (entity.polygon) return 'airspace';

        if (entity.polyline && properties.icao24) return 'trajectory';
        if (entity.billboard || entity.model) return 'aircraft';
        return 'unknown';
    }
    
    /**
     * Format airspace information
     */
    formatAirspaceInfo(entity, properties) {
        const name = properties.name?._value || entity.name || 'Unknown Airspace';
        const type = properties.type?._value || 'N/A';
        const icaoClass = properties.icaoClass?._value || '';
        const category = icaoClass ? `${type} (${icaoClass})` : type;
        
        // Get altitude limits
        const lowerLimit = properties.lowerLimit?._value || {};
        const upperLimit = properties.upperLimit?._value || {};
        
        const lowerValue = lowerLimit.value || 0;
        const lowerUnit = this.getAltitudeUnitString(lowerLimit.unit);
        const lowerRef = this.getReferenceString(lowerLimit.referenceDatum);
        
        const upperValue = upperLimit.value || 0;
        const upperUnit = this.getAltitudeUnitString(upperLimit.unit);
        const upperRef = this.getReferenceString(upperLimit.referenceDatum);
        
        return `
            <h4>✈️ ${name}</h4>
            <div class="info-row">
                <span class="info-label">Category</span>
                <span class="info-value">${category}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Lower Limit</span>
                <span class="info-value">${lowerValue} ${lowerUnit} ${lowerRef}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Upper Limit</span>
                <span class="info-value">${upperValue} ${upperUnit} ${upperRef}</span>
            </div>
        `;
    }
    
    /**
     * Format trajectory information
     * Shows callsign and point-specific data if available
     */
    formatTrajectoryInfo(entity, properties) {
        const callsign = properties.callsign?._value || properties.icao24?._value || 'Unknown';
        const icao24 = properties.icao24?._value || 'N/A';
        
        // Try to get position data if this is a point on the trajectory
        const pointIndex = properties.pointIndex?._value;
        let positionInfo = '';
        
        if (pointIndex !== undefined && this.trajectories.has(icao24)) {
            const positions = this.trajectories.get(icao24);
            if (positions[pointIndex]) {
                const pos = positions[pointIndex];
                const altitude = pos.altitude || pos.geoaltitude || 0;
                const lat = pos.latitude.toFixed(5);
                const lon = pos.longitude.toFixed(5);
                
                positionInfo = `
                    <div class="info-row">
                        <span class="info-label">Altitude</span>
                        <span class="info-value">${altitude.toFixed(0)} ft</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Latitude</span>
                        <span class="info-value">${lat}°</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Longitude</span>
                        <span class="info-value">${lon}°</span>
                    </div>
                `;
            }
        } else if (entity.polyline) {
            // This is the polyline itself, show general info
            const trajData = this.trajectories.get(icao24);
            if (trajData && trajData.length > 0) {
                const avgAlt = trajData.reduce((sum, p) => sum + (p.altitude || p.geoaltitude || 0), 0) / trajData.length;
                positionInfo = `
                    <div class="info-row">
                        <span class="info-label">Points</span>
                        <span class="info-value">${trajData.length}</span>
                    </div>
                    <div class="info-row">
                        <span class="info-label">Avg Altitude</span>
                        <span class="info-value">${avgAlt.toFixed(0)} ft</span>
                    </div>
                `;
            }
        }
        
        return `
            <h4>🛩️ ${callsign}</h4>
            <div class="info-row">
                <span class="info-label">ICAO24</span>
                <span class="info-value">${icao24}</span>
            </div>
            ${positionInfo}
        `;
    }
    
    /**
     * Format aircraft (real-time position) information
     */
    formatAircraftInfo(entity, properties) {
        const callsign = properties.callsign?._value || 'Unknown';
        const icao24 = properties.icao24?._value || 'N/A';
        const altitude = properties.altitude?._value || 0;
        
        return `
            <h4>✈️ ${callsign}</h4>
            <div class="info-row">
                <span class="info-label">ICAO24</span>
                <span class="info-value">${icao24}</span>
            </div>
            <div class="info-row">
                <span class="info-label">Altitude</span>
                <span class="info-value">${altitude} ft</span>
            </div>
        `;
    }
    
    /**
     * Generic fallback formatter
     */
    formatGenericInfo(entity, properties) {
        const name = properties.name?._value || entity.name || 'Unknown';
        let html = `<h4>${name}</h4>`;
        
        // Display available properties
        const propertyNames = properties.propertyNames || [];
        propertyNames.forEach(name => {
            const value = properties[name]?._value;
            if (value !== undefined && value !== null && name !== 'entityType') {
                html += `
                    <div class="info-row">
                        <span class="info-label">${name}</span>
                        <span class="info-value">${value}</span>
                    </div>
                `;
            }
        });
        
        return html;
    }
    
    /**
     * Helper: Get altitude unit string
     */
    getAltitudeUnitString(unit) {
        switch(unit) {

            case 0:
            case 1:
                return 'ft';
            case 6:
                return 'FL';
            default:
                return 'm';
        }
    }
    
    /**
     * Helper: Get reference datum string
     */
    getReferenceString(referenceDatum) {
        switch(referenceDatum) {
            case 0:
                return 'MSL';
            case 1:
                return 'GND';
            case 2:
                return 'STD';
            default:
                return '';
        }
    }

    showEntityInfo(entity, screenPosition) {
        const html = this.getEntityInfoHTML(entity);
        
        if (!html) {
            this.hideEntityInfo();
            return;
        }

        this.elements.infoContent.innerHTML = html;
        
        // Position the info panel near the cursor with offset
        const offset = 15;
        this.elements.infoPanel.style.left = (screenPosition.x + offset) + 'px';
        this.elements.infoPanel.style.top = (screenPosition.y + offset) + 'px';
        
        this.elements.infoPanel.classList.add('visible');
    }

    hideEntityInfo() {
        this.elements.infoPanel.classList.remove('visible');
    }

    updateFPS() {
        setInterval(() => {
            const fps = Math.round(1000 / this.viewer.scene.frameState.time);
            this.elements.fps.textContent = isFinite(fps) ? fps : 60;
        }, 1000);
    }

    // KML Layer Management
    async loadConfiguredKmlLayers(layers) {
        console.log('Loading configured KML layers:', layers);
        
        for (const layer of layers) {
            try {
                if (layer.url) {
                    // Load from URL
                    await this.loadKmlFromUrl(layer.url, layer.name, false);
                } else if (layer.file) {
                    // Load from local file (served by backend)
                    const url = `/api/kml/${layer.file}`;
                    await this.loadKmlFromUrl(url, layer.name, false);
                }
            } catch (error) {
                console.error(`Failed to load KML layer:`, layer, error);
            }
        }
        
        // Update UI after all layers loaded
        this.updateKmlLayerList();
    }
    
    async loadKmlFromUrl(url, customName = null, zoomToLayer = true) {
        try {
            const layerId = `kml-${++this.kmlLayerCounter}`;
            
            // Load KML data source
            const dataSource = await Cesium.KmlDataSource.load(url, {
                camera: this.viewer.camera,
                canvas: this.viewer.canvas,
                clampToGround: true
            });
            
            // Add to viewer
            await this.viewer.dataSources.add(dataSource);
            
            // Get name: use custom name, then data source name, then extract from URL
            const name = customName || dataSource.name || this.extractNameFromUrl(url);
            
            // Store layer info
            this.kmlLayers.set(layerId, {
                dataSource: dataSource,
                name: name,
                source: url,
                visible: true
            });
            
            // Update UI
            this.updateKmlLayerList();
            
            // Zoom to layer if requested
            if (zoomToLayer) {
                this.viewer.flyTo(dataSource);
            }
            
            console.log(`Loaded KML layer: ${name}`);
        } catch (error) {
            console.error('Error loading KML from URL:', error);
            alert(`Failed to load KML: ${error.message}`);
        }
    }
    
    async loadKmlFromFile(file) {
        try {
            const layerId = `kml-${++this.kmlLayerCounter}`;
            
            // Read file as blob
            const blob = await file.arrayBuffer();
            const blobUrl = URL.createObjectURL(new Blob([blob]));
            
            // Load KML data source
            const dataSource = await Cesium.KmlDataSource.load(blobUrl, {
                camera: this.viewer.camera,
                canvas: this.viewer.canvas,
                clampToGround: true
            });
            
            // Add to viewer
            await this.viewer.dataSources.add(dataSource);
            
            // Get name from data source or filename
            const name = dataSource.name || file.name.replace(/\.(kml|kmz)$/i, '');
            
            // Store layer info
            this.kmlLayers.set(layerId, {
                dataSource: dataSource,
                name: name,
                source: file.name,
                visible: true
            });
            
            // Update UI
            this.updateKmlLayerList();
            
            // Zoom to layer
            this.viewer.flyTo(dataSource);
            
            // Clean up blob URL
            URL.revokeObjectURL(blobUrl);
            
            console.log(`Loaded KML layer from file: ${name}`);
        } catch (error) {
            console.error('Error loading KML from file:', error);
            alert(`Failed to load KML file: ${error.message}`);
        }
    }
    
    extractNameFromUrl(url) {
        try {
            const urlObj = new URL(url);
            const pathname = urlObj.pathname;
            const filename = pathname.substring(pathname.lastIndexOf('/') + 1);
            return filename.replace(/\.(kml|kmz)$/i, '') || 'KML Layer';
        } catch {
            return 'KML Layer';
        }
    }
    
    toggleKmlLayer(layerId, visible) {
        const layer = this.kmlLayers.get(layerId);
        if (!layer) return;
        
        layer.dataSource.show = visible;
        layer.visible = visible;
        this.updateKmlLayerList();
    }
    
    removeKmlLayer(layerId) {
        const layer = this.kmlLayers.get(layerId);
        if (!layer) return;
        
        // Remove from viewer
        this.viewer.dataSources.remove(layer.dataSource);
        
        // Remove from map
        this.kmlLayers.delete(layerId);
        
        // Update UI
        this.updateKmlLayerList();
        
        console.log(`Removed KML layer: ${layer.name}`);
    }
    
    zoomToKmlLayer(layerId) {
        const layer = this.kmlLayers.get(layerId);
        if (!layer) return;
        
        this.viewer.flyTo(layer.dataSource);
    }
    
    updateKmlLayerList() {
        const list = this.elements.kmlLayerList;
        if (!list) return;
        
        // Update count
        this.elements.kmlLayerCount.textContent = this.kmlLayers.size;
        
        // Clear list
        list.innerHTML = '';
        
        if (this.kmlLayers.size === 0) {
            list.innerHTML = '<div class="empty-state">No KML layers loaded</div>';
            return;
        }
        
        // Add each layer
        this.kmlLayers.forEach((layer, layerId) => {
            const item = document.createElement('div');
            item.className = 'kml-layer-item';
            
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = layer.visible;
            checkbox.addEventListener('change', (e) => {
                this.toggleKmlLayer(layerId, e.target.checked);
            });
            
            const info = document.createElement('div');
            info.className = 'layer-info';
            
            const name = document.createElement('div');
            name.className = 'layer-name';
            name.textContent = layer.name;
            name.title = layer.name;
            
            const source = document.createElement('div');
            source.className = 'layer-source';
            source.textContent = layer.source;
            source.title = layer.source;
            
            info.appendChild(name);
            info.appendChild(source);
            
            const actions = document.createElement('div');
            actions.className = 'layer-actions';
            
            const zoomBtn = document.createElement('button');
            zoomBtn.className = 'btn-icon';
            zoomBtn.textContent = '🔍';
            zoomBtn.title = 'Zoom to layer';
            zoomBtn.addEventListener('click', () => this.zoomToKmlLayer(layerId));
            
            const removeBtn = document.createElement('button');
            removeBtn.className = 'btn-icon btn-remove';
            removeBtn.textContent = '🗑';
            removeBtn.title = 'Remove layer';
            removeBtn.addEventListener('click', () => {
                if (confirm(`Remove layer "${layer.name}"?`)) {
                    this.removeKmlLayer(layerId);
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
}

// Initialize application when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    const app = new AirspaceVisualizer();
    app.initialize();
    
    // Make app globally accessible for debugging
    window.airspaceViz = app;
});
