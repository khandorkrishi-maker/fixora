(function () {
  "use strict";

  const m = window.FixoraMotion._internal;

  function bootstrapMotion() {
    m.initAmbientAccents();
    m.initScrollProgress();
    m.initParallax();
    m.initScrollScrub();
    m.initRevealSystem();
    m.initPageTransitions();
    m.initSharedIndicators();
    m.initMagneticButtons();
    m.initCardSpotlight();
    m.initCardTilt();
    m.initButtonRipples();
    m.initCountUps();

    window.FixoraMotion.config = m.MOTION_CONFIG;
    window.FixoraMotion.prefersReducedMotion = m.prefersReducedMotion;
    window.FixoraMotion.scanReveals = m.scanReveals;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrapMotion);
  } else {
    bootstrapMotion();
  }
})();
