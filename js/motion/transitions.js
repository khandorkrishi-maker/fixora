(function () {
  "use strict";

  const { prefersReducedMotion, rafThrottle, scanReveals } = window.FixoraMotion._internal;

  function initPageTransitions() {
    const viewIds = [
      "authView",
      "studentView",
      "adminView",
      "staffAuthView",
      "staffPortalView",
      "stuDashboardSection",
      "stuComplaintsSection",
      "stuSubmitSection",
      "stuProfileSection",
      "stuSettingsSection",
      "stuHeroesSection",
      "stuSecNotifications",
      "admKpiSection",
      "admTableCard",
      "admStudentsSection",
      "admTeamsSection",
      "admStaffSection",
      "admLeaderboardSection",
      "admLocationsSection",
      "admSettingsSection",
      "admSecReports",
      "admSecNotifications",
      "staffTabGrab",
      "staffTabLeaderboard"
    ];

    const targets = viewIds
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    if (!targets.length) return;

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type !== "attributes" || m.attributeName !== "class") continue;
        const el = m.target;
        const wasHidden = m.oldValue && m.oldValue.split(/\s+/).includes("hidden");
        const isNowVisible = !el.classList.contains("hidden");
        if (wasHidden && isNowVisible) {
          el.classList.remove("fx-view-enter");
          void el.offsetWidth;
          el.classList.add("fx-view-enter");
          if (typeof scanReveals === "function") scanReveals(el);
        }
      }
    });

    for (const el of targets) {
      mo.observe(el, {
        attributes: true,
        attributeFilter: ["class"],
        attributeOldValue: true
      });
    }
  }

  function initSharedIndicators() {
    if (prefersReducedMotion()) return;

    const groups = document.querySelectorAll(
      ".staff-nav-tabs, .staff-lb-pills, .segmented-tabs, .stu-tabs"
    );

    for (const group of groups) {
      const buttons = Array.from(group.children).filter((c) => c.tagName === "BUTTON");
      if (buttons.length < 2) continue;

      group.classList.add("fx-glide-host");
      const pill = document.createElement("span");
      pill.className = "fx-glide-pill";
      pill.setAttribute("aria-hidden", "true");
      group.insertBefore(pill, group.firstChild);

      const positionPill = rafThrottle(() => {
        const active = group.querySelector(".active, [aria-selected='true']");
        if (!active || active.offsetWidth === 0) {
          pill.style.opacity = "0";
          return;
        }
        pill.style.opacity = "1";
        pill.style.width = `${active.offsetWidth}px`;
        pill.style.height = `${active.offsetHeight}px`;
        pill.style.transform = `translate3d(${active.offsetLeft}px, ${active.offsetTop}px, 0)`;
      });

      const mo = new MutationObserver(positionPill);
      for (const btn of buttons) {
        mo.observe(btn, { attributes: true, attributeFilter: ["class", "aria-selected"] });
      }

      group.addEventListener("click", () => requestAnimationFrame(positionPill));
      window.addEventListener("resize", positionPill, { passive: true });
      requestAnimationFrame(positionPill);
    }
  }

  Object.assign(window.FixoraMotion._internal, {
    initPageTransitions,
    initSharedIndicators
  });
})();
