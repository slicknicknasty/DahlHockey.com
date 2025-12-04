// === TRADES PAGE === //

let ALL_TRADES = [];
let ALL_SEASONS = [];
let CURRENT_SEASON = "";
let FILTERED_VIEW = "current";
let SELECTED_PREVIOUS_SEASON = null;
let TRADE_TOTALS = [];
let TRADE_RETRY_TIMER = null;

async function initTradesPage() {
    const searchInput = document.getElementById("tradeSearch");
    if (searchInput) {
        searchInput.addEventListener("input", filterTrades);
    }

    document.querySelectorAll(".trade-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            document.querySelectorAll(".trade-tab").forEach(t => t.classList.remove("active"));
            tab.classList.add("active");
            FILTERED_VIEW = tab.dataset.target;
            renderTrades();
        });
    });

    const totalsButton = document.getElementById("toggleTradeTotals");
    if (totalsButton) {
        totalsButton.addEventListener("click", () => {
            totalsButton.classList.toggle("active");
            const panel = document.getElementById("tradeTotalsPanel");
            if (!panel) return;
            const shouldShow = totalsButton.classList.contains("active");
            panel.style.display = shouldShow ? "block" : "none";
            if (shouldShow) {
                renderTradeTotals();
            }
        });
    }

    await loadTrades();
    renderTrades();
}


// === FETCH TRADE DATA FROM API === //
async function loadTrades() {
    try {
        const res = await fetch("/api/trades");
        if (!res.ok) {
            throw new Error("Failed to load trades");
        }
        const data = await res.json();
        ALL_TRADES = data.trades || [];
        ALL_SEASONS = data.seasons || [];
        TRADE_TOTALS = data.tradeTotals || [];
        const lastSeason = ALL_SEASONS.length ? ALL_SEASONS[ALL_SEASONS.length - 1] : "";
        CURRENT_SEASON = data.currentSeason || lastSeason;
        renderSeasonFilters();
        renderTradeTotals();
        clearTimeout(TRADE_RETRY_TIMER);
    } catch (err) {
        console.error("Trade fetch error:", err);
        const container = document.getElementById("tradeContainer");
        if (container) {
            container.innerHTML = "<p>Failed to load trades. Retrying...</p>";
        }
        clearTimeout(TRADE_RETRY_TIMER);
        TRADE_RETRY_TIMER = setTimeout(() => {
            loadTrades().then(renderTrades);
        }, 5000);
    }
}


// === FILTER + RENDER === //

function filterTrades() {
    renderTrades();
}

function renderTrades() {
    const container = document.getElementById("tradeContainer");
    if (!container) return;
    container.innerHTML = "";

    const searchInput = document.getElementById("tradeSearch");
    const query = searchInput ? searchInput.value.trim().toLowerCase() : "";

    let filtered = ALL_TRADES.filter(t => {
        const haystack = [
            t.date,
            t.season,
            t.team1,
            t.team1_owner,
            t.team2,
            t.team2_owner,
            t.team1_gives,
            t.team1_receives,
            t.team2_gives,
            t.team2_receives
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        return haystack.includes(query);
    });

    if (FILTERED_VIEW === "current" && CURRENT_SEASON) {
        filtered = filtered.filter(t => t.season === CURRENT_SEASON);
    } else if (FILTERED_VIEW === "previous") {
        if (SELECTED_PREVIOUS_SEASON) {
            filtered = filtered.filter(t => t.season === SELECTED_PREVIOUS_SEASON);
        } else {
            filtered = filtered.filter(t => t.season !== CURRENT_SEASON);
        }
    }

    filtered.sort((a, b) => {
        const dateA = a.date || "";
        const dateB = b.date || "";
        if (dateA === dateB) return 0;
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateA < dateB ? 1 : -1;
    });

    const seasons = [...new Set(filtered.map(t => t.season))].sort().reverse();

    seasons.forEach(season => {
        container.innerHTML += `<div class="season-header">${season || "Unknown Season"}</div>`;
        container.innerHTML += buildSeasonTable(filtered.filter(t => t.season === season));
    });

    updateSeasonFiltersVisibility();
}


// === BUILD TABLE PER SEASON === //

function buildSeasonTable(trades) {
    const rows = trades.map(trade => {
        const team1 = trade.team1 || trade.team1_owner;
        const team2 = trade.team2 || trade.team2_owner;
        return `
            <tr>
                <td class="date-cell">${trade.date}</td>
                <td class="team-cell">${team1}</td>
                <td>${formatTradeValue(trade.team1_receives)}</td>
                <td class="team-cell">${team2}</td>
                <td>${formatTradeValue(trade.team2_receives)}</td>
            </tr>
        `;
    }).join("");

    return `
        <table class="trade-table">
            <thead>
                <tr>
                    <th>Date</th>
                    <th>Team 1</th>
                    <th>To Team 1</th>
                    <th>Team 2</th>
                    <th>To Team 2</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
            </tbody>
        </table>
    `;
}

function formatTradeValue(value) {
    if (!value) return "—";
    return value;
}

function renderTradeTotals() {
    const panel = document.getElementById("tradeTotalsPanel");
    if (!panel) return;

    if (!TRADE_TOTALS.length) {
        panel.innerHTML = `<div style="padding: 12px; text-align: center; color: #bbb;">No team trade totals available.</div>`;
        return;
    }

    const rows = [...TRADE_TOTALS]
        .sort((a, b) => (b.trades ?? 0) - (a.trades ?? 0))
        .map(total => {
        const team = total.team || total.owner;
        return `
            <tr>
                <td class="team-cell">${team}</td>
                <td>${total.trades ?? 0}</td>
            </tr>
        `;
    }).join("");

    panel.innerHTML = `
        <table>
            <thead>
                <tr>
                    <th>Team</th>
                    <th>Total Trades</th>
                </tr>
            </thead>
            <tbody>
                ${rows}
            </tbody>
        </table>
    `;
}

function renderSeasonFilters() {
    const container = document.getElementById("previousSeasonFilters");
    if (!container) return;

    const seasons = ALL_SEASONS.filter(season => season && season !== CURRENT_SEASON);

    if (!seasons.length) {
        container.innerHTML = "";
        container.style.display = "none";
        SELECTED_PREVIOUS_SEASON = null;
        return;
    }

    container.innerHTML = seasons.map(season => `<button type="button" data-season="${season}">${season}</button>`).join("");

    container.querySelectorAll("button").forEach(button => {
        button.addEventListener("click", () => {
            if (SELECTED_PREVIOUS_SEASON === button.dataset.season) {
                SELECTED_PREVIOUS_SEASON = null;
                button.classList.remove("active");
            } else {
                SELECTED_PREVIOUS_SEASON = button.dataset.season;
                container.querySelectorAll("button").forEach(btn => {
                    btn.classList.toggle("active", btn === button);
                });
            }
            renderTrades();
        });
    });

    updateSeasonFiltersVisibility();
}

function updateSeasonFiltersVisibility() {
    const container = document.getElementById("previousSeasonFilters");
    if (!container) return;

    if (FILTERED_VIEW === "previous" && container.innerHTML.trim()) {
        container.style.display = "flex";
    } else {
        container.style.display = "none";
        SELECTED_PREVIOUS_SEASON = null;
        container.querySelectorAll("button").forEach(btn => btn.classList.remove("active"));
    }
}
