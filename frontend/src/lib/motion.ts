/**
 * Pure capability checks with zero animation library dependencies, keeping the
 * portal bundles isolated from GSAP, Lenis, and WebGL shader chunks.
 */

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isMotionDisabledByTest(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as { __HELI_DISABLE_MOTION__?: boolean }).__HELI_DISABLE_MOTION__);
}

export function shouldUseStaticHeroFallback(): boolean {
  if (typeof window === 'undefined') return true;
  if (prefersReducedMotion() || isMotionDisabledByTest()) return true;

  // Lighter static presentation on narrow mobile viewports (375px budget)
  if (window.innerWidth < 640) return true;

  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
    deviceMemory?: number;
  };
  if (nav.connection?.saveData) return true;
  if (nav.connection?.effectiveType === 'slow-2g' || nav.connection?.effectiveType === '2g') {
    return true;
  }
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) {
    return true;
  }
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) {
    return true;
  }
  return false;
}
