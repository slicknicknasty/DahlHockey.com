import os

from fastapi import APIRouter
from dahl_services.sheets import (
    OWNERS,
    get_first_name_team_map,
    get_sheet_values,
    owner_to_team,
)

router = APIRouter()

SPREADSHEET_ID = "1-Qxv1FelcgmXI0wFK1XQAhTJ9h2hCFdh89uvJcZNxUs"
SHEET_NAME = "Stashes/Draftees"
LEDGER_SPREADSHEET_ID = os.environ.get("DAHLEDGER_SPREADSHEET_ID", SPREADSHEET_ID)
LEDGER_SHEET_NAME = "League Manifest"


@router.get("/api/stashes")
def get_stashes():
    """
    Parse the stashes sheet into clean JSON:
    [
        {
            "name": "Sacha Boisvert",
            "league": "NCAA",
            "eligible": "",
            "owner": "Nick"
        },
        ...
    ]
    """
    # Pull sheet values
    rows = get_sheet_values(
        SPREADSHEET_ID,
        f"'{SHEET_NAME}'!A:AZ"
    )

    # ------------------------------
    # SHEET STRUCTURE:
    # row 0  → Legend (ignore)
    # row 1  → Owner headers (ignore)
    # row 2  → Subheaders (Name, League, Eligible)
    # row 3+ → data rows UNTIL stash rules line
    # stash rules line starts at col A == "" AND col B contains "*In NHL..." text
    # ------------------------------

    if not rows or len(rows) < 4:
        return {"stashes": [], "teams": []}

    team_lookup = get_first_name_team_map(LEDGER_SPREADSHEET_ID, LEDGER_SHEET_NAME)
    team_names = sorted({team for team in team_lookup.values() if team})
    parsed = []

    # Each owner has 3 columns: Name, League, Eligible
    # Owners start at column index 1 (B)
    # Owner block width = 3 columns
    # Owner index: 0..11 → Nick..Shap
    # Column = 1 + owner_index * 3
    for r in rows[3:]:  # start at row 3 (the first stash row)
        if not r:
            continue

        # Detect the stash rules row
        if len(r) > 1 and isinstance(r[1], str) and "Stash" in r[1]:
            break

        # Loop through owners
        for i, owner in enumerate(OWNERS):
            base_col = 1 + (i * 3)

            # Extract safely
            name = r[base_col] if len(r) > base_col else ""
            league = r[base_col + 1] if len(r) > base_col + 1 else ""
            eligible = r[base_col + 2] if len(r) > base_col + 2 else ""

            # Skip empty cells (no stash)
            if not name.strip():
                continue

            team_name = owner_to_team(owner, team_lookup)

            parsed.append({
                "name": name.strip(),
                "league": league.strip(),
                "eligible": eligible.strip(),
                "owner": team_name
            })

    return {"stashes": parsed, "teams": team_names}
