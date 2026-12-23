import { describe, expect, it } from 'vitest';
import { areaKm2, createGrid, gridBounds, paintPicture, paintReach, UNREACHED } from '../src/engine/raster.ts';
import { WALK_M_PER_S } from '../src/engine/walk.ts';

function paint(lat: number[], lon: number[], travel: number[], limit = 5400, cell = 10) {
  const latitudes = Float64Array.from(lat);
  const longitudes = Float64Array.from(lon);
  const grid = createGrid(latitudes, longitudes, cell);
  const cells = paintReach(grid, latitudes, longitudes, Float64Array.from(travel), limit);
  return { grid, cells, area: areaKm2(grid, cells) };
}

const diskKm2 = (seconds: number) => (Math.PI * (seconds * WALK_M_PER_S) ** 2) / 1e6;

describe('raster', () => {
  it('measures one full walk disk', () => {
    const { area } = paint([13], [80.2], [0]);
    expect(Math.abs(area / diskKm2(600) - 1)).toBeLessThan(0.01);
  });

  it('shrinks the disk when little time is left', () => {
    const { area } = paint([13], [80.2], [5100]);
    expect(Math.abs(area / diskKm2(300) - 1)).toBeLessThan(0.02);
  });

  it('counts overlapping disks once and separate ones twice', () => {
    expect(paint([13, 13], [80.2, 80.2], [0, 0]).area).toBeCloseTo(paint([13], [80.2], [0]).area, 1);
    const apart = paint([13, 13], [80.2, 80.25], [0, 0]).area;
    expect(Math.abs(apart / (2 * diskKm2(600)) - 1)).toBeLessThan(0.01);
  });

  it('keeps the sooner of two arrivals and never exceeds the limit', () => {
    const { cells } = paint([13, 13], [80.2, 80.2], [1000, 400], 5400);
    const reached = cells.filter((value) => value !== UNREACHED);
    expect(Math.min(...reached)).toBeLessThan(420);
    expect(Math.max(...reached)).toBeLessThanOrEqual(1000);
  });

  it('paints nothing for unreachable stops', () => {
    expect(paint([13], [80.2], [Infinity]).area).toBe(0);
  });

  it('covers every stop with room for its disk', () => {
    const { grid } = paint([13, 13.2], [80.1, 80.3], [0, 0]);
    const bounds = gridBounds(grid);
    expect(bounds.west).toBeLessThan(80.1 - 0.005);
    expect(bounds.east).toBeGreaterThan(80.3 + 0.005);
    expect(bounds.south).toBeLessThan(13 - 0.005);
    expect(bounds.north).toBeGreaterThan(13.2 + 0.005);
  });
});

describe('picture', () => {
  it('covers what the measured area covers and fades over one cell', () => {
    const lat = Float64Array.of(13.05, 13.052);
    const lon = Float64Array.of(80.2, 80.21);
    const travel = Float64Array.of(0, 3300);
    const area = createGrid(lat, lon, 100);
    const measured = paintReach(area, lat, lon, travel, 3600);
    const { seconds, coverage } = paintPicture(area, lat, lon, travel, 3600);
    measured.forEach((used, i) => {
      if (used !== UNREACHED) {
        expect(seconds[i]).toBe(used);
        expect(coverage[i]).toBeGreaterThanOrEqual(127);
      } else expect(coverage[i]).toBeLessThanOrEqual(128);
    });
    expect(coverage.some((value) => value > 0 && value < 255)).toBe(true);
  });
});
