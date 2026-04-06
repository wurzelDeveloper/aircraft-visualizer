"""
JSON file cache for parsed AIXM data.

Avoids re-parsing large XML files (78MB+) on every server start.
Cache is invalidated when the source XML file modification time changes.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import time
from pathlib import Path
from typing import Any, Callable

logger = logging.getLogger(__name__)


class AixmCache:
    """JSON file cache for parsed AIXM data."""

    def __init__(self, cache_dir: str = "data/cache/aixm"):
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def _cache_key(self, data_type: str, xml_path: str) -> str:
        """Generate a cache filename from data type and XML path."""
        path_hash = hashlib.md5(xml_path.encode()).hexdigest()[:12]
        return f"{data_type}_{path_hash}"

    def _cache_path(self, key: str) -> Path:
        return self.cache_dir / f"{key}.json"

    def _meta_path(self, key: str) -> Path:
        return self.cache_dir / f"{key}.meta.json"

    def _is_valid(self, key: str, xml_path: str) -> bool:
        """Check if cache is still valid (XML file hasn't been modified)."""
        meta_path = self._meta_path(key)
        cache_path = self._cache_path(key)

        if not meta_path.exists() or not cache_path.exists():
            return False

        try:
            with open(meta_path, 'r') as f:
                meta = json.load(f)
            xml_mtime = os.path.getmtime(xml_path)
            return meta.get('mtime') == xml_mtime
        except (json.JSONDecodeError, OSError):
            return False

    def get_or_parse(
        self,
        data_type: str,
        xml_path: str,
        parse_fn: Callable[..., Any],
        *args: Any,
    ) -> Any:
        """
        Return cached data if valid, otherwise call parse_fn and cache the result.

        Args:
            data_type: Cache category (e.g. 'waypoints', 'procedures')
            xml_path: Path to the source XML file
            parse_fn: Function to call if cache miss. Called as parse_fn(xml_path, *args)
            *args: Additional arguments passed to parse_fn after xml_path
        """
        key = self._cache_key(data_type, xml_path)

        if self._is_valid(key, xml_path):
            t0 = time.time()
            try:
                with open(self._cache_path(key), 'r') as f:
                    data = json.load(f)
                elapsed = time.time() - t0
                count = len(data) if isinstance(data, (list, dict)) else '?'
                logger.info(f"Cache HIT for {data_type}: loaded {count} items in {elapsed:.2f}s")
                return data
            except (json.JSONDecodeError, OSError) as e:
                logger.warning(f"Cache read failed for {data_type}: {e}")

        # Cache miss — parse
        logger.info(f"Cache MISS for {data_type}, parsing {Path(xml_path).name}...")
        t0 = time.time()
        data = parse_fn(xml_path, *args)
        parse_time = time.time() - t0

        # Write cache
        try:
            t0 = time.time()
            with open(self._cache_path(key), 'w') as f:
                json.dump(data, f, separators=(',', ':'))  # Compact JSON

            xml_mtime = os.path.getmtime(xml_path)
            count = len(data) if isinstance(data, (list, dict)) else 0
            meta = {
                'mtime': xml_mtime,
                'count': count,
                'data_type': data_type,
                'xml_path': xml_path,
                'parse_time': round(parse_time, 2),
            }
            with open(self._meta_path(key), 'w') as f:
                json.dump(meta, f, indent=2)

            write_time = time.time() - t0
            logger.info(f"Cache WRITE for {data_type}: {count} items, parse={parse_time:.2f}s, write={write_time:.2f}s")
        except OSError as e:
            logger.warning(f"Cache write failed for {data_type}: {e}")

        return data

    def invalidate(self, data_type: str | None = None) -> int:
        """
        Delete cache files.

        Args:
            data_type: If given, only delete caches for this type. Otherwise delete all.

        Returns:
            Number of cache files deleted.
        """
        deleted = 0
        for path in self.cache_dir.glob("*.json"):
            if data_type is None or path.stem.startswith(data_type + "_"):
                path.unlink()
                deleted += 1
        if deleted:
            logger.info(f"Invalidated {deleted} cache files" + (f" for {data_type}" if data_type else ""))
        return deleted
