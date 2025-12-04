import logging

from fastapi import APIRouter, HTTPException, Query

from dahl_services import espn
from routers import stashes

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/api/player-search")
def player_search(refresh: bool = Query(default=False)):
    """
    Return combined player list:
    - ESPN league rosters
    - Free agents
    - Stashed players from Google Sheet
    """
    try:
        espn_players, ts = espn.build_player_list_cached(force_refresh=refresh)
    except espn.ESPNAuthError as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to fetch ESPN data: {exc}")

    stash_entries = []
    try:
        stash_payload = stashes.get_stashes()
        stash_entries = stash_payload.get("stashes", []) if isinstance(stash_payload, dict) else []
    except Exception as exc:
        logger.warning("Failed to load stashes for player search: %s", exc)

    def norm(name: str) -> str:
        return (name or "").strip().lower()

    # Index ESPN players by normalized name so stashes can override free agents.
    by_name = {norm(p.get("name", "")): dict(p) for p in espn_players if p.get("name")}

    for s in stash_entries:
        n = s.get("name", "")
        key = norm(n)
        existing = by_name.get(key)

        if existing:
            # If ESPN lists them as a free agent, mark as stashed and attach DAHL team.
            existing["status"] = "stashed"
            existing["eligibility"] = "stashed"
            existing["dahlTeam"] = espn._canonical_team_name(s.get("owner", "") or existing.get("dahlTeam", ""))
            existing["nhlTeam"] = s.get("league", "") or existing.get("nhlTeam", "")
            by_name[key] = existing
        else:
            by_name[key] = {
                "id": f"stash-{n}",
                "name": n,
                "positions": [],
                "nhlTeam": s.get("league", ""),
                "dahlTeam": espn._canonical_team_name(s.get("owner", "")),
                "status": "stashed",
                "eligibility": "stashed",
            }

    # Canonicalize team names for all players
    players = list(by_name.values())
    for p in players:
        p["dahlTeam"] = espn._canonical_team_name(p.get("dahlTeam", ""))

    return {
        "players": players,
        "updated_at": ts,
    }
