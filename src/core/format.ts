// Small display helpers. No colors or markup here.

import { DAY } from './selectors';
import type { Skill } from './types';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "NOV 11" */
export function shortDate(ts: number): string {
  const d = new Date(ts);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Calendar days between two moments (today vs yesterday, not 24-hour blocks). */
export function calendarDaysAgo(ts: number, now: number): number {
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(ts)) / DAY));
}

/** "Today", "Yesterday", "5 days ago" */
export function relativeDay(ts: number, now: number): string {
  const days = calendarDaysAgo(ts, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

/** "JUST NOW", "5M AGO", "2H AGO", "3D AGO" */
export function shortAgo(ts: number, now: number): string {
  const mins = Math.max(0, Math.floor((now - ts) / 60000));
  if (mins < 1) return 'JUST NOW';
  if (mins < 60) return `${mins}M AGO`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}H AGO`;
  return `${Math.floor(hours / 24)}D AGO`;
}

/** "45M", "3H", "3H 20M" */
export function duration(minutes: number): string {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}M`;
  return rest === 0 ? `${h}H` : `${h}H ${rest}M`;
}

/** A practice amount in the skill's unit: "3H 20M" or "12 pages". */
export function practiceAmount(skill: Pick<Skill, 'practice' | 'unit'>, amount: number): string {
  return skill.practice === 'count' ? `${amount} ${skill.unit || 'times'}` : duration(amount);
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Only http(s) links are ever rendered as links; anything else shows as plain text. */
export function safeUrl(link: string): string | null {
  try {
    const u = new URL(link);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** "v1.0.0 · d64d400 · DEC 6 2026 · 20:15", in local time. */
export function releaseLabel(version: string, sha: string, ts: number): string {
  const d = new Date(ts);
  return `v${version} · ${sha} · ${shortDate(ts)} ${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local calendar day as "YYYY-MM-DD", the format of a date input. */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * When a log dated `day` happened. Today means right now (no backdate);
 * an earlier day means noon on it. Future days and bad input give null.
 */
export function dayToAt(day: string, now: number): { at?: number } | null {
  if (day === dayKey(now)) return {};
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime();
  if (!Number.isFinite(at) || dayKey(at) !== day || at > now) return null;
  return { at };
}
