(function () {
  "use strict";

  const { isFinePointer, prefersReducedMotion, rafThrottle } = window.FixoraMotion._internal;

  function initMagneticButtons() {
    if (prefersReducedMotion() || !isFinePointer()) return;

    const selector = ".btn-primary:not(.btn-danger), .staff-nav-tab, .notif-bell-btn";

    const attach = (root = document) => {
      root.querySelectorAll(selector).forEach((el) => {
        if (el.dataset.fxMagneticInit) return;
        el.dataset.fxMagneticInit = "1";

        const onMove = rafThrottle((e) => {
          if (el.disabled) return;
          const rect = el.getBoundingClientRect();
          const dx = ((e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)) * 4;
          const dy = ((e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)) * 3;
          el.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
        });

        const onLeave = () => {
          el.style.transform = "";
        };

        el.addEventListener("pointermove", onMove, { passive: true });
        el.addEventListener("pointerleave", onLeave, { passive: true });
      });
    };

    attach(document);
  }

  function initCardSpotlight() {
    if (prefersReducedMotion() || !isFinePointer()) return;

    const cardSelector = ".stat-card, .team-card, .staff-cmp-card, .complaint-card, .podium-slot";

    const attach = (root = document) => {
      root.querySelectorAll(cardSelector).forEach((card) => {
        if (card.dataset.fxSpotlightInit) return;
        card.dataset.fxSpotlightInit = "1";
        card.classList.add("fx-spotlight");

        const onMove = rafThrottle((e) => {
          const rect = card.getBoundingClientRect();
          card.style.setProperty("--fx-mx", `${(e.clientX - rect.left).toFixed(1)}px`);
          card.style.setProperty("--fx-my", `${(e.clientY - rect.top).toFixed(1)}px`);
        });

        card.addEventListener("pointermove", onMove, { passive: true });
      });
    };

    attach(document);

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.addedNodes.length) attach(m.target.parentElement || document);
      }
    });

    document
      .querySelectorAll("#stuComplaintsList, #staffCmpGrid, #admTeamsGrid, #staffPodiumWrap, #admLeaderboardPodium, #stuHeroesPodium")
      .forEach((el) => mo.observe(el, { childList: true }));
  }

  function initCardTilt() {
    if (prefersReducedMotion() || !isFinePointer()) return;

    const tiltSelector = ".stat-card, .team-card, .podium-slot";

    const attach = (root = document) => {
      root.querySelectorAll(tiltSelector).forEach((card) => {
        if (card.dataset.fxTiltInit) return;
        card.dataset.fxTiltInit = "1";

        const onMove = rafThrottle((e) => {
          const rect = card.getBoundingClientRect();
          const px = (e.clientX - rect.left) / rect.width - 0.5;
          const py = (e.clientY - rect.top) / rect.height - 0.5;
          const rotY = (px * 6).toFixed(2);
          const rotX = (-py * 6).toFixed(2);
          card.style.transform = `perspective(800px) rotateX(${rotX}deg) rotateY(${rotY}deg) translate3d(0, -4px, 0)`;
        });

        const onLeave = () => {
          card.style.transform = "";
        };

        card.addEventListener("pointermove", onMove, { passive: true });
        card.addEventListener("pointerleave", onLeave, { passive: true });
      });
    };

    attach(document);

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.addedNodes.length) attach(m.target.parentElement || document);
      }
    });

    document
      .querySelectorAll("#admTeamsGrid, #staffPodiumWrap, #admLeaderboardPodium, #stuHeroesPodium")
      .forEach((el) => mo.observe(el, { childList: true }));
  }

  function initButtonRipples() {
    if (prefersReducedMotion()) return;

    document.addEventListener("click", (e) => {
      const btn = e.target.closest(".btn");
      if (!btn || btn.disabled) return;

      const rect = btn.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      const ripple = document.createElement("span");
      ripple.className = "fx-ripple";
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${e.clientY - rect.top - size / 2}px`;

      btn.appendChild(ripple);
      ripple.addEventListener("animationend", () => ripple.remove(), { once: true });
    });
  }

  function animateNumber(el, from, to, suffix = "") {
    if (prefersReducedMotion() || from === to) {
      el.textContent = `${to.toLocaleString()}${suffix}`;
      return;
    }

    const duration = 520;
    const start = performance.now();
    el.dataset.fxAnimating = "1";

    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 5);
      const val = Math.round(from + (to - from) * eased);
      el.textContent = `${val.toLocaleString()}${suffix}`;
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        el.textContent = `${to.toLocaleString()}${suffix}`;
        delete el.dataset.fxAnimating;
        el.dataset.fxLastNum = String(to);
      }
    };

    requestAnimationFrame(step);
  }

  function initCountUps() {
    const selectors = ".stat-value, .podium-points-big";
    const targets = document.querySelectorAll(selectors);
    if (!targets.length) return;

    const parseNum = (text) => {
      const trimmed = (text || "").replace(/,/g, "").trim();
      const match = trimmed.match(/^(\d+)(\s*(?:pts|%))?$/i);
      if (!match) return null;
      return { num: parseInt(match[1], 10), suffix: match[2] || "" };
    };

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        const el = m.target.nodeType === Node.TEXT_NODE ? m.target.parentElement : m.target;
        if (!el || !el.matches || !el.matches(selectors)) continue;
        if (el.dataset.fxAnimating) continue;

        const parsed = parseNum(el.textContent);
        if (!parsed) continue;

        const prev = parseInt(el.dataset.fxLastNum || "0", 10);
        if (parsed.num !== prev) {
          animateNumber(el, prev, parsed.num, parsed.suffix);
        }
      }
    });

    for (const el of targets) {
      const parsed = parseNum(el.textContent);
      if (parsed) el.dataset.fxLastNum = String(parsed.num);
      mo.observe(el, { childList: true, characterData: true, subtree: true });
    }
  }

  function initAmbientAccents() {
    const hosts = document.querySelectorAll(".auth-view, .staff-main-wrap");
    for (const host of hosts) {
      if (host.querySelector(".fx-ambient-layer")) continue;
      const layer = document.createElement("div");
      layer.className = "fx-ambient-layer";
      layer.setAttribute("aria-hidden", "true");

      const grid = document.createElement("div");
      grid.className = "fx-ambient-grid";

      const orb1 = document.createElement("div");
      orb1.className = "fx-ambient-orb fx-ambient-orb--1";
      orb1.setAttribute("data-fx-parallax", "0.06");

      const orb2 = document.createElement("div");
      orb2.className = "fx-ambient-orb fx-ambient-orb--2";
      orb2.setAttribute("data-fx-parallax", "-0.06");

      layer.append(grid, orb1, orb2);
      host.insertBefore(layer, host.firstChild);
    }
  }

  Object.assign(window.FixoraMotion._internal, {
    initMagneticButtons,
    initCardSpotlight,
    initCardTilt,
    initButtonRipples,
    initCountUps,
    initAmbientAccents
  });
})();
