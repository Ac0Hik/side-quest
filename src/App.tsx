import { useEffect, useRef, useState } from 'react';
import { History } from './screens/History';
import { Home } from './screens/Home';
import { LogProgress } from './screens/LogProgress';
import { Review } from './screens/Review';
import { Settings } from './screens/Settings';
import { SkillDetail } from './screens/SkillDetail';
import { SkillEditor } from './screens/SkillEditor';
import { TemplateEditor } from './screens/TemplateEditor';
import { Sync } from './screens/Sync';
import { Wishlist } from './screens/Wishlist';
import { StoreProvider, useStore } from './store/store';
import { applyTheme, loadTheme, saveTheme, type ThemeKey } from './themes';
import { href, useRoute, type Route } from './ui/router';
import { ToastProvider } from './ui/toast';

type Tab = 'home' | 'wishlist' | 'review' | 'config';

const TABS: { tab: Tab; label: string; to: Route }[] = [
  { tab: 'home', label: 'QUESTS', to: { name: 'home' } },
  { tab: 'wishlist', label: 'WISHLIST', to: { name: 'wishlist' } },
  { tab: 'review', label: 'REVIEW', to: { name: 'review' } },
  { tab: 'config', label: 'CONFIG', to: { name: 'config' } },
];

function tabOf(route: Route, parked: boolean): Tab {
  switch (route.name) {
    case 'wishlist':
      return 'wishlist';
    case 'review':
      return 'review';
    case 'config':
    case 'sync':
    case 'template':
      return 'config';
    case 'new':
      return route.state === 'wishlist' ? 'wishlist' : 'home';
    case 'skill':
    case 'history':
    case 'edit':
      return parked ? 'wishlist' : 'home';
    default:
      return 'home';
  }
}

function Shell() {
  const route = useRoute();
  const { state } = useStore();
  const [theme, setTheme] = useState<ThemeKey>(loadTheme);
  const screen = useRef<HTMLElement>(null);

  useEffect(() => {
    applyTheme(theme);
    saveTheme(theme);
  }, [theme]);

  // A new screen starts at the top.
  const routeKey = href(route);
  useEffect(() => {
    if (screen.current) screen.current.scrollTop = 0;
  }, [routeKey]);

  const routeSkill = route.name === 'skill' || route.name === 'history' || route.name === 'edit' ? state.skills.find((s) => s.id === route.id) : undefined;
  const tab = tabOf(route, routeSkill !== undefined && routeSkill.state !== 'active');
  const conflicts = state.conflicts.length;

  let content;
  switch (route.name) {
    case 'home':
      content = <Home />;
      break;
    case 'skill':
      content = <SkillDetail key={route.id} id={route.id} />;
      break;
    case 'history':
      content = <History key={route.id} id={route.id} />;
      break;
    case 'template':
      content = <TemplateEditor key={route.id} id={route.id} />;
      break;
    case 'log':
      content = <LogProgress key={route.id} id={route.id} />;
      break;
    case 'edit':
      content = <SkillEditor id={route.id} />;
      break;
    case 'new':
      content = <SkillEditor initialState={route.state} />;
      break;
    case 'wishlist':
      content = <Wishlist />;
      break;
    case 'review':
      content = <Review />;
      break;
    case 'config':
      content = <Settings theme={theme} onTheme={setTheme} />;
      break;
    case 'sync':
      content = <Sync />;
      break;
  }

  return (
    <div className="app">
      <main className="screen" ref={screen}>
        <div className="screen-inner">
          {content}
          <footer className="app-footer">MADE BY AC0HIK, FOR AC0HIK · © {new Date().getFullYear()}</footer>
        </div>
      </main>
      <nav className="nav" aria-label="Main">
        <a href={href({ name: 'home' })} className="nav-brand" aria-label="Home">
          SKILL.SYS
        </a>
        {TABS.map((t) => (
          <a key={t.tab} href={href(t.to)} className={t.tab === tab ? 'nav-item on' : 'nav-item'} aria-current={t.tab === tab ? 'page' : undefined}>
            <span className="nav-bar" />
            <span>
              {t.label}
              {t.tab === 'config' && conflicts > 0 && <span className="nav-flag" aria-label={`${conflicts} sync conflicts`} />}
            </span>
          </a>
        ))}
      </nav>
    </div>
  );
}

function Boot({ error }: { error: string | null }) {
  return (
    <div className="app">
      <main className="screen">
        <div className="screen-inner">
          {error ? (
            <p className="warn-box" role="alert">
              Could not open local storage: {error}. Private browsing can block it.
            </p>
          ) : (
            <p className="kicker">{'// LOADING'}</p>
          )}
        </div>
      </main>
    </div>
  );
}

export function App() {
  return (
    <StoreProvider fallback={(error) => <Boot error={error} />}>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </StoreProvider>
  );
}
