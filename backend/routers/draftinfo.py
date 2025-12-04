import json
import os
from pathlib import Path

from fastapi import APIRouter
from dahl_services.sheets import (
    get_first_name_team_map,
    get_sheet_values,
    owner_to_team,
)

router = APIRouter()

SPREADSHEET_ID = "1-Qxv1FelcgmXI0wFK1XQAhTJ9h2hCFdh89uvJcZNxUs"
DRAFT_CAPITAL_SHEET = "Draft Capital"
CACHE_SCHEMA_VERSION = 2
LEDGER_SPREADSHEET_ID = os.environ.get("DAHLEDGER_SPREADSHEET_ID", SPREADSHEET_ID)
LEDGER_SHEET_NAME = "League Manifest"
_base_data_dir = Path(__file__).resolve().parent.parent / "data"

TRADE_CAPITAL_SUBDIR = "draft_capital"
LEDGER_SUBDIR = "draft_ledgers"

try:
    DRAFT_CACHE_DIR = (_base_data_dir / TRADE_CAPITAL_SUBDIR)
    DRAFT_CACHE_DIR.mkdir(parents=True, exist_ok=True)
except Exception:
    DRAFT_CACHE_DIR = None

try:
    LEDGER_CACHE_DIR = (_base_data_dir / LEDGER_SUBDIR)
    LEDGER_CACHE_DIR.mkdir(parents=True, exist_ok=True)
except Exception:
    LEDGER_CACHE_DIR = None

# ---- Helpers ----

def _safe_get(row, idx):
    return row[idx] if idx < len(row) else ""


def _parse_last_updated(rows):
    if not rows:
        return ""
    first_row = rows[0]
    import re
    for cell in first_row[:2]:
        text = str(cell).strip()
        if not text:
            continue
        for sep in (" - ", " – ", " — ", "-", "–", "—"):
            if sep in text:
                return text.split(sep, 1)[1].strip()
        match = re.search(r"\d{1,2}/\d{1,2}(?:/\d{2,4})?(?:[^,]*)", text)
        if match:
            return match.group(0).strip()
    return ""


def _load_draft_capital_cache():
    if not DRAFT_CACHE_DIR:
        return None
    cache_file = DRAFT_CACHE_DIR / "draft_capital_cache.json"
    if cache_file.exists():
        with cache_file.open("r", encoding="utf-8") as f:
            data = json.load(f)
            if data.get("schemaVersion") == CACHE_SCHEMA_VERSION:
                return data
    return None


def _save_draft_capital_cache(last_updated, data):
    if not DRAFT_CACHE_DIR:
        return
    cache_file = DRAFT_CACHE_DIR / "draft_capital_cache.json"
    payload = {
        "lastUpdated": last_updated,
        "data": data,
        "schemaVersion": CACHE_SCHEMA_VERSION,
    }
    with cache_file.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

def _parse_order_rows(rows):
    """
    Rows 3–15:
      Col A: "1 (25%)" etc (slot + lottery odds)
      Col B: owner in current draft order
    Row 9 is a visual divider in the sheet (can be skipped if blank).
    """
    import re
    order = []

    for r_idx in range(2, min(len(rows), 15)):  # 0-based -> rows 3–15
        row = rows[r_idx]
        a = str(_safe_get(row, 0)).strip()
        b = str(_safe_get(row, 1)).strip()

        if not a and not b:
            continue
        if a.lower().startswith("conditional"):
            continue

        # Parse "1 (25%)" or just "1"
        slot = None
        odds = None
        m = re.match(r"(\d+)\s*\(([^)]+)\)", a)
        if m:
            slot = int(m.group(1))
            odds = m.group(2).strip()
        else:
            m2 = re.match(r"(\d+)", a)
            if m2:
                slot = int(m2.group(1))

        order.append({
            "slot": slot,
            "display": a,
            "owner": b,
            "odds": odds,
        })

    return order


