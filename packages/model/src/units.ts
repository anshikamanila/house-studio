import { roundToStore } from '@house/geometry';
import type { DisplayUnit } from './schema.ts';

const MM_PER: Record<DisplayUnit, number> = { mm: 1, cm: 10, m: 1000 };
const DECIMALS: Record<DisplayUnit, number> = { mm: 3, cm: 4, m: 6 };

/** Shows a stored length without hiding any stored precision. */
export function formatLength(mm: number, unit: DisplayUnit): string {
  return String(Number((mm / MM_PER[unit]).toFixed(DECIMALS[unit])));
}

/** Reads "2700", "2.7 m" or "-15 cm" as millimetres. A bare number uses the given unit. */
export function parseLength(text: string, unit: DisplayUnit): number | null {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*(mm|cm|m)?$/i.exec(text.trim());
  if (!match) return null;
  const typedUnit = (match[2]?.toLowerCase() as DisplayUnit | undefined) ?? unit;
  return roundToStore(Number(match[1]) * MM_PER[typedUnit]);
}
