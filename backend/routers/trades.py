import os
from datetime import datetime

from fastapi import APIRouter

from dahl_services import sheets  # uses dahl_services/sheets.py

router = APIRouter()

SPREADSHEET_ID = "1-Qxv1FelcgmXI0wFK1XQAhTJ9h2hCFdh89uvJcZNxUs"
SHEET_NAME = "Trade Ledger"
LEDGER_SPREADSHEET_ID = os.environ.get("DAHLEDGER_SPREADSHEET_ID", SPREADSHEET_ID)
LEDGER_SHEET_NAME = "League Manifest"


def _normalize_asset(text: str) -> str:
    if not text:
        return ""
    t = text.strip()
    # N/A → Nothing!
    if t.upper() in {"N/A", "NA", "NONE"}:
        return "Nothing!"
    # normalize future considerations
    if "future consideration" in t.lower():
        return "Future considerations"
    return t


def _parse_date(raw: str) -> str:
    if not raw:
        return ""
    raw = raw.strip()
    # Try a few likely formats, fall back to raw if parsing fails
    for fmt in ("%m/%d/%y", "%m/%d/%Y", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(raw, fmt)
            return dt.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return raw  # fallback: just return as-is


def _parse_trade_count(raw: str) -> int:
    if not raw:
        return 0
    try:
        return int(str(raw).strip())
    except ValueError:
        return 0


@router.get("/api/trades")
def get_trades():
    """
    Returns all trades from the 'Trade Ledger' sheet as a flat list.

    Sheet layout (rows are 1-based in Sheets):
      - Rows 2–13: owner trade counts (ignore)
      - Row 15: season header in column B (e.g. '2020-21')
      - Row 16+: trades for that season until next season header row
        Col A: trade date
        Col B: team 1 owner
        Col C: team 1 gives
        Col D: team 1 receives
        Col E: team 2 owner
        Col F: team 2 gives
        Col G: team 2 receives
        Col H, I: ignored
    """
    # Pull a generous range; we'll parse what we need.
    rows = sheets.get_sheet_values(
        SPREADSHEET_ID,
        f"'{SHEET_NAME}'!A1:Z500"
    )

    team_lookup = sheets.get_first_name_team_map(
        LEDGER_SPREADSHEET_ID,
        LEDGER_SHEET_NAME
    )
    totals = []
    trades = []
    current_season = None
    season_order = []

    # rows is 0-based here. Row 1 in Sheets = rows[0].
    # First season header at row 15 → index 14.
    for idx, row in enumerate(rows):
        # Rows 2-13 (1-based) contain owner trade totals.
        if 1 <= idx <= 12:
            owner_name = row[0].strip() if len(row) > 0 and row[0] else ""
            trade_count = _parse_trade_count(row[1]) if len(row) > 1 else 0
            if owner_name:
                totals.append({
                    "owner": owner_name,
                    "team": sheets.owner_to_team(owner_name, team_lookup),
                    "trades": trade_count
                })
            continue

        # Skip any junk above row 15
        if idx < 14:
            continue

        # Normalize row length to at least 7 columns
        while len(row) < 7:
            row.append("")

        date_raw = row[0].strip() if len(row) > 0 and row[0] else ""
        col_b = row[1].strip() if len(row) > 1 and row[1] else ""

        # Season header row: column B looks like '2020-21', and date is empty
        if date_raw == "" and col_b:
            # crude check: something like "YYYY-YY"
            if any(ch.isdigit() for ch in col_b) and "-" in col_b:
                current_season = col_b
                if current_season not in season_order:
                    season_order.append(current_season)
                continue

        # Trade row: must have a date and an owner in col B
        if date_raw and col_b:
            season = current_season or ""
            if season and season not in season_order:
                season_order.append(season)

            team1_owner = col_b
            team1_gives = _normalize_asset(row[2])      # C
            team1_receives = _normalize_asset(row[3])   # D
            team2_owner = row[4].strip() if row[4] else ""  # E
            team2_gives = _normalize_asset(row[5])      # F
            team2_receives = _normalize_asset(row[6])   # G

            team1_name = sheets.owner_to_team(team1_owner, team_lookup)
            team2_name = sheets.owner_to_team(team2_owner, team_lookup)

            trade = {
                "season": season,
                "date": _parse_date(date_raw),
                "team1_owner": team1_owner,
                "team1": team1_name,
                "team1_gives": team1_gives,
                "team1_receives": team1_receives,
                "team2_owner": team2_owner,
                "team2": team2_name,
                "team2_gives": team2_gives,
                "team2_receives": team2_receives,
            }
            trades.append(trade)

    ordered_seasons = season_order
    current = ordered_seasons[-1] if ordered_seasons else ""

    return {
        "trades": trades,
        "seasons": ordered_seasons,
        "currentSeason": current,
        "tradeTotals": totals
    }
