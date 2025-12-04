// === Draft Info Page Script === //

document.addEventListener("DOMContentLoaded", () => {
    loadDraftInfo();
    setupLedgerTabs();
});

let DRAFT_RETRY_TIMER = null;
let LEDGER_RETRY_TIMER = null;

let DRAFT_ORDER = [];
let DRAFT_YEARS = [];
let ACTIVE_DRAFT_YEAR = null;
let LEDGER_PICKS = [];
let CURRENT_LEDGER_YEAR = null;
let LEDGER_SORT = { column: null, direction: "asc" };
let DRAFT_LAST_UPDATED = "";

// --------- Draft Capital (main sheet) ---------- //

async function loadDraftInfo() {
    const yearFiltersContainer = document.getElementById("draft-year-filters");
    const matrixContainer = document.getElementById("draft-matrix");
    const conditionsContainer = document.getElementById("draft-conditions");
    const extraContainer = document.getElementById("draft-extra");

    try {
        const res = await fetch("/api/draftinfo");
        if (!res.ok) {
            throw new Error("Failed to load draft info");
        }

        const data = await res.json();
        const { order, years, conditions, extraPicks, lastUpdated } = data;

        DRAFT_ORDER = order || [];
        DRAFT_LAST_UPDATED = lastUpdated || "";
        DRAFT_YEARS = years || [];
        ACTIVE_DRAFT_YEAR = getDefaultDraftYear(DRAFT_YEARS);

        renderDraftYearButtons(yearFiltersContainer, DRAFT_YEARS);
        updateDraftUpdatedLabel();
        renderCombinedDraftTable(matrixContainer);
        renderDraftConditions(conditionsContainer, conditions);
        const pickSummary = computePickSummaryFromYears(DRAFT_YEARS);
        renderExtraPicks(extraContainer, pickSummary.length ? pickSummary : extraPicks);

        clearTimeout(DRAFT_RETRY_TIMER);
    } catch (err) {
        console.error("Error loading draft info:", err);
        matrixContainer.innerHTML = "<p>Failed to load draft info. Retrying...</p>";
        clearTimeout(DRAFT_RETRY_TIMER);
        DRAFT_RETRY_TIMER = setTimeout(loadDraftInfo, 5000);
    }
}

function getDefaultDraftYear(years) {
    const validYears = years
        .map(y => y && y.year)
        .filter(Boolean)
        .sort((a, b) => a - b);

    if (!validYears.length) return null;
    if (validYears.includes(2026)) return 2026;
    return validYears[validYears.length - 1];
}

function renderDraftYearButtons(container, years) {
    if (!container) return;

    const upcomingYears = [...years]
        .map(y => y && y.year)
        .filter(Boolean)
        .sort((a, b) => a - b)
        .slice(-3);

    if (!upcomingYears.length) {
        container.innerHTML = "";
        return;
    }

    if (!ACTIVE_DRAFT_YEAR || !upcomingYears.includes(ACTIVE_DRAFT_YEAR)) {
        ACTIVE_DRAFT_YEAR = upcomingYears[upcomingYears.length - 1];
    }

    container.innerHTML = `
        <div class="draft-ledger-tabs draft-year-tabs">
            ${upcomingYears.map(year => `
                <button class="${year === ACTIVE_DRAFT_YEAR ? "active" : ""}" data-year="${year}">
                    ${year}
                </button>
            `).join("")}
        </div>
    `;

    container.querySelectorAll("button").forEach(button => {
        button.addEventListener("click", () => {
            const year = Number(button.dataset.year);
            if (year === ACTIVE_DRAFT_YEAR) return;
            ACTIVE_DRAFT_YEAR = year;
            renderDraftYearButtons(container, years);
            renderCombinedDraftTable(document.getElementById("draft-matrix"));
        });
    });
}