def _parse_years_matrix(rows, team_lookup):
    """
    Row 1: C1,D1,E1,F1,... = "2026 Draft" (merged, but API gives value at first col)
    Row 2: C2,D2,E2,...    = "Round 1", "Round 2"...
    Rows 3–15: per original owner row:
      Col B: original owner
      C..H: cells per year/round = current owner of that pick
    """
    import re

    if len(rows) < 3:
        return []

    header1 = rows[0]
    header2 = rows[1]

    years = []
    col = 2  # start at C

    while col < len(header1):
        year_label = str(_safe_get(header1, col)).strip()
        if not year_label:
            col += 1
            continue

        m = re.search(r"(\d{4})", year_label)
        if not m:
            col += 1
            continue

        year = int(m.group(1))
        rounds = []

        # two columns per year (Round 1 / Round 2)
        for off in (0, 1):
            cidx = col + off
            if cidx >= len(header2):
                continue
            round_label = str(_safe_get(header2, cidx)).strip()
            if not round_label:
                continue

            m2 = re.search(r"(\d+)", round_label)
            round_num = int(m2.group(1)) if m2 else None

            rounds.append({
                "round": round_num,
                "label": round_label,
                "columnIndex": cidx,
            })

        years.append({
            "year": year,
            "label": year_label,
            "rounds": rounds,
        })

        col += 2

    # Fill picks for each (year, round)
    for y in years:
        for r in y["rounds"]:
            cidx = r["columnIndex"]
            picks = []

            for r_idx in range(2, min(len(rows), 16)):  # rows 3–15
                row = rows[r_idx]
                original_owner = str(_safe_get(row, 1)).strip()  # col B

                if not original_owner:
                    continue

                cell = str(_safe_get(row, cidx)).strip()
                if not cell:
                    continue

                picks.append({
                    "originalOwner": original_owner,
                    "originalTeam": owner_to_team(original_owner, team_lookup),
                    "currentOwner": cell,
                    "currentTeam": owner_to_team(cell, team_lookup),
                })

            r["picks"] = picks

    return years


def _parse_conditions(rows):
    """
    Rows 16–18:
      Col A: "Conditional"
      Col B: condition text
    """
    conditions = []

    # Conditions A16–A18, B16–B18
    for r_idx in range(15, min(len(rows), 25)):
        row = rows[r_idx] if r_idx < len(rows) else []
        a = str(_safe_get(row, 0)).strip()
        b = str(_safe_get(row, 1)).strip()
        if not a and not b:
            continue
        if "condition" in a.lower() or "condition" in b.lower() or "conditional" in a.lower():
            conditions.append({
                "label": a,
                "text": b,
            })

    return conditions


def _load_cached_ledger(year: int):
    if not LEDGER_CACHE_DIR:
        return None
    cache_file = LEDGER_CACHE_DIR / f"draft_ledger_{year}.json"
    if cache_file.exists():
        with cache_file.open("r", encoding="utf-8") as f:
            return json.load(f)
    return None


def _save_cached_ledger(year: int, picks):
    if not LEDGER_CACHE_DIR:
        return
    cache_file = LEDGER_CACHE_DIR / f"draft_ledger_{year}.json"
    with cache_file.open("w", encoding="utf-8") as f:
        json.dump(picks, f, ensure_ascii=False, indent=2)


def _get_draft_ledger_year(year: int, team_lookup):
    cached = _load_cached_ledger(year)
    if cached is not None:
        return cached

    picks = _parse_draft_ledger_year_from_sheet(year, team_lookup)
    _save_cached_ledger(year, picks)
    return picks


def _parse_draft_ledger_year_from_sheet(year: int, team_lookup):
    """
    Sheet names: '2025 Draft Ledger', '2024 Draft Ledger', '2023 Draft Ledger'
    A: Round (or 'comp' for last pick -> treat as 2)
    B: Pick #
    C: Owner
    D: 'Player, Pos, NHL Team'
    E: league (ignored)
    """
    sheet_name = f"{year} Draft Ledger"
    range_name = f"'{sheet_name}'!A2:E200"

    rows = get_sheet_values(SPREADSHEET_ID, range_name)
    picks = []

    for row in rows:
        if not row or all(not c for c in row):
            continue

        round_raw = str(_safe_get(row, 0)).strip()
        pick_raw = str(_safe_get(row, 1)).strip()
        owner = str(_safe_get(row, 2)).strip()
        summary = str(_safe_get(row, 3)).strip()

        if not owner and not summary:
            continue

        # round: '1', '2', or 'comp'
        if round_raw.lower().startswith("comp"):
            round_num = 2
        else:
            try:
                round_num = int(round_raw)
            except ValueError:
                round_num = None

        try:
            pick_num = int(pick_raw)
        except ValueError:
            pick_num = None

        player, position, nhl_team = _parse_player_summary(summary)

        picks.append({
            "year": year,
            "round": round_num,
            "pick": pick_num,
            "owner": owner or "",
            "team": owner_to_team(owner, team_lookup),
            "player": player,
            "position": position,
            "nhlTeam": nhl_team,
            "summary": summary or "",
        })

    return picks

