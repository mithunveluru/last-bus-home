/** A smooth line through evenly spaced heights that never overshoots them. */
export interface Curve {
  at(position: number): number;
  /** SVG path data with the given spacing between points. */
  path(spacing: number): string;
}

export function createCurve(heights: number[]): Curve {
  const rise = heights.slice(1).map((height, i) => height - heights[i]);
  // Flat at every peak and dip, so the line cannot suggest values that were never measured.
  const slope = heights.map((_, i) => {
    const before = rise[i - 1] ?? 0;
    const after = rise[i] ?? 0;
    return before * after > 0 ? (2 * before * after) / (before + after) : 0;
  });
  return {
    at(position) {
      const i = Math.min(Math.max(Math.floor(position), 0), heights.length - 2);
      const t = Math.min(Math.max(position - i, 0), 1);
      const s = 1 - t;
      return (
        s * s * (1 + 2 * t) * heights[i] +
        s * s * t * slope[i] +
        t * t * (3 - 2 * t) * heights[i + 1] -
        t * t * s * slope[i + 1]
      );
    },
    path(spacing) {
      const parts = [`M0,${heights[0].toFixed(2)}`];
      for (let i = 1; i < heights.length; i++) {
        const [from, to] = [(i - 1) * spacing, i * spacing];
        parts.push(
          `C${(from + spacing / 3).toFixed(2)},${(heights[i - 1] + slope[i - 1] / 3).toFixed(2)} ` +
            `${(to - spacing / 3).toFixed(2)},${(heights[i] - slope[i] / 3).toFixed(2)} ` +
            `${to.toFixed(2)},${heights[i].toFixed(2)}`,
        );
      }
      return parts.join('');
    },
  };
}
