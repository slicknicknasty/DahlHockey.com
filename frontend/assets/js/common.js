// Common global UI helpers for DAHL website

document.addEventListener("DOMContentLoaded", () => {
    setupDropdownToggle();
    setupNavToggle();
});

function setupDropdownToggle() {
    const dropdown = document.querySelector(".dropdown");
    const toggle = document.querySelector(".dropdown-toggle");

    if (!dropdown || !toggle) return;

    toggle.addEventListener("click", function (e) {
        e.preventDefault();
        dropdown.classList.toggle("open");
    });

    document.addEventListener("click", function (e) {
        if (!dropdown.contains(e.target)) {
            dropdown.classList.remove("open");
        }
    });
}

function setupNavToggle() {
    const nav = document.querySelector("nav");
    if (!nav) return;

    const menu = nav.querySelector(".nav") || nav.querySelector(".nav-links");
    if (!menu) return;

    const existing = nav.querySelector(".nav-toggle");
    if (existing) return;

    const btn = document.createElement("button");
    btn.className = "nav-toggle";
    btn.setAttribute("aria-label", "Toggle navigation");
    btn.innerHTML = '<span class="bar"></span><span class="bar"></span><span class="bar"></span>';
    nav.insertBefore(btn, menu);

    btn.addEventListener("click", () => {
        nav.classList.toggle("open");
    });

    menu.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", () => nav.classList.remove("open"));
    });
}
