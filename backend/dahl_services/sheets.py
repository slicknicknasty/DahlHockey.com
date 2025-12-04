from typing import Dict

from google.oauth2 import service_account
from googleapiclient.discovery import build

SERVICE_ACCOUNT_FILE = "/etc/dahl-backend/dahl-service-account.json"

credentials = service_account.Credentials.from_service_account_file(
    SERVICE_ACCOUNT_FILE,
    scopes=["https://www.googleapis.com/auth/spreadsheets.readonly"]
)

service = build("sheets", "v4", credentials=credentials)
sheet_api = service.spreadsheets()

OWNERS = [
    "Nick", "Brandon", "Gaurav", "Thomas", "Jason", "Benton",
    "Luke", "Aiden", "Pat", "Will", "Ryan", "Shap"
]

OWNER_ALIASES = {
    "NA": "Nick",
    "BG": "Brandon",
    "GS": "Gaurav",
    "TC": "Thomas",
    "JW": "Jason",
    "BC": "Benton",
    "LH": "Luke",
    "AH": "Aiden",
    "PJ": "Pat",
    "WK": "Willem",
    "Will": "Willem",
    "RH": "Ryan",
    "Shap": "Tyler",
    "TS": "Tyler",
}
_OWNER_ALIAS_LOOKUP = {key.lower(): value for key, value in OWNER_ALIASES.items()}

def get_sheet_values(spreadsheet_id: str, range_name: str):
    result = sheet_api.values().get(
        spreadsheetId=spreadsheet_id,
        range=range_name
    ).execute()

    return result.get("values", [])

def get_first_name_team_map(spreadsheet_id: str, sheet_name: str) -> Dict[str, str]:
    """
    Return a mapping of first-name (column A) to team name (column B)
    from the requested sheet.
    """
    rows = get_sheet_values(spreadsheet_id, f"'{sheet_name}'!A:B")
    teams: Dict[str, str] = {}

    for row in rows[1:13]:  # process rows 2-13 only
        if len(row) < 2:
            continue

        name = (row[0] or "").strip()
        team = (row[1] or "").strip()

        if not name or not team:
            continue

        first_name = name.split()[0]
        if team.lower() == first_name.lower():
            continue

        teams[first_name] = team

    return teams

def resolve_owner_key(owner: str) -> str:
    if not owner:
        return ""

    first_name = owner.strip().split()[0]
    canonical = _OWNER_ALIAS_LOOKUP.get(first_name.lower())
    if canonical:
        return canonical

    canonical = _OWNER_ALIAS_LOOKUP.get(owner.strip().lower())
    return canonical or first_name

def owner_to_team(owner: str, team_lookup: Dict[str, str]) -> str:
    canonical = resolve_owner_key(owner)
    if not canonical:
        return owner.strip() if owner else ""

    return team_lookup.get(canonical, owner.strip())