def _compute_pick_summary(years):
    summary = []
    for year_entry in years:
        counts = {}
        year = year_entry.get("year")
        if not year:
            continue
        for round_entry in year_entry.get("rounds", []):
            for pick in round_entry.get("picks", []):
                team = pick.get("currentTeam") or pick.get("currentOwner")
                if not team:
                    continue
                counts[team] = counts.get(team, 0) + 1
        if not counts:
            continue
        grouped = {}
        for team, count in counts.items():
            grouped.setdefault(count, []).append(team)
        entries = []
        for count in sorted(grouped.keys(), reverse=True):
            entries.append({
                "count": count,
                "teams": sorted(grouped[count]),
            })
        summary.append({
            "year": year,
            "entries": entries
        })
    return summary


# ---- API endpoints ----

@router.get("/api/draftinfo")
def get_draft_info():
    """
    Main Draft Capital info:
      - order: draft order slots + odds + owner
      - years: list of {year, rounds: [{round, label, picks:[...]}]}
      - conditions: ['*' text, '**' text, etc]
      - extraPicks: column I summary (owners with 3 picks, etc)
    """
    rows = get_sheet_values(SPREADSHEET_ID, f"'{DRAFT_CAPITAL_SHEET}'!A1:I30")

    if not rows:
        return {
            "order": [],
            "years": [],
            "conditions": [],
            "extraPicks": [],
        }

    last_updated = _parse_last_updated(rows)
    cache_data = _load_draft_capital_cache()

    if cache_data and cache_data.get("lastUpdated") == last_updated:
        data = cache_data["data"]
        data["lastUpdated"] = last_updated
        return data

    team_lookup = get_first_name_team_map(LEDGER_SPREADSHEET_ID, LEDGER_SHEET_NAME)

    order = _parse_order_rows(rows)
    for entry in order:
        entry["team"] = owner_to_team(entry.get("owner", ""), team_lookup)

    years = _parse_years_matrix(rows, team_lookup)
    conditions = _parse_conditions(rows)
    extra_picks = _compute_pick_summary(years)

    data = {
        "order": order,
        "years": years,
        "conditions": conditions,
        "extraPicks": extra_picks,
        "lastUpdated": last_updated,
    }

    _save_draft_capital_cache(last_updated, data)

    return data


@router.get("/api/draft-ledger/{year}")
def get_draft_ledger(year: str):
    """
    /api/draft-ledger/2025
    /api/draft-ledger/2024
    /api/draft-ledger/2023
    /api/draft-ledger/all  -> returns combined
    """
    valid_years = [2025, 2024, 2023]
    team_lookup = get_first_name_team_map(LEDGER_SPREADSHEET_ID, LEDGER_SHEET_NAME)

    if year == "all":
        all_picks = []
        for y in valid_years:
            all_picks.extend(_get_draft_ledger_year(y, team_lookup))
        # sort by year, then round, then pick
        all_picks.sort(key=lambda p: (p["year"], p["round"] or 0, p["pick"] or 0))
        return {"year": "all", "picks": all_picks}

    try:
        y_int = int(year)
    except ValueError:
        return {"year": year, "picks": []}

    if y_int not in valid_years:
        return {"year": y_int, "picks": []}

    picks = _get_draft_ledger_year(y_int, team_lookup)
    return {"year": y_int, "picks": picks}
def _parse_player_summary(summary: str):
    if not summary:
        return "", "", ""

    parts = [p.strip() for p in summary.split(",") if p.strip()]
    if len(parts) >= 3:
        return parts[0], parts[1], parts[2]

    if len(parts) == 2:
        return parts[0], parts[1], ""

    return summary.strip(), "", ""
