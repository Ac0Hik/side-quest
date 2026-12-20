import { plural, releaseLabel } from '../core/format';
import { CAP_MAX, CAP_MIN, STALL_MAX, STALL_MIN } from '../core/reducer';
import type { SettingKey } from '../core/types';
import { useStore } from '../store/store';
import { THEME_ORDER, THEMES, type ThemeKey } from '../themes';
import { Link, ScreenHead, SectionLabel, Stepper } from '../ui/bits';
import { FormatFiles } from '../ui/importer';
import { useToast } from '../ui/toast';
import { TransferButtons } from '../ui/transfer';

export function Settings({ theme, onTheme }: { theme: ThemeKey; onTheme: (t: ThemeKey) => void }) {
  const { state, dispatch } = useStore();
  const flash = useToast();
  const conflicts = state.conflicts.length;

  const set = (key: SettingKey, value: number): void => void dispatch([{ type: 'setting.set', p: { key, value } }]);

  return (
    <div className="stack narrow">
      <ScreenHead kicker="// CONFIG" title="Settings" />

      <SectionLabel>THEME</SectionLabel>
      {THEME_ORDER.map((key) => {
        const th = THEMES[key];
        const on = theme === key;
        // Each option previews its own theme, so it is painted from that theme's tokens.
        const swatches = [th.accent, th.label === th.accent ? th.warn : th.label, th.xp === th.accent ? th.edge : th.xp];
        return (
          <button
            key={key}
            type="button"
            className="theme-option"
            aria-pressed={on}
            style={{ borderColor: on ? th.accent : th.edge, background: th.card, color: th.text }}
            onClick={() => {
              onTheme(key);
              flash(`${th.name} on`);
            }}
          >
            <span className="swatches" aria-hidden="true">
              {swatches.map((c, i) => (
                <span key={i} style={{ background: c }} />
              ))}
            </span>
            <span className="theme-name">{th.name}</span>
            <span className="theme-tag" style={{ color: th.accent }}>
              {on ? 'ACTIVE' : ''}
            </span>
          </button>
        );
      })}

      <SectionLabel>FOCUS</SectionLabel>
      <div className="flat-card setting-row">
        <span>Active skill slots</span>
        <Stepper label="active skill slots" value={state.settings.activeCap} min={CAP_MIN} max={CAP_MAX} onChange={(v) => set('activeCap', v)} />
      </div>
      <div className="flat-card setting-row">
        <span>Flag as stalled after</span>
        <Stepper
          label="days before a skill is flagged as stalled"
          value={state.settings.stallDays}
          min={STALL_MIN}
          max={STALL_MAX}
          display={plural(state.settings.stallDays, 'day')}
          onChange={(v) => set('stallDays', v)}
        />
      </div>

      <SectionLabel>MY TEMPLATES</SectionLabel>
      {state.templates.map((t) => (
        <Link key={t.id} to={{ name: 'template', id: t.id }} className="flat-card setting-row row-link">
          <span>{t.name}</span>
          <span className="row-arrow">
            {plural(t.levels.length, 'LEVEL', 'LEVELS')} · {plural(t.levels.reduce((n, l) => n + l.quests.length, 0), 'QUEST', 'QUESTS')} →
          </span>
        </Link>
      ))}
      {state.templates.length === 0 && (
        <p className="muted small">Save a skill as a template from its page, or build one here. Built-in rank sets are always offered when you build a ladder.</p>
      )}
      <Link to={{ name: 'template', id: 'new' }} className="btn-ghost btn-block">
        + NEW TEMPLATE
      </Link>

      <SectionLabel>SKILL FILE FORMAT</SectionLabel>
      <p className="muted small">Write a skill ladder as a file, by hand or with an AI, then import it from + New skill or + New template. To add quests to a skill you have, use the quests format from Edit skill & ladder.</p>
      <FormatFiles />

      <SectionLabel>DATA</SectionLabel>
      <Link to={{ name: 'sync' }} className={conflicts > 0 ? 'flat-card setting-row row-link warn-edge' : 'flat-card setting-row row-link'}>
        <span>Sync with another device</span>
        <span className={conflicts > 0 ? 'row-arrow warn' : 'row-arrow'}>{conflicts > 0 ? `${plural(conflicts, 'CONFLICT')} →` : '→'}</span>
      </Link>
      <TransferButtons exportLabel="EXPORT JSON" importLabel="IMPORT JSON" />
      <p className="muted small">
        Everything is stored on this device only. Export a JSON backup now and then. Importing never overwrites: it only adds what this device is missing.
      </p>

      <SectionLabel>VERSION</SectionLabel>
      <p className="mono-note">{releaseLabel(__APP_VERSION__, __BUILD_SHA__, __BUILD_TIME__)}</p>
    </div>
  );
}
