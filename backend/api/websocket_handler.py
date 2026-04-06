"""
WebSocket handlers for real-time communication.
"""

from __future__ import annotations

import logging
import asyncio
import json
import pandas as pd
from typing import Optional, Dict, Any
from fastapi import WebSocket, WebSocketDisconnect
from pathlib import Path

from backend.api.websocket_manager import ConnectionManager
from backend.data.trajectory_loader import TrajectoryLoader
from backend.models import ClientCommand, WebSocketMessage, AircraftPosition

logger = logging.getLogger(__name__)


class WebSocketHandler:
    """Handles WebSocket message processing."""

    def __init__(
        self,
        connection_manager: ConnectionManager,
        data_loader: Any,
        trajectory_loader: TrajectoryLoader,
        config: Dict[str, Any]
    ) -> None:
        """
        Initialize WebSocket handler.

        Args:
            connection_manager: Connection manager instance
            data_loader: Data loader instance (OpenAIPLoader or AixmLoader)
            trajectory_loader: Trajectory data loader instance
            config: Application configuration
        """
        self.manager = connection_manager
        self.data_loader = data_loader
        self.trajectory_loader = trajectory_loader
        self.config = config
        self.active_playbacks: Dict[str, asyncio.Task] = {}
    
    async def handle_connection(self, websocket: WebSocket, client_id: str) -> None:
        """
        Handle a WebSocket connection lifecycle.
        
        Args:
            websocket: WebSocket connection
            client_id: Unique client identifier
        """
        await self.manager.connect(websocket, client_id)
        
        try:
            # Send initial data
            await self.send_initial_data(client_id)
            
            # Message loop
            while True:
                data = await websocket.receive_text()
                await self.process_message(data, client_id)
                
        except WebSocketDisconnect:
            logger.info(f"Client {client_id} disconnected")
        except Exception as e:
            logger.error(f"Error in WebSocket handler for {client_id}: {e}")
        finally:
            # Cleanup
            if client_id in self.active_playbacks:
                self.active_playbacks[client_id].cancel()
                del self.active_playbacks[client_id]
            
            self.manager.disconnect(client_id)
    
    async def send_initial_data(self, client_id: str) -> None:
        """
        Send initial data to newly connected client.
        
        Args:
            client_id: Client identifier
        """
        try:
            # Determine data source
            data_source = self.config.get('data_source', 'openaip')

            # Send configuration
            config_data = {
                "cesium_token": self.config.get('cesium', {}).get('token', ''),
                "dark_mode": self.config.get('cesium', {}).get('dark_mode', False),
                "default_camera": self.config.get('visualization', {}).get('default_camera', {}),
                "visualization_settings": self.config.get('visualization', {}),
                "airspace_name_filter": self.config.get('openaip', {}).get('airspace_name_filter', []),
                "kml_layers": self.config.get('kml_layers', {}).get('layers', []),
                "data_source": data_source,
            }
            # Include airports with procedures if using AIXM
            if data_source == 'aixm' and hasattr(self.data_loader, 'get_airports_with_procedures'):
                config_data["airports_with_procedures"] = self.data_loader.get_airports_with_procedures()

            config_msg = WebSocketMessage(type="config", data=config_data)
            await self.manager.send_personal_message(config_msg.model_dump(), client_id)

            # Load and send airspace data
            countries = self.config.get('openaip', {}).get('countries', ['de'])
            airspace_data = self.data_loader.load_all(countries)
            
            for data_type, data in airspace_data.items():
                msg = WebSocketMessage(
                    type=f"airspace_{data_type}",
                    data=data.model_dump()
                )
                await self.manager.send_personal_message(msg.model_dump(), client_id)
            
            logger.info(f"Sent initial data to client {client_id}")
            
        except Exception as e:
            logger.error(f"Error sending initial data to {client_id}: {e}")
    
    async def process_message(self, message: str, client_id: str) -> None:
        """
        Process incoming message from client.
        
        Args:
            message: JSON message string
            client_id: Client identifier
        """
        try:
            data = json.loads(message)
            command = ClientCommand(**data)
            
            logger.debug(f"Received command from {client_id}: {command.command}")
            
            # Route command to appropriate handler
            handler_method = f"handle_{command.command}"
            if hasattr(self, handler_method):
                handler = getattr(self, handler_method)
                await handler(command.params, client_id)
            else:
                logger.warning(f"Unknown command: {command.command}")
                await self.send_error(client_id, f"Unknown command: {command.command}")
        
        except json.JSONDecodeError as e:
            logger.error(f"Invalid JSON from {client_id}: {e}")
            await self.send_error(client_id, "Invalid JSON format")
        except Exception as e:
            logger.error(f"Error processing message from {client_id}: {e}")
            await self.send_error(client_id, str(e))
    
    async def handle_load_trajectory(self, params: Dict[str, Any], client_id: str) -> None:
        """
        Handle load_trajectory command.
        
        Args:
            params: Command parameters (file_path, mode, start_time, end_time, etc.)
            client_id: Client identifier
        """
        try:
            file_path = params.get('file_path')
            if not file_path:
                await self.send_error(client_id, "Missing file_path parameter")
                return
            
            mode = params.get('mode', 'playback')  # 'playback' or 'timerange'
            
            # Load trajectory data
            df = self.trajectory_loader.load_parquet(file_path)
            
            # Ensure timestamp column is numeric for all operations
            if df['timestamp'].dtype == 'object':
                df = df.copy()
                df['timestamp'] = pd.to_numeric(df['timestamp'], errors='coerce')
            
            # Calculate time range for metadata
            # Convert to Unix timestamp (handle both Timestamp and numeric types)
            min_ts = df['timestamp'].min()
            max_ts = df['timestamp'].max()
            
            # Convert to float Unix timestamp if it's a Timestamp object
            min_timestamp = min_ts.timestamp() if hasattr(min_ts, 'timestamp') else float(min_ts)
            max_timestamp = max_ts.timestamp() if hasattr(max_ts, 'timestamp') else float(max_ts)
            
            time_range = {
                'min': min_timestamp,
                'max': max_timestamp
            }
            
            # Filter by time range if in timerange mode
            if mode == 'timerange':
                start_time = params.get('start_time')
                end_time = params.get('end_time')
                
                if start_time is None or end_time is None:
                    await self.send_error(client_id, "Missing start_time or end_time for timerange mode")
                    return
                
                df = self.trajectory_loader.filter_by_time_range(df, float(start_time), float(end_time))
                logger.info(f"Filtered trajectory to time range [{start_time}, {end_time}]: {len(df)} points")
            
            trajectories = self.trajectory_loader.get_trajectories_by_aircraft(df)
            
            # Send trajectory metadata
            metadata_msg = WebSocketMessage(
                type="trajectory_metadata",
                data={
                    "file": str(file_path),
                    "mode": mode,
                    "aircraft_count": len(trajectories),
                    "aircraft_ids": list(trajectories.keys()),
                    "total_points": len(df),
                    "time_range": time_range
                }
            )
            await self.manager.send_personal_message(metadata_msg.model_dump(), client_id)
            
            # Send trajectory data
            for icao24, trajectory in trajectories.items():
                traj_msg = WebSocketMessage(
                    type="trajectory_data",
                    data=trajectory.model_dump()
                )
                await self.manager.send_personal_message(traj_msg.model_dump(), client_id)
            
            logger.info(f"Sent {len(trajectories)} trajectories to client {client_id} (mode: {mode})")
            
        except Exception as e:
            logger.error(f"Error loading trajectory: {e}")
            await self.send_error(client_id, f"Error loading trajectory: {str(e)}")
    
    async def handle_get_trajectory_metadata(self, params: Dict[str, Any], client_id: str) -> None:
        """
        Handle get_trajectory_metadata command - loads only metadata without full trajectory data.
        
        Args:
            params: Command parameters (file_path)
            client_id: Client identifier
        """
        try:
            file_path = params.get('file_path')
            if not file_path:
                await self.send_error(client_id, "Missing file_path parameter")
                return
            
            # Load trajectory data to get metadata
            df = self.trajectory_loader.load_parquet(file_path)
            
            # Ensure timestamp column is numeric
            if df['timestamp'].dtype == 'object':
                df['timestamp'] = pd.to_numeric(df['timestamp'], errors='coerce')
            
            # Calculate time range for metadata
            # Convert to Unix timestamp (handle both Timestamp and numeric types)
            min_ts = df['timestamp'].min()
            max_ts = df['timestamp'].max()
            
            # Convert to float Unix timestamp if it's a Timestamp object
            min_timestamp = min_ts.timestamp() if hasattr(min_ts, 'timestamp') else float(min_ts)
            max_timestamp = max_ts.timestamp() if hasattr(max_ts, 'timestamp') else float(max_ts)
            
            time_range = {
                'min': min_timestamp,
                'max': max_timestamp
            }
            
            # Send trajectory metadata only (no trajectory data)
            metadata_msg = WebSocketMessage(
                type="trajectory_metadata",
                data={
                    "file": str(file_path),
                    "aircraft_count": int(df['icao24'].nunique()),
                    "total_points": len(df),
                    "time_range": time_range
                }
            )
            await self.manager.send_personal_message(metadata_msg.model_dump(), client_id)
            
            logger.info(f"Sent trajectory metadata to client {client_id}")
            
        except Exception as e:
            logger.error(f"Error loading trajectory metadata: {e}")
            await self.send_error(client_id, f"Error loading trajectory metadata: {str(e)}")
    
    async def handle_start_playback(self, params: Dict[str, Any], client_id: str) -> None:
        """
        Handle start_playback command for trajectory animation.
        
        Args:
            params: Command parameters (file_path, speed, etc.)
            client_id: Client identifier
        """
        try:
            file_path = params.get('file_path')
            speed = params.get('speed', 1.0)
            
            if not file_path:
                await self.send_error(client_id, "Missing file_path parameter")
                return
            
            # Cancel existing playback if any
            if client_id in self.active_playbacks:
                self.active_playbacks[client_id].cancel()
            
            # Start new playback task
            task = asyncio.create_task(
                self.playback_trajectory(file_path, speed, client_id)
            )
            self.active_playbacks[client_id] = task
            
        except Exception as e:
            logger.error(f"Error starting playback: {e}")
            await self.send_error(client_id, f"Error starting playback: {str(e)}")
    
    async def playback_trajectory(self, file_path: str, speed: float, client_id: str) -> None:
        """
        Stream trajectory positions over time.
        
        Args:
            file_path: Path to parquet file
            speed: Playback speed multiplier
            client_id: Client identifier
        """
        try:
            df = self.trajectory_loader.load_parquet(file_path)
            df = df.sort_values('timestamp')
            
            start_time = df['timestamp'].min()
            current_sim_time = start_time
            real_start_time = asyncio.get_event_loop().time()
            
            for _, row in df.iterrows():
                # Calculate when to send this position
                # Convert timestamps to float (seconds since epoch)
                if hasattr(row['timestamp'], 'timestamp'):
                    current_timestamp = row['timestamp'].timestamp()
                else:
                    current_timestamp = float(row['timestamp'])
                
                if hasattr(start_time, 'timestamp'):
                    start_timestamp = start_time.timestamp()
                else:
                    start_timestamp = float(start_time)
                
                sim_elapsed = current_timestamp - start_timestamp
                real_elapsed = asyncio.get_event_loop().time() - real_start_time
                
                wait_time = (sim_elapsed / speed) - real_elapsed
                
                if wait_time > 0:
                    await asyncio.sleep(wait_time)
                
                # Send position update
                position = AircraftPosition(**row.to_dict())
                msg = WebSocketMessage(
                    type="position_update",
                    data=position.model_dump()
                )
                await self.manager.send_personal_message(msg.model_dump(), client_id)
            
            # Send playback complete
            complete_msg = WebSocketMessage(
                type="playback_complete",
                data={"file": str(file_path)}
            )
            await self.manager.send_personal_message(complete_msg.model_dump(), client_id)
            
        except asyncio.CancelledError:
            logger.info(f"Playback cancelled for client {client_id}")
        except Exception as e:
            logger.error(f"Error during playback: {e}")
            await self.send_error(client_id, f"Playback error: {str(e)}")
    
    async def handle_stop_playback(self, params: Dict[str, Any], client_id: str) -> None:
        """
        Handle stop_playback command.
        
        Args:
            params: Command parameters
            client_id: Client identifier
        """
        if client_id in self.active_playbacks:
            self.active_playbacks[client_id].cancel()
            del self.active_playbacks[client_id]
            
            msg = WebSocketMessage(
                type="playback_stopped",
                data={}
            )
            await self.manager.send_personal_message(msg.model_dump(), client_id)
    
    async def handle_send_position(self, params: Dict[str, Any], client_id: str) -> None:
        """
        Handle send_position command for sending individual positions.
        
        Args:
            params: Position data
            client_id: Client identifier
        """
        try:
            position = AircraftPosition(**params)
            
            # Broadcast to all clients
            msg = WebSocketMessage(
                type="position_update",
                data=position.model_dump()
            )
            await self.manager.broadcast(msg.model_dump())
            
        except Exception as e:
            logger.error(f"Error sending position: {e}")
            await self.send_error(client_id, f"Error sending position: {str(e)}")
    
    async def handle_list_trajectories(self, params: Dict[str, Any], client_id: str) -> None:
        """
        Handle list_trajectories command.
        
        Args:
            params: Command parameters
            client_id: Client identifier
        """
        try:
            files = self.trajectory_loader.list_available_files()
            
            msg = WebSocketMessage(
                type="trajectory_list",
                data={
                    "files": [str(f.name) for f in files],
                    "count": len(files)
                }
            )
            await self.manager.send_personal_message(msg.model_dump(), client_id)
            
        except Exception as e:
            logger.error(f"Error listing trajectories: {e}")
            await self.send_error(client_id, f"Error listing trajectories: {str(e)}")
    
    async def handle_get_procedures(self, params: Dict[str, Any], client_id: str) -> None:
        """Handle get_procedures command. Sends procedures for a given airport."""
        try:
            airport_icao = params.get('airport_icao')
            if not airport_icao:
                await self.send_error(client_id, "Missing airport_icao parameter")
                return

            if not hasattr(self.data_loader, 'get_procedures_for_airport'):
                await self.send_error(client_id, "Procedures not available with current data source")
                return

            procedures = self.data_loader.get_procedures_for_airport(airport_icao)
            msg = WebSocketMessage(
                type="procedures",
                data={"airport_icao": airport_icao, "procedures": procedures}
            )
            await self.manager.send_personal_message(msg.model_dump(), client_id)

        except Exception as e:
            logger.error(f"Error getting procedures: {e}")
            await self.send_error(client_id, f"Error getting procedures: {str(e)}")

    async def handle_get_runways(self, params: Dict[str, Any], client_id: str) -> None:
        """Handle get_runways command. Sends runways for a given airport."""
        try:
            airport_icao = params.get('airport_icao')
            if not airport_icao:
                await self.send_error(client_id, "Missing airport_icao parameter")
                return

            if not hasattr(self.data_loader, 'get_runways_for_airport'):
                await self.send_error(client_id, "Runway data not available with current data source")
                return

            runways = self.data_loader.get_runways_for_airport(airport_icao)
            msg = WebSocketMessage(
                type="runways",
                data={"airport_icao": airport_icao, "runways": runways}
            )
            await self.manager.send_personal_message(msg.model_dump(), client_id)

        except Exception as e:
            logger.error(f"Error getting runways: {e}")
            await self.send_error(client_id, f"Error getting runways: {str(e)}")

    async def send_error(self, client_id: str, error_message: str) -> None:
        """
        Send error message to client.
        
        Args:
            client_id: Client identifier
            error_message: Error description
        """
        msg = WebSocketMessage(
            type="error",
            data={"message": error_message}
        )
        await self.manager.send_personal_message(msg.model_dump(), client_id)
