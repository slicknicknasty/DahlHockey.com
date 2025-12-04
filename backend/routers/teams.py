from fastapi import APIRouter
from dahl_services.sheets import get_sheet_values

router = APIRouter()

SHEET_ID = "1-Qxv1FelcgmXI0wFK1XQAhTJ9h2hCFdh89uvJcZNxUs"
TAB = "'Trophy Cabinet'!A:Z"   # wide enough to capture all team columns


@router.get("/api/teams/h2h")
def get_head_to_head():
    """
    Returns historical head-to-head matchups for all teams.

    Output format:
    {
        "teams": ["Nick", "Thomas", "Jason", ...],
        "matchups": {
            "Nick": {
                "Thomas": {"wins": 7, "losses": 6, "playoffs": 1},
                "Jason":  {...},
                ...
            },
            "Thomas": {
                "Nick": {...},
                ...
            }
        }
    }
    """

    rows = get_sheet_values(SHEET_ID, TAB)
    if not rows or len(rows) < 30:
        return {"teams": [], "matchups": {}}

    # -----------------------------------------
    # Extract team names (row 26, columns D -> O)
    # -----------------------------------------
    header_row = rows[25]     # row 26 in sheet
    teams = header_row[3:]    # skip A,B,C

    # Clean up team names (remove blanks)
    teams = [t.strip() for t in teams if t.strip() != ""]

    # Prepare structure
    matchups = {team: {} for team in teams}

    # -----------------------------------------
    # Parse rows 27–37 (each row = an opponent)
    # Column A: opponent name
    # Columns D-O: matchup data e.g. "7-6 (1)"
    # -----------------------------------------
    for r in range(26, 37):   # 27–37 in sheet
        if r >= len(rows):
            break

        row = rows[r]

        if len(row) < 4:
            continue

        opponent = row[0].strip()
        if opponent == "":
            continue

        # Each column corresponds to one team in order
        for i, team in enumerate(teams):
            cell_index = i + 3
            if cell_index >= len(row):
                continue

            cell = row[cell_index].strip()

            if cell == "" or cell == "-":
                continue

            # Format is like: "7-6 (1)" or "5-3"
            wins = losses = playoffs = 0

            # Split "7-6 (1)"
            try:
                # Extract W-L
                wl_part = cell.split("(")[0].strip()
                if "-" in wl_part:
                    wins, losses = wl_part.split("-")
                    wins = int(wins)
                    losses = int(losses)

                # Extract playoff record
                if "(" in cell and ")" in cell:
                    playoffs = int(cell.split("(")[1].replace(")", ""))
            except:
                pass

            matchups[team][opponent] = {
                "wins": wins,
                "losses": losses,
                "playoffs": playoffs
            }

    return {
        "teams": teams,
        "matchups": matchups
    }
