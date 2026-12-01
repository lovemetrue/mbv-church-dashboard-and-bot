import { describe, expect, test } from 'vitest';
import { snapshotPoint } from './MapSnapshotView';

describe('положение меток на снимке', () => {
  const center = { lat: 59.93, lon: 30.31 };
  test('центр снимка — центр карты', () => {
    expect(snapshotPoint(center.lat, center.lon, center, 10)).toEqual({ x: 50, y: 50 });
  });
  test('север выше, восток правее; увеличение масштаба удваивает расстояние', () => {
    const east = snapshotPoint(center.lat, center.lon + 0.1, center, 10);
    const north = snapshotPoint(center.lat + 0.1, center.lon, center, 10);
    const eastZoomed = snapshotPoint(center.lat, center.lon + 0.1, center, 11);
    expect(east.x).toBeGreaterThan(50);
    expect(north.y).toBeLessThan(50);
    expect(eastZoomed.x - 50).toBeCloseTo((east.x - 50) * 2, 6);
  });
});
