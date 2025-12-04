from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routers import stashes, trades, draftinfo, trophies, player_search

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/debug-paths")
def debug_paths():
    import os
    import routers.stashes as s
    import services.sheets as sh

    return {
        "cwd": os.getcwd(),
        "main_file": __file__,
        "stashes_router_file": s.__file__,
        "sheets_service_file": sh.__file__,
    }


# Register routers
app.include_router(stashes.router)
app.include_router(trades.router)
app.include_router(draftinfo.router)
app.include_router(trophies.router)
app.include_router(player_search.router)
