(function () {
  "use strict";

  const { prefersReducedMotion, rafThrottle } = window.FixoraMotion._internal;

  function initScrollProgress() {
    if (document.getElementById("fxScrollProgress")) return;
    const bar = document.createElement("div");
    bar.id = "fxScrollProgress";
    bar.className = "fx-scroll-progress";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);

    const update = rafThrottle(() => {
      const doc = document.documentElement;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      const progress = maxScroll > 0 ? Math.min(1, Math.max(0, window.scrollY / maxScroll)) : 0;
      bar.style.setProperty("--fx-scroll", progress.toFixed(4));
      bar.classList.toggle("is-active", maxScroll > 40 && window.scrollY > 8);
    });

    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update, { passive: true });
    update();
  }

  function initParallax() {
    if (prefersReducedMotion()) return;

    document.querySelectorAll(".auth-brand-center").forEach((el) => {
      if (!el.hasAttribute("data-fx-parallax")) {
        el.setAttribute("data-fx-parallax", "0.03");
      }
    });

    const update = rafThrottle(() => {
      const els = document.querySelectorAll("[data-fx-parallax]");
      if (!els.length) return;
      const vh = window.innerHeight || 800;

      for (const el of els) {
        const speed = parseFloat(el.dataset.fxParallax || "0.06");
        const rect = el.getBoundingClientRect();
        const centerOffset = rect.top + rect.height / 2 - vh / 2;
        const offsetY = Math.max(-24, Math.min(24, -centerOffset * speed));
        el.style.transform = `translate3d(0, ${offsetY.toFixed(2)}px, 0)`;
      }
    });

    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  function initScrollScrub() {
    if (prefersReducedMotion()) return;

    const targets = document.querySelectorAll("#admAnalyticsCard, #admPerfOverviewSection");
    if (!targets.length) return;

    targets.forEach((el) => el.setAttribute("data-fx-scrub", ""));

    const update = rafThrottle(() => {
      const vh = window.innerHeight || 800;
      for (const el of targets) {
        if (el.closest(".hidden")) continue;
        const rect = el.getBoundingClientRect();
        const progress = Math.min(1, Math.max(0, (vh - rect.top) / (vh * 0.45)));
        const scale = 0.985 + 0.015 * progress;
        el.style.transform = `scale(${scale.toFixed(4)})`;
        el.style.opacity = (0.85 + 0.15 * progress).toFixed(3);
      }
    });

    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  Object.assign(window.FixoraMotion._internal, {
    initScrollProgress,
    initParallax,
    initScrollScrub
  });
})();
