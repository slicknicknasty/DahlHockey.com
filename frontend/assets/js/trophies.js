// === TROPHIES PAGE SCRIPT === //

let ALL_TROPHIES = [];
let ALL_OWNERS = [];
let ACTIVE_TEAM_FILTER = "all";
let TROPHY_RETRY_TIMER = null;
let FILTERS_INITIALIZED = false;
const TEAM_PLAYOFF_COUNTS = {};

document.addEventListener("DOMContentLoaded", () => {
    loadTrophies();
});

async function loadTrophies() {
    const grid = document.getElementById("trophy-grid");
    const summary = document.getElementById("owner-summary");
    const empty = document.getElementById("trophy-empty");

    try {
        const res = await fetch("/api/trophies");
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }

        const data = await res.json();
        const parsed = partitionPlayoffTrophies(data.trophies || []);
        ALL_TROPHIES = parsed.trophies;
        Object.keys(TEAM_PLAYOFF_COUNTS).forEach(key => delete TEAM_PLAYOFF_COUNTS[key]);
        Object.assign(TEAM_PLAYOFF_COUNTS, parsed.playoffCounts);
        ALL_OWNERS = data.owners || [];

        renderOwnerSummary(ALL_OWNERS);
        setupFilters(ALL_TROPHIES);
        applyFilters();

        clearTimeout(TROPHY_RETRY_TIMER);
        if (empty) empty.style.display = "none";
    } catch (err) {
        console.error("Error loading trophies:", err);
        showTrophyError(
            "Failed to load trophies. Retrying…",
            grid,
            summary,
            empty
        );
        clearTimeout(TROPHY_RETRY_TIMER);
        TROPHY_RETRY_TIMER = setTimeout(loadTrophies, 5000);
    }
}

function showTrophyError(message, grid, summary, empty) {
    if (grid) {
        grid.innerHTML = `<p class="trophy-error">${message}</p>`;
    }
    if (summary) {
        summary.innerHTML = `<p class="trophy-error">Loading team summary…</p>`;
    }
    if (empty) {
        empty.textContent = message;
        empty.style.display = "block";
    }
}

// --- Owner Summary ---

function renderOwnerSummary(owners) {
    const container = document.getElementById("owner-summary");
    if (!container) return;

    if (!owners || owners.length === 0) {
        container.innerHTML = "";
        return;
    }

    container.innerHTML = "";

    owners.forEach(owner => {
        const card = document.createElement("div");
        card.className = "owner-card";

        const vs = owner.victory_shares != null ? owner.victory_shares : "—";
        const avg = owner.avg_points != null ? owner.avg_points.toFixed(1) : "—";
        const total = owner.total_points != null ? owner.total_points.toFixed(1) : "—";
        const teamName = owner.team || owner.name;

        card.dataset.team = teamName.toLowerCase();
        const playoffInfo = TEAM_PLAYOFF_COUNTS[teamName.toLowerCase()];

        card.innerHTML = `
            <h3>${teamName}</h3>
            ${renderMetricRow("Victory Shares", vs, "metric-vs")}
            ${renderMetricRow("Avg Points/Season", avg, "metric-avg")}
            ${renderMetricRow("Total Points", total, "metric-total")}
            ${
                playoffInfo
                    ? renderMetricRow("Playoff Appearances", `${playoffInfo.count}x`, "metric-playoffs")
                    : ""
            }
        `;

        card.addEventListener("click", () => handleTeamFilterClick(teamName));

        if (
            ACTIVE_TEAM_FILTER !== "all" &&
            card.dataset.team === ACTIVE_TEAM_FILTER
        ) {
            card.classList.add("active");
        }

        container.appendChild(card);
    });
}

function handleTeamFilterClick(teamName) {
    const normalized = teamName.toLowerCase();
    if (ACTIVE_TEAM_FILTER === normalized) {
        ACTIVE_TEAM_FILTER = "all";
    } else {
        ACTIVE_TEAM_FILTER = normalized;
    }

    document.querySelectorAll(".owner-card").forEach(card => {
        card.classList.toggle("active", card.dataset.team === ACTIVE_TEAM_FILTER);
    });

    applyFilters();
}

function renderMetricRow(label, value, cls) {
    return `
        <p class="metric ${cls}">
            <span class="metric-label">${label}</span>
            <span class="metric-value">${value}</span>
        </p>
    `;
}

// --- Filters ---

