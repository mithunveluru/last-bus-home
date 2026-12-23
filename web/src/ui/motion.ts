/** People who ask for less motion get every change at once. */
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const easeOut = (t: number) => 1 - (1 - t) ** 3;
export const linear = (t: number) => t;

/** Calls `draw` with 0 to 1 over `ms`, then once with exactly 1. Returns a way to stop it. */
export function animate(ms: number, ease: (t: number) => number, draw: (t: number) => void): () => void {
  if (still || ms <= 0) {
    draw(1);
    return () => undefined;
  }
  let request = 0;
  let start: number | undefined;
  const tick = (now: number) => {
    start ??= now;
    const t = Math.min((now - start) / ms, 1);
    // Queued first so that `draw` can stop the animation.
    if (t < 1) request = requestAnimationFrame(tick);
    draw(t === 1 ? 1 : ease(t));
  };
  request = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(request);
}
