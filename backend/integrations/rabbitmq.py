"""
RabbitMQ integration for live aircraft position streaming.
This module provides a bridge between RabbitMQ and the WebSocket server.
"""

from __future__ import annotations

import logging
import asyncio
import json
from typing import Optional, Callable, Any, Dict
import aio_pika
from aio_pika import Connection, Channel, Queue, IncomingMessage

logger = logging.getLogger(__name__)


class RabbitMQConsumer:
    """Consumes aircraft position data from RabbitMQ."""
    
    def __init__(
        self,
        host: str,
        port: int,
        username: str,
        password: str,
        exchange: str,
        routing_key: str,
        queue_name: str
    ) -> None:
        """
        Initialize RabbitMQ consumer.
        
        Args:
            host: RabbitMQ host
            port: RabbitMQ port
            username: RabbitMQ username
            password: RabbitMQ password
            exchange: Exchange name
            routing_key: Routing key pattern
            queue_name: Queue name
        """
        self.host = host
        self.port = port
        self.username = username
        self.password = password
        self.exchange_name = exchange
        self.routing_key = routing_key
        self.queue_name = queue_name
        
        self.connection: Optional[Connection] = None
        self.channel: Optional[Channel] = None
        self.queue: Optional[Queue] = None
        self.message_handler: Optional[Callable[[Dict[str, Any]], Any]] = None
        self.consumer_tag: Optional[str] = None
    
    async def connect(self) -> None:
        """Establish connection to RabbitMQ."""
        try:
            logger.info(f"Connecting to RabbitMQ at {self.host}:{self.port}")
            
            # Create connection
            self.connection = await aio_pika.connect_robust(
                f"amqp://{self.username}:{self.password}@{self.host}:{self.port}/"
            )
            
            # Create channel
            self.channel = await self.connection.channel()
            await self.channel.set_qos(prefetch_count=10)
            
            # Declare exchange
            exchange = await self.channel.declare_exchange(
                self.exchange_name,
                aio_pika.ExchangeType.TOPIC,
                durable=True
            )
            
            # Declare queue
            self.queue = await self.channel.declare_queue(
                self.queue_name,
                durable=True
            )
            
            # Bind queue to exchange
            await self.queue.bind(exchange, routing_key=self.routing_key)
            
            logger.info(f"Connected to RabbitMQ. Listening on queue: {self.queue_name}")
            
        except Exception as e:
            logger.error(f"Failed to connect to RabbitMQ: {e}")
            raise
    
    async def start_consuming(self, message_handler: Callable[[Dict[str, Any]], Any]) -> None:
        """
        Start consuming messages from RabbitMQ.
        
        Args:
            message_handler: Async function to handle incoming messages
        """
        if not self.queue:
            raise RuntimeError("Not connected to RabbitMQ. Call connect() first.")
        
        self.message_handler = message_handler
        
        logger.info("Starting to consume messages...")
        
        await self.queue.consume(self._on_message)
    
    async def _on_message(self, message: IncomingMessage) -> None:
        """
        Internal message handler.
        
        Args:
            message: Incoming RabbitMQ message
        """
        async with message.process():
            try:
                # Parse message body
                body = json.loads(message.body.decode())
                
                # Call user-defined handler
                if self.message_handler:
                    await self.message_handler(body)
                
            except json.JSONDecodeError as e:
                logger.error(f"Failed to parse message: {e}")
            except Exception as e:
                logger.error(f"Error processing message: {e}")
    
    async def stop_consuming(self) -> None:
        """Stop consuming messages."""
        if self.consumer_tag:
            await self.queue.cancel(self.consumer_tag)
            self.consumer_tag = None
            logger.info("Stopped consuming messages")
    
    async def disconnect(self) -> None:
        """Disconnect from RabbitMQ."""
        await self.stop_consuming()
        
        if self.connection:
            await self.connection.close()
            self.connection = None
            self.channel = None
            self.queue = None
            logger.info("Disconnected from RabbitMQ")


class RabbitMQBridge:
    """
    Bridge between RabbitMQ and WebSocket server.
    Forwards aircraft positions from RabbitMQ to connected WebSocket clients.
    """
    
    def __init__(self, config: Dict[str, Any], connection_manager: Any) -> None:
        """
        Initialize RabbitMQ bridge.
        
        Args:
            config: RabbitMQ configuration
            connection_manager: WebSocket connection manager
        """
        self.config = config
        self.connection_manager = connection_manager
        self.consumer: Optional[RabbitMQConsumer] = None
        self.running = False
    
    async def start(self) -> None:
        """Start the RabbitMQ bridge."""
        if not self.config.get('enabled', False):
            logger.info("RabbitMQ integration is disabled")
            return
        
        logger.info("Starting RabbitMQ bridge...")
        
        self.consumer = RabbitMQConsumer(
            host=self.config['host'],
            port=self.config['port'],
            username=self.config['username'],
            password=self.config['password'],
            exchange=self.config['exchange'],
            routing_key=self.config['routing_key'],
            queue_name=self.config['queue']
        )
        
        try:
            await self.consumer.connect()
            await self.consumer.start_consuming(self._handle_position)
            self.running = True
            logger.info("RabbitMQ bridge started successfully")
            
        except Exception as e:
            logger.error(f"Failed to start RabbitMQ bridge: {e}")
            raise
    
    async def stop(self) -> None:
        """Stop the RabbitMQ bridge."""
        if self.consumer:
            logger.info("Stopping RabbitMQ bridge...")
            await self.consumer.disconnect()
            self.running = False
            logger.info("RabbitMQ bridge stopped")
    
    async def _handle_position(self, position_data: Dict[str, Any]) -> None:
        """
        Handle incoming position data from RabbitMQ.
        
        Args:
            position_data: Aircraft position data
        """
        try:
            # Broadcast position to all WebSocket clients
            message = {
                'type': 'position_update',
                'data': position_data,
                'timestamp': asyncio.get_event_loop().time()
            }
            
            await self.connection_manager.broadcast(message)
            
        except Exception as e:
            logger.error(f"Error handling position from RabbitMQ: {e}")


# Example usage in main.py:
"""
# In backend/main.py startup event:

rabbitmq_bridge = None

@app.on_event("startup")
async def startup_event():
    global rabbitmq_bridge
    
    # ... existing startup code ...
    
    # Start RabbitMQ bridge if enabled
    if config.get('rabbitmq', {}).get('enabled', False):
        rabbitmq_bridge = RabbitMQBridge(config['rabbitmq'], connection_manager)
        await rabbitmq_bridge.start()

@app.on_event("shutdown")
async def shutdown_event():
    global rabbitmq_bridge
    
    # Stop RabbitMQ bridge
    if rabbitmq_bridge:
        await rabbitmq_bridge.stop()
"""
