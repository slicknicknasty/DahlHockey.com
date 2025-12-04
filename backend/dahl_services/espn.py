import os
import time
import urllib.parse
import json
import threading
from pathlib import Path
from typing import Dict, List, Tuple

from espn_api.hockey import League

from dahl_services.sheets import get_first_name_team_map, owner_to_team

DEFAULT_LEAGUE_ID = 1140371907
DEFAULT_SEASON_YEAR = 2026
# Hard-coded league credentials (adjust here if they rotate).
ESPN_S2 = "AECxmYyi6I361R7Pfgh83JQWMMSm2c5CRwYljQ%2BGUSpGqBOr5lYJUsdBpWdKYbRJwUq6wvc4Iwdkl50sVA8wilqUpclSSuHqkEjORC%2BJzDKiiYmVH9%2FqTG1NI1Nrzcm0yevsQ%2BtaBwER2G%2F6jXsGr3rFplqlfJnLlGTOpn2UIDmqo9Rj2ZGK6rhnUh4aAaqEEO7wRLRMgTdHhrbXZ7FtHHecKmoxcM2zqUlG%2FYXg6LGIAfJxD%2FQW7Vp08OMAjhzXep%2BzmA27awyGGfZgDkCYHn4r0ufeIQ%2FDgohAO6hUNnRGsTcl8KEevOu8%2FbieSnvqTZ0%3D"
ESPN_SWID = "{4DF6300D-B16C-472C-BF42-0104C8B29418}"

CACHE_TTL_SECONDS = int(os.environ.get("ESPN_CACHE_TTL", "300"))
DISK_CACHE_PATH = Path(os.environ.get("ESPN_CACHE_FILE", "/opt/dahl-api/data/player_cache.json"))

_cache: Dict[str, Tuple[float, object]] = {}


class ESPNAuthError(Exception):
    pass


def _from_cache(key: str):
    if key in _cache:
        ts, data = _cache[key]
        if time.time() - ts < CACHE_TTL_SECONDS:
            return data
    return None


def _store_cache(key: str, data):
    _cache[key] = (time.time(), data)


def _load_disk_cache() -> Tuple[List[dict] | None, bool, float | None]:
    try:
        if not DISK_CACHE_PATH.exists():
            return None, False, None
        with DISK_CACHE_PATH.open("r") as f:
            payload = json.load(f)
        ts = payload.get("timestamp")
        if ts and (time.time() - ts) < CACHE_TTL_SECONDS:
            return payload.get("players"), True, ts
        # stale but returnable
        return payload.get("players"), False, ts
    except Exception:
        return None, False, None


def _write_disk_cache(players: List[dict]):
    try:
        DISK_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        payload = {"timestamp": time.time(), "players": players}
        with DISK_CACHE_PATH.open("w") as f:
            json.dump(payload, f)
    except Exception:
        pass


def _get_league() -> League:
    cached = _from_cache("league")
    if cached:
        return cached

    if not ESPN_S2 or not ESPN_SWID:
        raise ESPNAuthError("ESPN credentials missing; set ESPN_S2 and ESPN_SWID.")

    league = League(
        league_id=int(DEFAULT_LEAGUE_ID),
        year=int(DEFAULT_SEASON_YEAR),
        espn_s2=urllib.parse.unquote(ESPN_S2),
        swid=ESPN_SWID,
    )
    _store_cache("league", league)
    return league


def _normalize_positions(player) -> List[str]:
    allowed = {"C", "LW", "RW", "D", "G"}
    drop = set()  # allow raw positions to pass through if no allowed match
    id_map = {
        0: "C",
        1: "LW",
        2: "RW",
        3: "D",
        4: "D",
        5: "G",
    }
    name_map = {
        "CENTER": "C",
        "LEFT WING": "LW",
        "RIGHT WING": "RW",
        "DEFENSE": "D",
        "DEFENSEMAN": "D",
        "DEFENSEMEN": "D",
        "GOALIE": "G",
        "GOALTENDER": "G",
        "BENCH": "BN",
        "IR": "IR",
        "IL": "IL",
        "UTILITY": "UTIL",
        "UTIL": "UTIL",
    }
    raw_positions = []

    # espn_api exposes various attributes; grab whatever is present
    for attr in ("eligibleSlots", "eligible_slots", "positionalEligibility"):
        slots = getattr(player, attr, None)
        if slots:
            raw_positions.extend(slots)

    pos = getattr(player, "position", None)
    if pos:
        raw_positions.append(pos)

    cleaned: List[str] = []
    for p in raw_positions:
        if isinstance(p, (int, float)):
            mapped = id_map.get(int(p))
            if mapped:
                p_norm = mapped
            else:
                p_norm = str(p).upper().strip()
        else:
            p_norm = str(p).upper().strip()

        p_norm = name_map.get(p_norm, p_norm)
        if p_norm in allowed and p_norm not in cleaned:
            cleaned.append(p_norm)

    if cleaned:
        return cleaned

    # Fallback: return unique raw positions (including bench/IR/etc.) so something shows
    for p in raw_positions:
        p_norm = str(p).upper().strip()
        if p_norm:
            if p_norm not in cleaned:
                cleaned.append(p_norm)

    if cleaned:
        return cleaned

    # Last resort: try direct attributes
    fallback = getattr(player, "position", None) or getattr(player, "defaultPosition", None)
    if fallback:
        return [str(fallback).upper().strip()]

    return []


