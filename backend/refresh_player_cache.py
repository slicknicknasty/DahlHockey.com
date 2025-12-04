#!/usr/bin/env python3
"""
Manual/cron refresher for the player cache.
Run this script to force-update /opt/dahl-api/data/player_cache.json
without waiting for the API endpoint to be hit.
"""

import sys
import time

from dahl_services import espn
from routers import stashes  # noqa: F401  # ensure any sheet-based dependencies are loaded


def main():
    try:
        players, ts = espn.build_player_list_cached()
    except Exception as exc:
        print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] Failed to refresh cache: {exc}", file=sys.stderr)
        sys.exit(1)

    stamp = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(ts))
    print(f"[{stamp}] Refreshed player cache with {len(players)} entries")


if __name__ == "__main__":
    main()