function setupFilters(trophies) {
    const seasons = new Set();
    const labels = new Set();

    trophies.forEach(t => {
        if (t.season) seasons.add(t.season);
        if (t.label) labels.add(t.label);
    });

    const seasonSelect = document.getElementById("seasonFilter");
    if (seasonSelect && !FILTERS_INITIALIZED) {
        seasonSelect.innerHTML = `<option value="all">All Seasons</option>`;
        [...seasons]
            .sort()
            .reverse()
            .forEach(season => {
                const opt = document.createElement("option");
                opt.value = season;
                opt.textContent = season;
                seasonSelect.appendChild(opt);
            });
        seasonSelect.addEventListener("change", applyFilters);
    }

    const trophySelect = document.getElementById("trophyFilter");
    if (trophySelect && !FILTERS_INITIALIZED) {
        trophySelect.innerHTML = `<option value="all">All Awards</option>`;
        [...labels]
            .sort()
            .forEach(label => {
                const opt = document.createElement("option");
                opt.value = label;
                opt.textContent = label;
                trophySelect.appendChild(opt);
            });
        trophySelect.addEventListener("change", () => {
            if (trophySelect.value !== "all") {
                ACTIVE_TEAM_FILTER = "all";
                document.querySelectorAll(".owner-card").forEach(card => card.classList.remove("active"));
            }
            applyFilters();
        });
    }

    const searchInput = document.getElementById("trophySearch");
    if (searchInput && !FILTERS_INITIALIZED) {
        searchInput.addEventListener("input", () => {
            if (searchInput._timer) clearTimeout(searchInput._timer);
            searchInput._timer = setTimeout(applyFilters, 120);
        });
    }

    FILTERS_INITIALIZED = true;
}

// --- Apply filters & render grid ---

function applyFilters() {
    const grid = document.getElementById("trophy-grid");
    const empty = document.getElementById("trophy-empty");
    if (!grid) return;

    const seasonSelect = document.getElementById("seasonFilter");
    const trophySelect = document.getElementById("trophyFilter");
    const searchInput = document.getElementById("trophySearch");

    const seasonVal = seasonSelect ? seasonSelect.value : "all";
    const trophyVal = trophySelect ? trophySelect.value : "all";
    const q = (searchInput ? searchInput.value : "").toLowerCase().trim();

    let filtered = [...ALL_TROPHIES];

    if (seasonVal !== "all") {
        filtered = filtered.filter(t => t.season === seasonVal);
    }

    if (trophyVal !== "all") {
        filtered = filtered.filter(t => t.label === trophyVal);
    }

    if (ACTIVE_TEAM_FILTER !== "all" && trophyVal === "all") {
        filtered = filtered.filter(t => {
            const teamName = (t.team || t.owner || "").toLowerCase();
            return teamName === ACTIVE_TEAM_FILTER;
        });
    }

    if (q) {
        filtered = filtered.filter(t => {
            const owner = (t.owner || "").toLowerCase();
            const team = (t.team || "").toLowerCase();
            const season = (t.season || "").toLowerCase();
            const label = (t.label || "").toLowerCase();
            const raw = (t.raw || "").toLowerCase();
            return (
                owner.includes(q) ||
                team.includes(q) ||
                season.includes(q) ||
                label.includes(q) ||
                raw.includes(q)
            );
        });
    }

    filtered.sort((a, b) => {
        const priA = getTrophyPriority(a.label);
        const priB = getTrophyPriority(b.label);

        if (priA.priority !== priB.priority) {
            return priA.priority - priB.priority;
        }

        if (priA.priority === 5 && priA.playoffCount !== priB.playoffCount) {
            return priB.playoffCount - priA.playoffCount;
        }

        const seasonCompare = compareSeasonsDesc(a.season || "", b.season || "");
        if (seasonCompare !== 0) return seasonCompare;

        const la = (a.label || "").toLowerCase();
        const lb = (b.label || "").toLowerCase();
        if (la !== lb) return la.localeCompare(lb);

        const ta = (a.team || a.owner || "").toLowerCase();
        const tb = (b.team || b.owner || "").toLowerCase();
        return ta.localeCompare(tb);
    });

    grid.innerHTML = "";

    if (!filtered.length) {
        if (empty) empty.style.display = "block";
        return;
    } else if (empty) {
        empty.style.display = "none";
    }

    filtered.forEach(t => {
        const card = document.createElement("div");
        card.className = "trophy-card";

        const displayLabel = formatTrophyLabel(t);
        if (!displayLabel) return;

        const titleClass = getTitleColorClass(displayLabel);

        card.innerHTML = `
            <div class="trophy-card-header">
                <div class="trophy-card-info">
                    <div class="trophy-card-title ${titleClass}">${displayLabel}</div>
                    <div class="trophy-card-team">${t.team || t.owner}</div>
                </div>
            </div>
        `;

        grid.appendChild(card);
    });
}

