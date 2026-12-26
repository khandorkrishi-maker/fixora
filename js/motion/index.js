import { MOTION_CONFIG, prefersReducedMotion } from "./core.js";
import { initScrollProgress, initParallax, initScrollScrub } from "./scroll.js";
import { initRevealSystem, scanReveals } from "./reveal.js";
import { initPageTransitions, initSharedIndicators } from "./transitions.js";
import {
  initMagneticButtons,
  initCardSpotlight,
  initCardTilt,
  initButtonRipples,
  initCountUps,
  initAmbientAccents
} from "./interactions.js";

function bootstrapMotion() {
  initAmbientAccents();
  initScrollProgress();
  initParallax();
  initScrollScrub();
  initRevealSystem();
  initPageTransitions();
  initSharedIndicators();
  initMagneticButtons();
  initCardSpotlight();
  initCardTilt();
  initButtonRipples();
  initCountUps();

  window.FixoraMotion = {
    config: MOTION_CONFIG,
    prefersReducedMotion,
    scanReveals
  };
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrapMotion);
} else {
  bootstrapMotion();
}
