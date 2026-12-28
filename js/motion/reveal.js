(function () {
  "use strict";

  const { MOTION_CONFIG, prefersReducedMotion } = window.FixoraMotion._internal;
  let revealObserver = null;

  function markVisible(el) {
    el.classList.add("is-visible");
    if (revealObserver) revealObserver.unobserve(el);
  }

  function getObserver() {
    if (revealObserver) return revealObserver;
    if (typeof IntersectionObserver === "undefined" || prefersReducedMotion()) {
      return null;
    }
    revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            markVisible(entry.target);
          }
        }
      },
      {
        rootMargin: MOTION_CONFIG.rootMargin,
        threshold: 0.04
      }
    );
    return revealObserver;
  }

  function splitHeadingWords(el) {
    if (el.dataset.fxWordsInit || prefersReducedMotion()) return;
    if (el.children.length > 0) return;
    const text = (el.textContent || "").trim();
    if (!text) return;

    const words = text.split(/\s+/);
    if (words.length > 10) return;

    el.dataset.fxWordsInit = "1";
    const frag = document.createDocumentFragment();

    words.forEach((word, idx) => {
      const clip = document.createElement("span");
      clip.className = "fx-word-clip";
      const inner = document.createElement("span");
      inner.className = "fx-word";
      inner.style.setProperty("--fx-wi", String(idx));
      inner.textContent = word;
      clip.appendChild(inner);
      frag.appendChild(clip);
      if (idx < words.length - 1) {
        frag.appendChild(document.createTextNode(" "));
      }
    });

    el.replaceChildren(frag);
  }

  function scanReveals(root = document) {
    const obs = getObserver();

    const headingSelectors = [
      ".section-header h2",
      ".staff-page-head h1",
      ".page-head h1",
      ".auth-card h2",
      ".card-header h3"
    ];
    for (const sel of headingSelectors) {
      root.querySelectorAll(sel).forEach((el) => {
        if (!el.hasAttribute("data-fx-reveal")) {
          el.setAttribute("data-fx-reveal", "");
        }
        if (el.matches(".section-header h2, .staff-page-head h1, .page-head h1, .auth-card h2")) {
          splitHeadingWords(el);
        }
      });
    }

    const gridSelectors = [
      ".stats-grid",
      ".complaints-grid",
      ".staff-cmp-grid",
      ".teams-grid",
      ".podium-grid"
    ];
    for (const sel of gridSelectors) {
      root.querySelectorAll(sel).forEach((grid) => {
        grid.setAttribute("data-fx-stagger", "");
        Array.from(grid.children).forEach((child, idx) => {
          if (!child.classList.contains("podium-slot")) {
            child.setAttribute("data-fx-stagger-item", "");
            child.style.setProperty("--fx-i", String(Math.min(idx, 10)));
          }
        });
      });
    }

    const targets = root.querySelectorAll("[data-fx-reveal], [data-fx-stagger-item]");
    for (const el of targets) {
      if (el.classList.contains("is-visible")) continue;
      if (!obs) {
        el.classList.add("is-visible");
      } else {
        obs.observe(el);
      }
    }
  }

  function initRevealSystem() {
    scanReveals(document);

    const dynamicContainers = document.querySelectorAll(
      "#stuComplaintsList, #staffCmpGrid, #admTeamsGrid, #admLeaderboardPodium, #stuHeroesPodium"
    );
    if (!dynamicContainers.length) return;

    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.addedNodes.length) {
          scanReveals(m.target.parentElement || document);
        }
      }
    });

    for (const container of dynamicContainers) {
      mo.observe(container, { childList: true });
    }
  }

  Object.assign(window.FixoraMotion._internal, {
    scanReveals,
    initRevealSystem
  });
})();
