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
