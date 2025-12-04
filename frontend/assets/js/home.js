document.addEventListener("DOMContentLoaded", () => {
    loadTrades();
    updateTimestamp();
});

function updateTimestamp() {
    const el = document.getElementById("home-last-updated");
    if (!el) return;
    const now = new Date();
    el.textContent = `Checked at ${now.toLocaleString(undefined, { timeZoneName: "short" })}`;
}

async function loadTrades() {
    const tbody = document.getElementById("home-trades-body");
    const empty = document.getElementById("home-trades-empty");
    if (!tbody) return;

    try {
        const res = await fetch("/api/trades");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const trades = data.trades || [];

        const now = Date.now();
        const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

        const recent = trades.filter(t => {
            if (!t.date) return false;
            const d = new Date(t.date).getTime();
            return now - d <= THIRTY_DAYS_MS;
        });

        tbody.innerHTML = "";
        if (!recent.length) {
            if (empty) empty.style.display = "block";
            return;
        } else if (empty) {
            empty.style.display = "none";
        }

        recent
            .sort((a, b) => new Date(b.date) - new Date(a.date))
            .forEach(t => {
                const tr = document.createElement("tr");
                tr.innerHTML = `
                    <td>${t.date || ""}</td>
                    <td>${t.team1 || t.team1_owner || ""}</td>
                    <td>${t.team1_receives || ""}</td>
                    <td>${t.team2 || t.team2_owner || ""}</td>
                    <td>${t.team2_receives || ""}</td>
                `;
                tbody.appendChild(tr);
            });
    } catch (err) {
        console.error("Failed to load trades", err);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="5">Failed to load trades.</td></tr>`;
        }
    }
}
