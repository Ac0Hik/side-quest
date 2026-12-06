// Shared building blocks from the quest-log design.

import { useEffect, useState, type ReactNode } from 'react';
import { href, type Route } from './router';

export function Link({ to, className, children, label }: { to: Route; className?: string; children: ReactNode; label?: string }) {
  return (
    <a href={href(to)} className={className} aria-label={label}>
      {children}
    </a>
  );
}

export function BackLink({ to, children }: { to: Route; children: ReactNode }) {
  return (
    <a href={href(to)} className="back">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M15 18l-6-6 6-6" />
      </svg>
      {children}
    </a>
  );
}

export function ScreenHead({ kicker, title, sub }: { kicker: ReactNode; title: string; sub?: ReactNode }) {
  return (
    <header className="head">
      <p className="kicker">{kicker}</p>
      <h1 className="title">{title}</h1>
      {sub && <p className="head-sub">{sub}</p>}
    </header>
  );
}

/** Hexagon level badge: "LV 2", or "MAX" once every level is cleared. */
export function HexBadge({ level }: { level: number | null }) {
  return (
    <div className="hex" aria-label={level === null ? 'All levels cleared' : `Level ${level}`}>
      <span className="hex-lv">LV</span>
      <span className={level === null ? 'hex-num hex-max' : 'hex-num'}>{level === null ? 'MAX' : level}</span>
    </div>
  );
}

/** One slanted segment per quest in the current level. */
export function XpBar({ done, total }: { done: number; total: number }) {
  if (total === 0) return null;
  return (
    <div className="xp" role="img" aria-label={`${done} of ${total} quests cleared`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i < done ? 'xp-seg on' : 'xp-seg'} />
      ))}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className={o.value === value ? 'seg-btn on' : 'seg-btn'} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Stepper({
  value,
  min,
  max,
  onChange,
  label,
  display,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  label: string;
  display?: string;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="step-btn" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span className="step-val" aria-live="polite">
        {display ?? value}
      </span>
      <button type="button" className="step-btn" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

/** Destructive actions take two taps: the first arms the button, the second confirms. */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  className = 'btn-ghost btn-danger',
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="section-label">{children}</h2>;
}

/** "When" for a log: a date picker that cannot go past today. */
export function DayField({ value, onChange, max, label = 'WHEN' }: { value: string; onChange: (day: string) => void; max: string; label?: string }) {
  return (
    <label className="field">
      <span className="mono-label">{label}</span>
      <input type="date" value={value} max={max} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
