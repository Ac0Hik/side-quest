// Tiny hash router. Hash URLs work from any static host path (GitHub Pages)
// and keep the phone's back gesture working inside the installed app.

import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'skill'; id: string }
  | { name: 'history'; id: string }
  /** `id` is 'new' for a template being created. */
  | { name: 'template'; id: string }
  | { name: 'log'; id: string }
  | { name: 'edit'; id: string }
  | { name: 'new'; state: 'active' | 'wishlist' }
  | { name: 'wishlist' }
  | { name: 'review' }
  | { name: 'config' }
  | { name: 'sync' };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeSafe);
  const [head, arg] = parts;
  switch (head) {
    case 'skill':
      return arg ? { name: 'skill', id: arg } : { name: 'home' };
    case 'history':
      return arg ? { name: 'history', id: arg } : { name: 'home' };
    case 'template':
      return arg ? { name: 'template', id: arg } : { name: 'config' };
    case 'log':
      return arg ? { name: 'log', id: arg } : { name: 'home' };
    case 'edit':
      return arg ? { name: 'edit', id: arg } : { name: 'home' };
    case 'new':
      return { name: 'new', state: arg === 'wishlist' ? 'wishlist' : 'active' };
    case 'wishlist':
      return { name: 'wishlist' };
    case 'review':
      return { name: 'review' };
    case 'config':
      return { name: 'config' };
    case 'sync':
      return { name: 'sync' };
    default:
      return { name: 'home' };
  }
}

function decodeSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'skill':
    case 'history':
    case 'template':
    case 'log':
    case 'edit':
      return `#/${route.name}/${encodeURIComponent(route.id)}`;
    case 'new':
      return `#/new/${route.state}`;
    default:
      return `#/${route.name}`;
  }
}

export function navigate(route: Route, opts: { replace?: boolean } = {}): void {
  const target = href(route);
  if (opts.replace) {
    const url = new URL(window.location.href);
    url.hash = target;
    window.history.replaceState(null, '', url);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = (): void => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