def build_player_list() -> List[dict]:
    league = _get_league()

    league_manifest = get_first_name_team_map(
        os.environ.get("DAHLEDGER_SPREADSHEET_ID", "1-Qxv1FelcgmXI0wFK1XQAhTJ9h2hCFdh89uvJcZNxUs"),
        os.environ.get("DAHLEDGER_SHEET_NAME", "League Manifest"),
    )

    players = []
    seen_ids = set()

    for team in league.teams:
        owner_raw = getattr(team, "owner", "") or getattr(team, "team_name", "")
        owner_name = str(owner_raw) if not isinstance(owner_raw, str) else owner_raw
        team_name = getattr(team, "team_name", "") or ""
        team_abbrev = getattr(team, "team_abbrev", "") or ""
        espn_team_name = team_name or f"{getattr(team, 'location', '')} {getattr(team, 'nickname', '')}".strip() or team_abbrev or ""

        # Prefer full ESPN team name, normalized via alias map; fall back to manifest and owner last.
        preferred = _canonical_team_name(espn_team_name)
        mapped_team = (
            preferred
            or _canonical_team_name(owner_to_team(owner_name, league_manifest))
            or _canonical_team_name(owner_name)
            or "Unknown"
        )

        for p in getattr(team, "roster", []):
            name = getattr(p, "name", "")
            pid = getattr(p, "playerId", None) or getattr(p, "id", None)
            positions = _normalize_positions(p)
            nhl_team = getattr(p, "proTeam", "") or getattr(p, "proTeamAbbrev", "")

            if pid:
                seen_ids.add(pid)

            players.append(
                {
                    "id": pid or f"p-{name}",
                    "name": name,
                    "positions": positions or [],
                    "nhlTeam": nhl_team,
                    "dahlTeam": mapped_team,
                    "status": "roster",
                    "eligibility": "roster",
                    # Debug helpers for mapping issues
                    "rawOwner": owner_name,
                    "rawTeamName": espn_team_name,
                    "rawTeamId": getattr(team, "team_id", None),
                    "rawTeamAbbrev": getattr(team, "team_abbrev", ""),
                    "rawTeamLocation": getattr(team, "location", ""),
                    "rawTeamNickname": getattr(team, "nickname", ""),
                }
            )

    # Free agents
    try:
        free_agents = league.free_agents(size=500)
    except Exception as exc:
        raise ESPNAuthError(f"Failed to fetch free agents: {exc}")

    for p in free_agents:
        name = getattr(p, "name", "")
        pid = getattr(p, "playerId", None) or getattr(p, "id", None)
        if pid in seen_ids:
            continue

        positions = _normalize_positions(p)
        nhl_team = getattr(p, "proTeam", "") or getattr(p, "proTeamAbbrev", "")

        players.append(
            {
                "id": pid or f"fa-{name}",
                "name": name,
                "positions": positions or [],
                "nhlTeam": nhl_team,
                "dahlTeam": "Free Agent",
                "status": "free_agent",
                "eligibility": "free agent",
            }
        )

    return players


# Public entry: build list and update disk cache
def build_player_list_cached(force_refresh: bool = False) -> List[dict]:
    # Force refresh bypasses cache
    if force_refresh:
        players = build_player_list()
        ts = time.time()
        _write_disk_cache(players)
        return players, ts

    cached_players, is_fresh, ts = _load_disk_cache()
    if cached_players:
        if is_fresh:
            return cached_players, ts

        # Cache is stale: try inline refresh once; fall back to stale if it fails.
        try:
            players = build_player_list()
            ts = time.time()
            _write_disk_cache(players)
            return players, ts
        except Exception:
            # Kick off background refresh, return stale
            threading.Thread(target=_safe_refresh_cache, daemon=True).start()
            return cached_players, ts

    players = build_player_list()
    ts = time.time()
    _write_disk_cache(players)
    return players, ts


def _safe_refresh_cache():
    try:
        players = build_player_list()
        _write_disk_cache(players)
    except Exception:
        # swallow refresh errors; use existing cache
        pass


def _canonical_team_name(name: str) -> str:
    """
    Normalize known aliases to a single display name, and prefer the full team name.
    """
    if not name:
        return name
    # Collapse extra whitespace
    normalized = " ".join(name.strip().split())
    lookup = {
        "black belt?": "Bown Shows w/ a Black Belt?",
        "bown shows w/ a black belt?": "Bown Shows w/ a Black Belt?",
        "bown shows w a black belt?": "Bown Shows w/ a Black Belt?",
        "bown shows w/ a black belt": "Bown Shows w/ a Black Belt?",
        "brown shoes w/ a black belt?": "Bown Shows w/ a Black Belt?",
        "brown shoes w a black belt?": "Bown Shows w/ a Black Belt?",
        "brown shows w/ a black belt": "Bown Shows w/ a Black Belt?",
        "brown shows w/ a black belt?": "Bown Shows w/ a Black Belt?",
        "brown shows w a black belt?": "Bown Shows w/ a Black Belt?",
        "dad knows best": "Dad Knows Best",
        "dadknows best": "Dad Knows Best",
        "f ing embarassing": "F Ing Embarassing",
        "f ing embarrassing": "F Ing Embarassing",
        "fire pucks": "Johnny's Angels",
        "johnny's angels": "Johnny's Angels",
        "firepucks": "Johnny's Angels",
        "mid boys": "Mid Boys",
        "midboys": "Mid Boys",
        "thot": "That Hosier Over There",
        "that hosier over there": "That Hosier Over There",
        "that hoser over there": "That Hosier Over There",
    }
    key = normalized.lower()
    return lookup.get(key, normalized)
