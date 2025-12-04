import os

from fastapi import APIRouter
from dahl_services.sheets import get_first_name_team_map, get_sheet_values, owner_to_team
from typing import List, Dict, Any, Optional
import re

router = APIRouter()

SPREADSHEET_ID = "1-Qxv1FelcgmXI0wFK1XQAhTJ9h2hCFdh89uvJcZNxUs"
SHEET_NAME = "Trophy Cabinet"
LEDGER_SPREADSHEET_ID = os.environ.get("DAHLEDGER_SPREADSHEET_ID", SPREADSHEET_ID)
LEDGER_SHEET_NAME = "League Manifest"
NAME_OVERRIDES = {
    "Markus/Aiden": "Aiden",
    "Alex/Luke": "Luke",
}

season_pattern = re.compile(r"^(?P<season>\d{4}-\d{4})\s+(?P<label>.+)$")


def _get_cell(row: List[Any], idx: int) -> str:
    if idx < 0 or idx >= len(row):
        return ""
    v = row[idx]
    return v if isinstance(v, str) else (str(v) if v is not None else "")


def _get_float(row: List[Any], idx: int) -> Optional[float]:
    text = _get_cell(row, idx).strip()
    if not text:
        return None
    # allow things like "123.4" or "1.5x"
    num = ""
    for ch in text:
        if ch.isdigit() or ch in ".-":
            num += ch
        else:
            break
    try:
        return float(num) if num else None
    except ValueError:
        return None


@router.get("/api/trophies")
def get_trophies():
    """
    Returns:
    {
      "owners": [
        {
          "name": "Jason",
          "victory_shares": 5.0,
          "avg_points": 150.3,
          "total_points": 601.2
        },
        ...
      ],
      "trophies": [
        {
          "owner": "Jason",
          "season": "2023-2024",
          "label": "Champ",
          "raw": "2023-2024 Champ"
        },
        {
          "owner": "Jason",
          "season": null,
          "label": "5x Playoffs",
          "raw": "5x Playoffs"
        },
        ...
      ]
    }
    """
    rows = get_sheet_values(SPREADSHEET_ID, f"'{SHEET_NAME}'!A1:Z100")

    if not rows or len(rows) < 5:
        return {"owners": [], "trophies": []}

    team_lookup = get_first_name_team_map(LEDGER_SPREADSHEET_ID, LEDGER_SHEET_NAME)

    header = rows[0]           # row 1: D.. owners
    victory_row = rows[1]      # row 2
    avg_row = rows[2]          # row 3
    total_row = rows[3]        # row 4

    owners: List[Dict[str, Any]] = []
    trophies: List[Dict[str, Any]] = []

    # Owners start at column D (index 3)
    for col_idx in range(3, len(header)):
        raw_name = _get_cell(header, col_idx).strip()
        name = NAME_OVERRIDES.get(raw_name, raw_name)
        if not name:
            continue

        owner = {
            "name": name,
            "team": owner_to_team(name, team_lookup),
            "victory_shares": _get_float(victory_row, col_idx),
            "avg_points": _get_float(avg_row, col_idx),
            "total_points": _get_float(total_row, col_idx),
        }
        owners.append(owner)

    # Map owners to their column indices for scanning trophy rows
    owner_cols: List[int] = []
    for col_idx in range(3, len(header)):
        raw_name = _get_cell(header, col_idx).strip()
        name = NAME_OVERRIDES.get(raw_name, raw_name)
        if name:
            owner_cols.append(col_idx)

    # Trophy rows: 5–17 (0-based indices 4..16) per your description
    for row_idx in range(4, min(len(rows), 17)):
        row = rows[row_idx]
        # for each owner column, check if there is a trophy string
        for col_idx, owner in zip(owner_cols, owners):
            if col_idx >= len(row):
                continue
            raw = _get_cell(row, col_idx).strip()
            if not raw:
                continue

            m = season_pattern.match(raw)
            if m:
                season = m.group("season")
                label = m.group("label").strip()
            else:
                season = None
                label = raw

            trophies.append(
                {
                    "owner": owner["name"],
                    "team": owner_to_team(owner["name"], team_lookup),
                    "season": season,
                    "label": label,
                    "raw": raw,
                }
            )

    return {"owners": owners, "trophies": trophies}