function renderCombinedDraftTable(container) {
    if (!container) return;

    const sortedYears = [...DRAFT_YEARS].sort((a, b) => (b.year || 0) - (a.year || 0));
    const selectedYear = sortedYears.find(y => y.year === ACTIVE_DRAFT_YEAR) || sortedYears[0] || null;

    if (!selectedYear) {
        container.innerHTML = "<p>No pick ownership data.</p>";
        return;
    }
    const roundsByNumber = {};
    selectedYear.rounds.forEach(r => {
        const key = r.round || extractRoundNumber(r.label);
        if (!key) return;
        roundsByNumber[key] = r;
    });

    const getPickOwner = (roundNum, ownerName) => {
        const round = roundsByNumber[roundNum];
        if (!round || !round.picks) return "—";
        const target = normalizeName(ownerName);
        if (!target) return "—";
        const matches = round.picks.filter(p => {
            return normalizeName(p.originalTeam || p.originalOwner) === target;
        });
        if (!matches.length) return "—";
        return matches.map(p => p.currentTeam || p.currentOwner).join(", ");
    };

    let html = `
        <h2>${selectedYear.year} Draft Overview</h2>
        <table class="draft-table">
            <thead>
                <tr>
                    <th>Order</th>
                    <th>Team</th>
                    <th>Round 1 Pick Owner</th>
                    <th>Round 2 Pick Owner</th>
                </tr>
            </thead>
            <tbody>
    `;

    DRAFT_ORDER.forEach(row => {
        html += `
            <tr>
                <td>${row.display || row.slot || ""}</td>
                <td>${row.team || row.owner || ""}</td>
                <td>${getPickOwner(1, row.team || row.owner)}</td>
                <td>${getPickOwner(2, row.team || row.owner)}</td>
            </tr>
        `;
    });

    html += `
            </tbody>
        </table>
    `;

    container.innerHTML = html;
}

function normalizeName(value) {
    return (value || "").toString().trim().toLowerCase();
}

function extractRoundNumber(label) {
    if (!label) return null;
    const match = label.match(/(\d+)/);
    return match ? Number(match[1]) : null;
}

function renderDraftConditions(container, conditions) {
    if (!conditions || conditions.length === 0) {
        container.innerHTML = "";
        return;
    }

    let html = `<h2>Conditional Picks</h2><ul class="conditions-list">`;

    conditions.forEach(c => {
        const label = c.label.replace(/conditional/i, "").trim();
        html += `
            <li class="condition-item" title="${escapeHtml(c.text || "")}">
                <strong>${label}</strong>
                <span class="condition-hint">ⓘ</span>
                <span class="condition-text">${c.text}</span>
            </li>
        `;
    });

    html += `</ul>`;
    container.innerHTML = html;
}

function renderExtraPicks(container, extraPicks) {
    if (!extraPicks || extraPicks.length === 0) {
        container.innerHTML = "";
        return;
    }

    const sortedYears = [...extraPicks].sort((a, b) => (a.year || 0) - (b.year || 0));
    const displayedYears = sortedYears.slice(-3);

    let html = `<h2>Yearly Pick Summary</h2><div class="extra-picks">`;

    displayedYears.forEach(yearEntry => {
        if (!yearEntry || !yearEntry.entries || !yearEntry.entries.length) return;
        html += `<div class="extra-year"><h3>${yearEntry.year}</h3><ul>`;
        yearEntry.entries.forEach(entry => {
            const teams = (entry.teams || []).join(", ");
            html += `<li><strong>- ${entry.count}:</strong> ${teams}</li>`;
        });
        html += `</ul></div>`;
    });

    html += `</div>`;
    container.innerHTML = html;
}

function escapeHtml(value) {
    return (value || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function updateDraftUpdatedLabel() {
    const label = document.getElementById("draft-updated-label");
    if (!label) return;
    if (!DRAFT_LAST_UPDATED) {
        label.textContent = "";
    } else {
        label.textContent = `Updated ${DRAFT_LAST_UPDATED}`;
    }
}

function computePickSummaryFromYears(years) {
    if (!Array.isArray(years)) return [];

    const summary = [];

    years.forEach(yearEntry => {
        const year = yearEntry && yearEntry.year;
        if (!year) return;
        const counts = {};

        (yearEntry.rounds || []).forEach(roundEntry => {
            (roundEntry.picks || []).forEach(pick => {
                const team = pick.currentTeam || pick.currentOwner;
                if (!team) return;
                counts[team] = (counts[team] || 0) + 1;
            });
        });

        const entries = Object.entries(counts)
            .sort((a, b) => b[1] - a[1])
            .reduce((acc, [team, count]) => {
                const existing = acc.find(item => item.count === count);
                if (existing) {
                    existing.teams.push(team);
                } else {
                    acc.push({ count, teams: [team] });
                }
                return acc;
            }, [])
            .map(entry => ({
                count: entry.count,
                teams: entry.teams.sort(),
            }));

        if (entries.length) {
            summary.push({ year, entries });
        }
    });

    return summary;
}

// --------- Draft Ledger Tabs ---------- //

function setupLedgerTabs() {
    const tabs = document.querySelectorAll(".draft-ledger-tab");
    if (!tabs || tabs.length === 0) return;

    const searchInput = document.getElementById("ledgerSearch");
    if (searchInput) {
        searchInput.addEventListener("input", renderLedgerTable);
    }

    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            const year = tab.dataset.year;

            tabs.forEach(t => t.classList.remove("active"));
            tab.classList.add("active");

            loadLedgerForYear(year);
        });
    });

    // Default: 2025
    const defaultTab = document.querySelector('.draft-ledger-tab[data-year="2025"]');
    if (defaultTab) {
        defaultTab.classList.add("active");
        loadLedgerForYear("2025");
    }
}

