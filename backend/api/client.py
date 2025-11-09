"""
Python client for the Airspace Visualizer API.

This module provides a programmatic interface for sending data to the
visualization server from other Python scripts.

Example usage:

    from backend.api.client import AirspaceClient
    
    # Create client
    client = AirspaceClient("ws://localhost:8000/ws")
    
    # Wait for connection
    await client.connect()
    
    # Send position data
    await client.send_position(
        icao24="abc123",
        latitude=52.5,
        longitude=13.4,
        altitude=35000,
        callsign="DLH123"
    )
    
    # Load trajectory from file
    await client.load_trajectory("my_trajectory.parquet")
    
    # Disconnect
    await client.disconnect()
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Optional, Dict, Any, Callable, Union
import websockets
from websockets.client import WebSocketClientProtocol
import pandas as pd

logger = logging.getLogger(__name__)


class AirspaceClient:
    """Client for connecting to the Airspace Visualizer WebSocket API."""
    
    def __init__(self, url: str = "ws://localhost:8000/ws") -> None:
        """
        Initialize client.
        
        Args:
            url: WebSocket URL of the visualization server
        """
        self.url = url
        self.ws: Optional[WebSocketClientProtocol] = None
        self.connected = False
        self._receive_task: Optional[asyncio.Task[None]] = None
        self.message_handlers: Dict[str, Callable[[Any], Any]] = {}
    
    async def connect(self, timeout: float = 5.0) -> None:
        """
        Connect to the visualization server.
        
        Args:
            timeout: Connection timeout in seconds
        """
        try:
            logger.info(f"Connecting to {self.url}")
            self.ws = await asyncio.wait_for(
                websockets.connect(self.url),
                timeout=timeout
            )
            self.connected = True
            logger.info("Connected to visualization server")
            
            # Start receiving messages
            self._receive_task = asyncio.create_task(self._receive_loop())
            
        except asyncio.TimeoutError:
            logger.error(f"Connection timeout after {timeout}s")
            raise
        except Exception as e:
            logger.error(f"Connection failed: {e}")
            raise
    
    async def disconnect(self) -> None:
        """Disconnect from the server."""
        if self._receive_task:
            self._receive_task.cancel()
            try:
                await self._receive_task
            except asyncio.CancelledError:
                pass
        
        if self.ws:
            await self.ws.close()
            self.ws = None
            self.connected = False
            logger.info("Disconnected from server")
    
    async def _receive_loop(self) -> None:
        """Background task to receive messages from server."""
        try:
            while self.connected and self.ws:
                message = await self.ws.recv()
                await self._handle_message(message)
        except websockets.exceptions.ConnectionClosed:
            logger.info("Connection closed by server")
            self.connected = False
        except asyncio.CancelledError:
            pass
        except Exception as e:
            logger.error(f"Error in receive loop: {e}")
            self.connected = False
    
    async def _handle_message(self, message: str) -> None:
        """
        Handle incoming message from server.
        
        Args:
            message: JSON message string
        """
        try:
            data = json.loads(message)
            msg_type = data.get('type')
            
            # Call registered handler if exists
            if msg_type in self.message_handlers:
                handler = self.message_handlers[msg_type]
                if asyncio.iscoroutinefunction(handler):
                    await handler(data.get('data'))
                else:
                    handler(data.get('data'))
            
            logger.debug(f"Received {msg_type}: {data.get('data', {})}")
            
        except json.JSONDecodeError as e:
            logger.error(f"Failed to parse message: {e}")
    
    def on(self, message_type: str, handler: Callable[[Any], Any]) -> None:
        """
        Register a message handler.
        
        Args:
            message_type: Type of message to handle
            handler: Handler function (can be async)
        """
        self.message_handlers[message_type] = handler
    
    async def send_command(self, command: str, params: Optional[Dict[str, Any]] = None) -> None:
        """
        Send a command to the server.
        
        Args:
            command: Command name
            params: Command parameters
        """
        if not self.connected or not self.ws:
            raise RuntimeError("Not connected to server")
        
        message = {
            "command": command,
            "params": params or {}
        }
        
        await self.ws.send(json.dumps(message))
        logger.debug(f"Sent command: {command}")
    
    async def send_position(
        self,
        icao24: str,
        latitude: float,
        longitude: float,
        altitude: Optional[float] = None,
        timestamp: Optional[float] = None,
        callsign: Optional[str] = None,
        groundspeed: Optional[float] = None,
        track: Optional[float] = None,
        vertical_rate: Optional[float] = None,
        **kwargs: Any
    ) -> None:
        """
        Send an aircraft position update.
        
        Args:
            icao24: ICAO 24-bit aircraft address
            latitude: Latitude in degrees
            longitude: Longitude in degrees
            altitude: Altitude in feet (optional)
            timestamp: Unix timestamp (optional, defaults to now)
            callsign: Aircraft callsign (optional)
            groundspeed: Ground speed in knots (optional)
            track: Track angle in degrees (optional)
            vertical_rate: Vertical rate in ft/min (optional)
            **kwargs: Additional fields
        """
        import time
        
        params = {
            "icao24": icao24,
            "latitude": latitude,
            "longitude": longitude,
            "timestamp": timestamp or time.time(),
        }
        
        # Add optional fields
        if altitude is not None:
            params["altitude"] = altitude
        if callsign:
            params["callsign"] = callsign
        if groundspeed is not None:
            params["groundspeed"] = groundspeed
        if track is not None:
            params["track"] = track
        if vertical_rate is not None:
            params["vertical_rate"] = vertical_rate
        
        params.update(kwargs)
        
        await self.send_command("send_position", params)
    
    async def load_trajectory(self, file_path: str) -> None:
        """
        Load trajectory from parquet file.
        
        Args:
            file_path: Path to parquet file
        """
        await self.send_command("load_trajectory", {"file_path": file_path})
    
    async def start_playback(self, file_path: str, speed: float = 1.0) -> None:
        """
        Start trajectory playback.
        
        Args:
            file_path: Path to parquet file
            speed: Playback speed multiplier
        """
        await self.send_command("start_playback", {
            "file_path": file_path,
            "speed": speed
        })
    
    async def stop_playback(self) -> None:
        """Stop trajectory playback."""
        await self.send_command("stop_playback")
    
    async def list_trajectories(self) -> None:
        """Request list of available trajectory files."""
        await self.send_command("list_trajectories")
    
    async def send_trajectory_dataframe(self, df: pd.DataFrame, delay: float = 0.1) -> None:
        """
        Send trajectory data from a pandas DataFrame.
        
        Args:
            df: DataFrame with trajectory data
            delay: Delay between position updates in seconds
        """
        required_cols = ['icao24', 'latitude', 'longitude', 'timestamp']
        
        if not all(col in df.columns for col in required_cols):
            raise ValueError(f"DataFrame must contain columns: {required_cols}")
        
        # Sort by timestamp
        df = df.sort_values('timestamp')
        
        logger.info(f"Sending {len(df)} positions for {df['icao24'].nunique()} aircraft")
        
        for _, row in df.iterrows():
            position_data = row.to_dict()
            await self.send_position(**position_data)
            
            if delay > 0:
                await asyncio.sleep(delay)
    
    async def __aenter__(self) -> AirspaceClient:
        """Async context manager entry."""
        await self.connect()
        return self
    
    async def __aexit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        """Async context manager exit."""
        await self.disconnect()


# Synchronous wrapper for convenience
class SyncAirspaceClient:
    """Synchronous wrapper for AirspaceClient."""
    
    def __init__(self, url: str = "ws://localhost:8000/ws") -> None:
        """
        Initialize synchronous client.
        
        Args:
            url: WebSocket URL of the visualization server
        """
        self.client = AirspaceClient(url)
        self.loop: Optional[asyncio.AbstractEventLoop] = None
    
    def connect(self, timeout: float = 5.0) -> None:
        """Connect to server."""
        self.loop = asyncio.new_event_loop()
        asyncio.set_event_loop(self.loop)
        self.loop.run_until_complete(self.client.connect(timeout))
    
    def disconnect(self) -> None:
        """Disconnect from server."""
        if self.loop:
            self.loop.run_until_complete(self.client.disconnect())
            self.loop.close()
    
    def send_position(self, **kwargs: Any) -> None:
        """Send position (synchronous)."""
        if not self.loop:
            raise RuntimeError("Not connected")
        self.loop.run_until_complete(self.client.send_position(**kwargs))
    
    def load_trajectory(self, file_path: str) -> None:
        """Load trajectory (synchronous)."""
        if not self.loop:
            raise RuntimeError("Not connected")
        self.loop.run_until_complete(self.client.load_trajectory(file_path))
    
    def __enter__(self) -> SyncAirspaceClient:
        """Context manager entry."""
        self.connect()
        return self
    
    def __exit__(self, exc_type: Any, exc_val: Any, exc_tb: Any) -> None:
        """Context manager exit."""
        self.disconnect()


# Example usage
async def example_async() -> None:
    """Example async usage."""
    async with AirspaceClient() as client:
        # Send a position
        await client.send_position(
            icao24="abc123",
            latitude=52.5,
            longitude=13.4,
            altitude=35000,
            callsign="DLH123"
        )
        
        # Load trajectory
        await client.load_trajectory("trajectory.parquet")
        
        await asyncio.sleep(1)


def example_sync() -> None:
    """Example synchronous usage."""
    with SyncAirspaceClient() as client:
        # Send a position
        client.send_position(
            icao24="abc123",
            latitude=52.5,
            longitude=13.4,
            altitude=35000,
            callsign="DLH123"
        )


if __name__ == "__main__":
    # Run async example
    asyncio.run(example_async())
