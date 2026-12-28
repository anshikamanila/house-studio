import { roundToStore } from '@house/geometry';
import type { DisplayUnit } from './schema.ts';

const INCH = 25.4;
const FOOT = 304.8;
type MetricUnit = Extract<DisplayUnit, 'mm' | 'cm' | 'm'>;
const MM_PER: Record<MetricUnit, number> = { mm: 1, cm: 10, m: 1000 };
const DECIMALS: Record<MetricUnit, number> = { mm: 3, cm: 4, m: 6 };
const isMetric = (unit: DisplayUnit): unit is MetricUnit => unit in MM_PER;

/** How a unit is named beside a field. */
export const UNIT_LABELS: Record<DisplayUnit, string> = { mm: 'mm', cm: 'cm', m: 'm', in: 'in', 'ft-in': 'ft in' };

/**
 * The value for an editable field, without a unit name. Metric values hide no stored precision.
 * Inches go to the nearest 1/16 and are marked ≈ when that is not exact.
 */
export function formatLength(mm: number, unit: DisplayUnit): string {
  if (isMetric(unit)) return String(Number((mm / MM_PER[unit]).toFixed(DECIMALS[unit])));
  const { text, exact } = imperial(mm, unit);
  return exact ? text : `≈ ${text}`;
}

/** A length for reading, with its unit: 4200 mm, 174 1/2 in or 14' 6 1/2". Metric values go to 0.1 mm. */
export function lengthText(mm: number, unit: DisplayUnit): string {
  return unit === 'ft-in' ? showLength(mm, unit) : `${showLength(mm, unit)} ${UNIT_LABELS[unit]}`;
}

/** Like lengthText, for places where the unit is already clear. */
export function showLength(mm: number, unit: DisplayUnit): string {
  return isMetric(unit) ? formatLength(Math.round(mm * 10) / 10, unit) : imperial(mm, unit).text;
}

/** An area in square metres, or square feet when lengths are in feet or inches. */
export function areaText(mm2: number, unit: DisplayUnit): string {
  return isMetric(unit) ? `${(mm2 / 1e6).toFixed(2)} m²` : `${(mm2 / (FOOT * FOOT)).toFixed(2)} ft²`;
}

function imperial(mm: number, unit: DisplayUnit): { text: string; exact: boolean } {
  const sixteenths = Math.round((Math.abs(mm) / INCH) * 16);
  // Half the storage step: a value typed in inches reads back as exact.
  const exact = Math.abs((sixteenths / 16) * INCH - Math.abs(mm)) <= 0.0005 + 1e-9;
  const sign = mm < 0 && sixteenths > 0 ? '-' : '';
  const feet = unit === 'ft-in' ? Math.floor(sixteenths / 192) : 0;
  const rest = sixteenths - feet * 192;
  let [top, bottom] = [rest % 16, 16];
  while (top > 0 && top % 2 === 0) [top, bottom] = [top / 2, bottom / 2];
  const whole = Math.floor(rest / 16);
  const inches = top === 0 ? String(whole) : `${whole > 0 ? `${whole} ` : ''}${top}/${bottom}`;
  if (unit !== 'ft-in') return { text: `${sign}${inches}`, exact };
  return { text: `${sign}${feet > 0 ? `${feet}'` : ''}${feet > 0 && rest > 0 ? ' ' : ''}${rest > 0 || feet === 0 ? `${inches}"` : ''}`, exact };
}

const NUMBER = String.raw`(\d+\.?\d*|\.\d+)`;
const INCHES = String.raw`(?:(\d+)\s+)?(\d+)\s*/\s*(\d+)|${NUMBER}`;
const METRIC = new RegExp(`^${NUMBER}\\s*(mm|cm|m)$`);
const PLAIN = new RegExp(`^${NUMBER}$`);
const INCHES_ONLY = new RegExp(`^(?:${INCHES})\\s*(?:"|in)?$`);
const FEET = new RegExp(`^${NUMBER}\\s*(?:'|ft)\\s*(?:(?:${INCHES})\\s*(?:"|in)?)?$`);

/** Reads "2700", "2.7 m", "14 ft", "14' 6 1/2\"" or "-15 cm" as millimetres. A bare number uses the given unit; for feet and inches, feet. */
export function parseLength(text: string, unit: DisplayUnit): number | null {
  const clean = text.trim().toLowerCase().replace(/^≈\s*/, '')
    .replace(/[’′]/g, "'").replace(/''|[”″“]/g, '"')
    .replace(/\b(?:feet|foot)\b/g, 'ft').replace(/\b(?:inches|inch)\b/g, 'in')
    .replace(/(\d)(feet|foot)\b/g, '$1ft').replace(/(\d)(inches|inch)\b/g, '$1in');
  const signed = /^([+-]?)\s*(.*)$/.exec(clean);
  const mm = magnitude(signed?.[2] ?? '', unit);
  return mm === null || !Number.isFinite(mm) ? null : roundToStore(signed?.[1] === '-' ? -mm : mm);
}

function magnitude(text: string, unit: DisplayUnit): number | null {
  const metric = METRIC.exec(text);
  if (metric) return Number(metric[1]) * MM_PER[metric[2] as MetricUnit];
  const plain = PLAIN.exec(text);
  if (plain) return Number(plain[1]) * (isMetric(unit) ? MM_PER[unit] : unit === 'in' ? INCH : FOOT);
  const feet = FEET.exec(text);
  if (feet) return Number(feet[1]) * FOOT + inchesOf(feet, 2) * INCH;
  const inches = INCHES_ONLY.exec(text);
  // Without a mark, "6 1/2" can only be inches when that is the unit in use.
  if (inches && (unit === 'in' || /("|in)$/.test(text))) return inchesOf(inches, 1) * INCH;
  return null;
}

const inchesOf = (match: RegExpExecArray, from: number) =>
  match[from + 1] ? Number(match[from] ?? 0) + Number(match[from + 1]) / Number(match[from + 2]) : Number(match[from + 3] ?? 0);