async function loadLedgerForYear(year) {
    const container = document.getElementById("draft-ledger-container");
    if (!container) return;

    try {
        const res = await fetch(`/api/draft-ledger/${year}`);
        if (!res.ok) {
            throw new Error("Failed to load ledger");
        }

        const data = await res.json();
        LEDGER_PICKS = data.picks || [];
        CURRENT_LEDGER_YEAR = data.year ?? year;
        LEDGER_SORT = { column: null, direction: "asc" };
        const searchInput = document.getElementById("ledgerSearch");
        if (searchInput) {
            searchInput.value = "";
        }
        renderLedgerTable();
        clearTimeout(LEDGER_RETRY_TIMER);

    } catch (err) {
        console.error("Error loading ledger:", err);
        container.innerHTML = "<p>Failed to load draft ledger. Retrying...</p>";
        clearTimeout(LEDGER_RETRY_TIMER);
        LEDGER_RETRY_TIMER = setTimeout(() => loadLedgerForYear(year), 5000);
    }
}

function renderLedgerTable() {
    const container = document.getElementById("draft-ledger-container");
    if (!container) return;

    if (!LEDGER_PICKS.length) {
        container.innerHTML = "<p>No draft ledger entries for this selection.</p>";
        return;
    }

    const searchInput = document.getElementById("ledgerSearch");
    const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

    const columns = getLedgerColumns();

    let rows = LEDGER_PICKS.filter(p => {
        const haystack = [
            p.year,
            p.round,
            p.pick,
            p.team || p.owner,
            p.player,
            p.position,
            p.nhlTeam,
            p.summary
        ].filter(Boolean).join(" ").toLowerCase();
        return haystack.includes(query);
    });

    if (LEDGER_SORT.column) {
        const { column, direction } = LEDGER_SORT;
        const multiplier = direction === "asc" ? 1 : -1;
        rows.sort((a, b) => {
            const aVal = columns[column].value(a);
            const bVal = columns[column].value(b);

            if (!isNaN(aVal) && !isNaN(bVal)) {
                return (Number(aVal) - Number(bVal)) * multiplier;
            }

            const aStr = String(aVal).toLowerCase();
            const bStr = String(bVal).toLowerCase();

            if (aStr < bStr) return -1 * multiplier;
            if (aStr > bStr) return 1 * multiplier;
            return 0;
        });
    }

    const headerHtml = columns.map((col, idx) => `
        <th data-sort-key="${idx}">
            <span class="sort-label">
                ${col.label}
                <span class="sort-arrow">
                    ${LEDGER_SORT.column === idx ? (LEDGER_SORT.direction === "asc" ? "▲" : "▼") : "↕"}
                </span>
            </span>
        </th>
    `).join("");

    const bodyHtml = rows.map(p => `
        <tr>
            ${columns.map(col => `<td>${col.render(p)}</td>`).join("")}
        </tr>
    `).join("");

    container.innerHTML = `
        <table class="draft-table">
            <thead>
                <tr>${headerHtml}</tr>
            </thead>
            <tbody>
                ${bodyHtml}
            </tbody>
        </table>
    `;

    container.querySelectorAll("th[data-sort-key]").forEach(th => {
        th.addEventListener("click", () => {
            const key = Number(th.dataset.sortKey);
            if (LEDGER_SORT.column === key) {
                LEDGER_SORT.direction = LEDGER_SORT.direction === "asc" ? "desc" : "asc";
            } else {
                LEDGER_SORT = { column: key, direction: "asc" };
            }
            renderLedgerTable();
        });
    });
}

function getLedgerColumns() {
    const columns = [
        {
            label: "Round",
            value: p => p.round ?? "",
            render: p => p.round ?? ""
        },
        {
            label: "Pick",
            value: p => p.pick ?? "",
            render: p => p.pick ?? ""
        },
        {
            label: "Team",
            value: p => (p.team || p.owner || "").toLowerCase(),
            render: p => p.team || p.owner || ""
        },
        {
            label: "Player",
            value: p => p.player || "",
            render: p => p.player || ""
        },
        {
            label: "Position",
            value: p => p.position || "",
            render: p => p.position || ""
        },
        {
            label: "NHL Team",
            value: p => p.nhlTeam || "",
            render: p => p.nhlTeam || ""
        }
    ];

    if (CURRENT_LEDGER_YEAR === "all") {
        columns.unshift({
            label: "Year",
            value: p => p.year || "",
            render: p => p.year || ""
        });
    }

    return columns;
}
