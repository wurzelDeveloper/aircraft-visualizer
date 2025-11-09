"""
WebSocket connection manager for handling multiple clients.
"""

from __future__ import annotations

import logging
from typing import Dict, Set, Optional
from fastapi import WebSocket
import json

logger = logging.getLogger(__name__)


class ConnectionManager:
    """Manages WebSocket connections."""
    
    def __init__(self) -> None:
        """Initialize connection manager."""
        self.active_connections: Dict[str, WebSocket] = {}
        self.client_subscriptions: Dict[str, Set[str]] = {}
    
    async def connect(self, websocket: WebSocket, client_id: str) -> None:
        """
        Accept and register a new WebSocket connection.
        
        Args:
            websocket: WebSocket connection
            client_id: Unique client identifier
        """
        await websocket.accept()
        self.active_connections[client_id] = websocket
        self.client_subscriptions[client_id] = set()
        logger.info(f"Client {client_id} connected. Total connections: {len(self.active_connections)}")
    
    def disconnect(self, client_id: str) -> None:
        """
        Remove a WebSocket connection.
        
        Args:
            client_id: Client identifier to disconnect
        """
        if client_id in self.active_connections:
            del self.active_connections[client_id]
        if client_id in self.client_subscriptions:
            del self.client_subscriptions[client_id]
        logger.info(f"Client {client_id} disconnected. Total connections: {len(self.active_connections)}")
    
    async def send_personal_message(self, message: dict, client_id: str) -> None:
        """
        Send a message to a specific client.
        
        Args:
            message: Message dictionary to send
            client_id: Target client identifier
        """
        if client_id in self.active_connections:
            websocket = self.active_connections[client_id]
            try:
                await websocket.send_json(message)
            except Exception as e:
                logger.error(f"Error sending message to {client_id}: {e}")
                self.disconnect(client_id)
    
    async def broadcast(self, message: dict, exclude: Optional[Set[str]] = None) -> None:
        """
        Send a message to all connected clients.
        
        Args:
            message: Message dictionary to broadcast
            exclude: Set of client IDs to exclude from broadcast
        """
        exclude = exclude or set()
        disconnected_clients: list[str] = []
        
        for client_id, websocket in self.active_connections.items():
            if client_id not in exclude:
                try:
                    await websocket.send_json(message)
                except Exception as e:
                    logger.error(f"Error broadcasting to {client_id}: {e}")
                    disconnected_clients.append(client_id)
        
        # Clean up disconnected clients
        for client_id in disconnected_clients:
            self.disconnect(client_id)
    
    def subscribe(self, client_id: str, topic: str) -> None:
        """
        Subscribe a client to a topic.
        
        Args:
            client_id: Client identifier
            topic: Topic name to subscribe to
        """
        if client_id in self.client_subscriptions:
            self.client_subscriptions[client_id].add(topic)
            logger.info(f"Client {client_id} subscribed to {topic}")
    
    def unsubscribe(self, client_id: str, topic: str) -> None:
        """
        Unsubscribe a client from a topic.
        
        Args:
            client_id: Client identifier
            topic: Topic name to unsubscribe from
        """
        if client_id in self.client_subscriptions:
            self.client_subscriptions[client_id].discard(topic)
            logger.info(f"Client {client_id} unsubscribed from {topic}")
    
    async def publish_to_topic(self, topic: str, message: dict) -> None:
        """
        Publish a message to all clients subscribed to a topic.
        
        Args:
            topic: Topic name
            message: Message dictionary to publish
        """
        disconnected_clients: list[str] = []
        
        for client_id, subscriptions in self.client_subscriptions.items():
            if topic in subscriptions:
                websocket = self.active_connections.get(client_id)
                if websocket:
                    try:
                        await websocket.send_json(message)
                    except Exception as e:
                        logger.error(f"Error publishing to {client_id}: {e}")
                        disconnected_clients.append(client_id)
        
        # Clean up disconnected clients
        for client_id in disconnected_clients:
            self.disconnect(client_id)
    
    def get_connection_count(self) -> int:
        """Get the number of active connections."""
        return len(self.active_connections)
