// === STASHES PAGE SCRIPT === //

document.addEventListener("DOMContentLoaded", () => {
    initializeStashPage();
});

let stashData = [];
let currentSort = { column: null, direction: "asc" };
let currentSearchTerm = "";
let teamNames = [];
let activeTeamFilter = null;
let STASH_RETRY_TIMER = null;

function initializeStashPage() {
    const searchInput = document.getElementById("stashSearch");
    if (searchInput) {
        currentSearchTerm = searchInput.value ?? "";
        searchInput.addEventListener("input", handleSearchInput);
    }

    const resetButton = document.getElementById("resetSort");
    if (resetButton) {
        resetButton.addEventListener("click", resetSort);
    }

    loadStashes();
}

async function loadStashes() {
    const container = document.getElementById("stashes-container");

    try {
        const res = await fetch("/api/stashes");
        if (!res.ok) {
            throw new Error("Failed to load stashes");
        }

        const data = await res.json();
        const stashes = data.stashes;
        teamNames = Array.isArray(data.teams) ? Array.from(new Set(data.teams.filter(Boolean))) : [];
        teamNames.sort((a, b) => a.localeCompare(b));

        if (!stashes || stashes.length === 0) {
            container.innerHTML = "<p>No stash data returned.</p>";
            return;
        }

        stashData = [...stashes];
        renderTeamButtons();
        refreshStashTable();
        clearTimeout(STASH_RETRY_TIMER);

    } catch (err) {
        container.innerHTML = "<p>Failed to load stashes. Retrying...</p>";
        console.error("Stash load error:", err);
        clearTimeout(STASH_RETRY_TIMER);
        STASH_RETRY_TIMER = setTimeout(loadStashes, 5000);
    }
}

function refreshStashTable() {
    if (!stashData.length) return;

    const filtered = getFilteredStashes();
    const sorted = getSortedStashes(filtered);
    renderStashTable(sorted);
}

function getFilteredStashes() {
    const term = getSearchTerm();

    if (!term) {
        return [...stashData];
    }

    return stashData.filter(stash => {
        const haystack = [
            stash.name,
            stash.league,
            stash.eligible,
            stash.owner
        ]
            .map(text => (text ?? "").toString().toLowerCase())
            .join(" ");

        return haystack.includes(term);
    });
}

function getSearchTerm() {
    return currentSearchTerm.trim().toLowerCase();
}

function renderStashTable(stashes) {
    const container = document.getElementById("stashes-container");
    if (!container) return;

    let html = `
        <table id="stashTable" class="stash-table">
            <thead>
                <tr>
                    <th data-column="0"><span class="sort-label">Name <span class="sort-arrow" aria-hidden="true">↕</span></span></th>
                    <th data-column="1"><span class="sort-label">League <span class="sort-arrow" aria-hidden="true">↕</span></span></th>
                    <th data-column="2"><span class="sort-label">Eligible Through <span class="sort-arrow" aria-hidden="true">↕</span></span></th>
                    <th data-column="3"><span class="sort-label">Owner <span class="sort-arrow" aria-hidden="true">↕</span></span></th>
                </tr>
            </thead>
            <tbody>
    `;

    for (const s of stashes) {
        html += `
            <tr>
                <td><a class="player-link" href="https://dobberprospects.com/player/${encodeURIComponent(s.name.replace(/ /g, '-').toLowerCase())}/" target="_blank">${s.name}</a></td>
                <td>${s.league}</td>
                <td>${s.eligible ?? ""}</td>
                <td>${s.owner}</td>
            </tr>
        `;
    }

    html += `
            </tbody>
        </table>
    `;

    container.innerHTML = html;

    bindSortHandlers();
    updateSortIndicators();
}

function bindSortHandlers() {
    const headers = document.querySelectorAll("#stashTable thead th");
    headers.forEach(th => {
        th.addEventListener("click", () => {
            const column = Number(th.dataset.column);
            sortTable(column);
        });
    });
}

function handleSearchInput(event) {
    currentSearchTerm = event.target.value;
    if (activeTeamFilter) {
        activeTeamFilter = null;
        updateTeamButtonStates();
    }
    refreshStashTable();
}

function sortTable(column) {
    const direction = currentSort.column === column && currentSort.direction === "asc" ? "desc" : "asc";
    currentSort = { column, direction };
    refreshStashTable();
}

function getSortedStashes(stashes) {
    if (currentSort.column === null) {
        return stashes;
    }

    const sorted = [...stashes];
    const { column, direction } = currentSort;

    sorted.sort((a, b) => {
        const aValue = getSortableValue(a, column);
        const bValue = getSortableValue(b, column);
        if (aValue === bValue) return 0;
        if (aValue < bValue) return direction === "asc" ? -1 : 1;
        return direction === "asc" ? 1 : -1;
    });

    return sorted;
}

function getSortableValue(stash, column) {
    let value = "";

    switch (column) {
        case 0:
            value = stash.name;
            break;
        case 1:
            value = stash.league;
            break;
        case 2:
            value = stash.eligible;
            break;
        case 3:
            value = stash.owner;
            break;
        default:
            value = "";
    }

    return (value ?? "").toString().toLowerCase();
}

function resetSort() {
    currentSearchTerm = "";
    currentSort = { column: null, direction: "asc" };
    activeTeamFilter = null;

    const searchInput = document.getElementById("stashSearch");
    if (searchInput) {
        searchInput.value = "";
    }

    refreshStashTable();
    updateTeamButtonStates();
}

function updateSortIndicators() {
    const headers = document.querySelectorAll("#stashTable thead th");

    headers.forEach((th, idx) => {
        const arrow = th.querySelector(".sort-arrow");
        th.classList.remove("sorted-asc", "sorted-desc");

        if (currentSort.column === idx) {
            const isAsc = currentSort.direction === "asc";
            th.classList.add(isAsc ? "sorted-asc" : "sorted-desc");
            if (arrow) {
                arrow.textContent = isAsc ? "▲" : "▼";
            }
        } else if (arrow) {
            arrow.textContent = "↕";
        }
    });
}

function renderTeamButtons() {
    const container = document.getElementById("teamFilters");
    if (!container) return;

    const names = teamNames.filter(Boolean);

    if (!names.length) {
        container.innerHTML = "";
        container.style.display = "none";
        return;
    }

    container.style.display = "";
    container.innerHTML = "";

    names.forEach(team => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.team = team;
        button.textContent = team;
        button.addEventListener("click", () => handleTeamButtonClick(team));
        container.appendChild(button);
    });

    updateTeamButtonStates();
}

function handleTeamButtonClick(team) {
    if (activeTeamFilter === team) {
        return;
    }

    activeTeamFilter = team;
    currentSearchTerm = team;

    const searchInput = document.getElementById("stashSearch");
    if (searchInput) {
        searchInput.value = team;
    }

    refreshStashTable();
    updateTeamButtonStates();
}

function updateTeamButtonStates() {
    const container = document.getElementById("teamFilters");
    if (!container) return;

    const buttons = container.querySelectorAll("button");
    buttons.forEach(button => {
        button.classList.toggle("active", button.dataset.team === activeTeamFilter);
    });
}