function getTrophyPriority(label) {
    const normalized = (label || "").toLowerCase();
    if (!normalized) return { priority: 99, playoffCount: 0 };

    if (normalized.includes("champ") && !normalized.includes("pf")) {
        return { priority: 1, playoffCount: 0 };
    }
    if (normalized.includes("pf")) {
        return { priority: 2, playoffCount: 0 };
    }
    if (normalized.includes("runner")) {
        return { priority: 3, playoffCount: 0 };
    }
    if (normalized.includes("3rd") || normalized.includes("third")) {
        return { priority: 4, playoffCount: 0 };
    }

    const playoffMatch = normalized.match(/(\d+)\s*x\s*playoff/);
    if (playoffMatch) {
        return { priority: 5, playoffCount: parseInt(playoffMatch[1], 10) || 0 };
    }

    return { priority: 6, playoffCount: 0 };
}

function getTitleColorClass(label) {
    const normalized = (label || "").toLowerCase();
    if (normalized.includes("champ") && !normalized.includes("pf")) {
        return "champ";
    }
    if (
        normalized.includes("pf") ||
        normalized.includes("points-for") ||
        normalized.includes("points for")
    ) {
        return "pf";
    }
    if (normalized.includes("runner")) {
        return "runnerup";
    }
    if (normalized.includes("3rd") || normalized.includes("third")) {
        return "third";
    }
    if (normalized.includes("playoff")) {
        return "playoff";
    }
    if (normalized.includes("division")) {
        return "division";
    }
    return "";
}

function formatTrophyLabel(trophy) {
    const rawLabel = (trophy.label || "").trim();
    const season = trophy.season || "";
    const normalized = rawLabel.toLowerCase();

    if (!rawLabel || normalized === "null") {
        return "";
    }

    if (normalized.includes("champ") && !normalized.includes("pf")) {
        return season ? `${season} DAHL Champion` : "DAHL Champion";
    }

    if (normalized.includes("pf")) {
        return season ? `${season} Points-For Leader` : "Points-For Leader";
    }

    if (normalized.includes("runner")) {
        return season ? `${season} DAHL Runner Up` : "DAHL Runner Up";
    }

    if (normalized.includes("3rd") || normalized.includes("third")) {
        return season ? `${season} DAHL 3rd Place` : "DAHL 3rd Place";
    }

    if (normalized.includes("division champ")) {
        const divisionMap = {
            "alex rusnak": "Alex Rusnak",
            "marcus hector": "Marcus Hector",
            "exxon": "Exxon",
            "tb12": "TB12",
            "crypto": "Crypto",
            "hydroflask": "Hydroflask"
        };
        const match = rawLabel.match(/division champ\s*\{?([^}]*)\}?/i);
        const divisionKey = match && match[1] ? match[1].trim() : "";
        const divisionNormalized = divisionKey.toLowerCase();
        const division = divisionMap[divisionNormalized] || divisionKey;
        const divisionPart = division ? ` (${division})` : "";
        return season
            ? `${season} Division Champ${divisionPart}`
            : `Division Champ${divisionPart}`;
    }

    return season ? `${season} ${rawLabel}` : rawLabel;
}

function partitionPlayoffTrophies(trophies) {
    const remaining = [];
    const playoffCounts = {};

    trophies.forEach(t => {
        const label = (t.label || "").toLowerCase();
        const match = label.match(/(\d+)\s*x\s*playoff/);
        if (match) {
            const count = parseInt(match[1], 10) || 0;
            const teamKey = (t.team || t.owner || "").toLowerCase();
            if (teamKey) {
                playoffCounts[teamKey] = { count, raw: t.label };
            }
        } else {
            remaining.push(t);
        }
    });

    return { trophies: remaining, playoffCounts };
}

function compareSeasonsDesc(sa, sb) {
    if (!sa && !sb) return 0;
    if (!sa) return 1;
    if (!sb) return -1;
    return sb.localeCompare(sa);
}
