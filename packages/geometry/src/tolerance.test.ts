import { describe, expect, it } from 'vitest';
import { nearlyEqual, roundToStore } from './tolerance.ts';

describe('roundToStore', () => {
  it('rounds to 0.001 mm', () => {
    expect(roundToStore(2598.0762113)).toBe(2598.076);
    expect(roundToStore(-0.0006)).toBe(-0.001);
  });
  it('never returns negative zero', () => {
    expect(Object.is(roundToStore(-0.0001), 0)).toBe(true);
  });
  it('is stable when repeated', () => {
    const once = roundToStore(1234.56789);
    expect(roundToStore(once)).toBe(once);
  });
});

it('nearlyEqual uses the shared length tolerance', () => {
  expect(nearlyEqual(1000, 1000.009)).toBe(true);
  expect(nearlyEqual(1000, 1000.02)).toBe(false);
});
