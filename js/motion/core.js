// Global Motion Language & Timing Config
export const MOTION_CONFIG = {
  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
  spring: { stiffness: 380, damping: 32, mass: 0.8 },
  microMs: 180,
  revealMs: 520,
  staggerStepMs: 65,
  rootMargin: "0px 0px -60px 0px"
};

const reducedMotionQuery =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

const finePointerQuery =
  typeof window !== "undefined" && window.matchMedia
    ? window.matchMedia("(pointer: fine) and (hover: hover)")
    : null;

export function prefersReducedMotion() {
  return Boolean(reducedMotionQuery && reducedMotionQuery.matches);
}

export function isFinePointer() {
  return Boolean(finePointerQuery ? finePointerQuery.matches : true);
}

export function rafThrottle(fn) {
  let scheduled = false;
  return (...args) => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      fn(...args);
    });
  };
}
