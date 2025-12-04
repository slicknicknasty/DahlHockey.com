let ALL_PLAYERS = [];
let RETRY_TIMER = null;
let UPDATED_AT = null;
let IS_REFRESHING = false;

function normalizeTeamName(name) {
    if (!name) return name;
    const normalized = name.trim().replace(/\s+/g, " ");
    const map = {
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
    };
    const key = normalized.toLowerCase();
    return map[key] || normalized;
}

document.addEventListener("DOMContentLoaded", () => {
    setStatus("Loading players...", false);
    loadPlayers(false);

    const refreshBtn = document.getElementById("playerRefreshBtn");
    if (refreshBtn) {
        refreshBtn.addEventListener("click", () => {
            if (IS_REFRESHING) return;
            IS_REFRESHING = true;
            setStatus("Refreshing player data...", false);
            loadPlayers(true).finally(() => {
                IS_REFRESHING = false;
            });
        });
    }
});

async function loadPlayers(forceRefresh = false) {
    clearTimeout(RETRY_TIMER);

    try {
        const refreshParam = forceRefresh ? "&refresh=1" : "";
        const res = await fetch(`/api/player-search?t=${Date.now()}${refreshParam}`, { cache: "no-store" });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        ALL_PLAYERS = (data.players || []).map(p => ({
            ...p,
            dahlTeam: normalizeTeamName(p.dahlTeam || p.rawTeamName || p.rawTeamAbbrev || ""),
        }));
        UPDATED_AT = data.updated_at || null;

        populateFilters();
        renderPlayers();
        setStatus("", false);

        // If data is older than 5 minutes, trigger a background refresh once.
        if (!forceRefresh && UPDATED_AT) {
            const ageMs = Date.now() - UPDATED_AT * 1000;
            if (ageMs > 5 * 60 * 1000 && !IS_REFRESHING) {
                IS_REFRESHING = true;
                // Fire and forget refresh; when it completes, reload data.
                loadPlayers(true).finally(() => {
                    IS_REFRESHING = false;
                });
            }
        }
    } catch (err) {
        console.error("Failed to load player search data:", err);
        setStatus("Failed to load player data. Retrying in 5s…", true);
        RETRY_TIMER = setTimeout(loadPlayers, 5000);
    }
}

function populateFilters() {
    const teamSelect = document.getElementById("playerTeamFilter");
    const statusSelect = document.getElementById("playerStatusFilter");
    const positionSelect = document.getElementById("playerPositionFilter");

    if (teamSelect && teamSelect.dataset.populated !== "true") {
        const teams = new Set(ALL_PLAYERS.map(p => p.dahlTeam || "Free Agent"));
        teamSelect.innerHTML = `<option value="all">All Teams</option>`;
        [...teams].sort().forEach(t => {
            const opt = document.createElement("option");
            opt.value = t;
            opt.textContent = t;
            teamSelect.appendChild(opt);
        });
        teamSelect.dataset.populated = "true";
    }

    if (statusSelect && statusSelect.dataset.populated !== "true") {
        statusSelect.innerHTML = `
            <option value="all">All Status</option>
            <option value="roster">Roster</option>
            <option value="free_agent">Free Agent</option>
            <option value="stashed">Stashed</option>
        `;
        statusSelect.dataset.populated = "true";
    }

    if (positionSelect && positionSelect.dataset.populated !== "true") {
        const positions = new Set();
        ALL_PLAYERS.forEach(p => (p.positions || []).forEach(pos => positions.add(pos)));
        positionSelect.innerHTML = `<option value="all">All Positions</option>`;
        [...positions].sort().forEach(pos => {
            const opt = document.createElement("option");
            opt.value = pos;
            opt.textContent = pos;
            positionSelect.appendChild(opt);
        });
        positionSelect.dataset.populated = "true";
    }
}

function renderPlayers() {
    const tbody = document.getElementById("playerTableBody");
    const empty = document.getElementById("playerEmpty");
    const updatedLabel = document.getElementById("playerUpdatedLabel");
    if (!tbody) return;

    const searchVal = (document.getElementById("playerSearchInput")?.value || "")
        .toLowerCase()
        .trim();
    const teamVal = document.getElementById("playerTeamFilter")?.value || "all";
    const statusVal = document.getElementById("playerStatusFilter")?.value || "all";
    const posVal = document.getElementById("playerPositionFilter")?.value || "all";

    let filtered = [...ALL_PLAYERS];

    if (searchVal) {
        filtered = filtered.filter(p => {
            return (
                (p.name || "").toLowerCase().includes(searchVal) ||
                (p.dahlTeam || "").toLowerCase().includes(searchVal)
            );
        });
    }

    if (teamVal !== "all") {
        filtered = filtered.filter(p => (p.dahlTeam || "") === teamVal);
    }

    if (statusVal !== "all") {
        filtered = filtered.filter(p => (p.status || "") === statusVal);
    }

    if (posVal !== "all") {
        filtered = filtered.filter(p => (p.positions || []).includes(posVal));
    }

    if (updatedLabel) {
        if (UPDATED_AT) {
            const dt = new Date(UPDATED_AT * 1000);
            const tzString = dt.toLocaleString(undefined, { timeZoneName: "short" });
            updatedLabel.textContent = `Last updated: ${tzString}`;
            updatedLabel.style.display = "block";
        } else {
            updatedLabel.textContent = "";
            updatedLabel.style.display = "none";
        }
    }

    tbody.innerHTML = "";
    if (!filtered.length) {
        if (empty) empty.style.display = "block";
        return;
    }
    if (empty) empty.style.display = "none";

        filtered
            .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
            .forEach(p => {
                const positions = (p.positions || []).map(pos => pos.toUpperCase());
                const tr = document.createElement("tr");
            tr.innerHTML = `
                <td>${p.name || ""}</td>
                <td>${positions.length ? positions.join(", ") : "—"}</td>
                <td>${p.nhlTeam || ""}</td>
                <td>${p.dahlTeam || ""}</td>
                <td><span class="status-pill ${p.status || ""}">${formatStatus(p.status)}</span></td>
            `;
            tbody.appendChild(tr);
        });
}

function formatStatus(status) {
    if (status === "free_agent") return "Free Agent";
    if (status === "stashed") return "Stashed";
    return "Roster";
}

function setStatus(message, isError) {
    const statusEl = document.getElementById("playerStatus");
    if (!statusEl) return;
    if (!message) {
        statusEl.textContent = "";
        statusEl.style.display = "none";
        return;
    }
    statusEl.textContent = message;
    statusEl.style.display = "block";
    statusEl.className = isError ? "player-search-error" : "player-search-empty";
}

// Attach filter listeners
document.addEventListener("DOMContentLoaded", () => {
    ["playerSearchInput", "playerTeamFilter", "playerStatusFilter", "playerPositionFilter"].forEach(
        id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener("input", renderPlayers);
                el.addEventListener("change", renderPlayers);
            }
        }
    );
});
