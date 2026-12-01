import { useEffect, useState, useSyncExternalStore } from 'react';

// The theme follows the system: DESIGN.md's dark look (`.dark` on the root) when it is dark, its light pair otherwise.
// Two queries: Chromium fires a list's `change` only when the system differs from what the list last saw, and reading
// its `matches` refreshes that, so a render reading the state between a change and the list's check would swallow the
// change for every listener. The listened list is never read; `isDark` reads the other.
const QUERY = '(prefers-color-scheme: dark)';
let listened: MediaQueryList | undefined;
let read: MediaQueryList | undefined;
const isDark = () => (read ??= window.matchMedia(QUERY)).matches;

/** Calls `onChange` when the system's colour scheme changes; returns the function that stops. */
const subscribe = (onChange: () => void) => {
  const query = (listened ??= window.matchMedia(QUERY));
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
export { subscribe as onSystemTheme };

/**
 * Sets the root's `dark` class from the system's colour scheme and keeps it in step, with the browser's own bar (the
 * `theme-color` meta) in the backdrop's `--background`; returns the function that stops.
 */
export function applySystemTheme(): () => void {
  const apply = () => {
    document.documentElement.classList.toggle('dark', isDark());
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolveVars('var(--background)'));
  };
  apply();
  return subscribe(apply);
}

/** Whether the system is dark, re-rendering its caller when that changes (the charts redraw in the other theme's colours). */
export function useDark(): boolean {
  return useSyncExternalStore(subscribe, isDark);
}

/**
 * A chart option with every `var(--name)` string, however deep, replaced by the root's current value of that token:
 * ECharts' SVG attributes can't hold `var()`. Functions, numbers and other strings are kept as they are.
 */
export function resolveVars<T>(value: T): T {
  const style = getComputedStyle(document.documentElement);
  const resolve = (item: unknown): unknown => {
    if (typeof item === 'string' && item.startsWith('var(')) return style.getPropertyValue(item.slice(4, -1)).trim();
    if (Array.isArray(item)) return item.map(resolve);
    if (item && typeof item === 'object' && Object.getPrototypeOf(item) === Object.prototype) {
      return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, resolve(entry)]));
    }
    return item;
  };
  return resolve(value) as T;
}

/** The root's font size in px: 16 by default, more when the reader raises their browser's font size. */
const rootFontSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

// The root's font size changes with no event, so one hidden box 1rem wide, there while anything listens, tells every
// listener when it resizes.
const fontListeners = new Set<() => void>();
let probe: { element: HTMLElement; observer: ResizeObserver } | undefined;
const subscribeRootFont = (onChange: () => void) => {
  fontListeners.add(onChange);
  if (!probe) {
    const element = document.body.appendChild(document.createElement('div'));
    element.setAttribute('aria-hidden', 'true');
    element.style.cssText = 'position: absolute; top: 0; left: 0; width: 1rem; height: 0; visibility: hidden';
    const observer = new ResizeObserver(() => fontListeners.forEach((listener) => listener()));
    observer.observe(element);
    probe = { element, observer };
  }
  return () => {
    fontListeners.delete(onChange);
    if (fontListeners.size || !probe) return;
    probe.observer.disconnect();
    probe.element.remove();
    probe = undefined;
  };
};

/** The root's font size in px, re-rendering its caller when it changes: what sizes in px (the session graph, the
 * run graph, the charts, Home's workflow diagram) follow it. */
export function useRootFontSize(): number {
  return useSyncExternalStore(subscribeRootFont, rootFontSize);
}

/** The theme's font (`--font-sans`) at the charts' 12px. */
const chartFont = () => `12px ${resolveVars('var(--font-sans)')}`;

/**
 * Whether the theme's font has loaded (or failed to), re-rendering its caller when it does: ECharts measures text on a
 * canvas and keeps every width it measures for the page's life, so a chart drawn before the font loads would lay out its
 * labels in a fallback's widths for good.
 */
export function useFontLoaded(): boolean {
  const [loaded, setLoaded] = useState(() => document.fonts.check(chartFont()));
  useEffect(() => {
    if (loaded) return;
    let live = true;
    document.fonts
      .load(chartFont())
      .catch(() => undefined)
      .then(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [loaded]);
  return loaded;
}
