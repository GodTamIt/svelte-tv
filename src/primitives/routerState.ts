// SPDX-License-Identifier: BSD-2-Clause AND Apache-2.0
// Modified for Svelte TV.

import { getContext, type Component, type Snippet } from "svelte";
import { createFocusSignal } from "../core/focusSignal.js";

export interface RouteLocation {
  pathname: string;
  search: string;
  hash: string;
  query: Record<string, string>;
  state?: unknown;
  /** Names the history entry: Back returns to the same key, a new visit gets another. */
  key: string;
}
export interface NavigateOptions { replace?: boolean; state?: unknown }
export interface Router {
  location: () => RouteLocation;
  navigate: (to: string | number, options?: NavigateOptions) => boolean;
  beforeLeave: (callback: (to: RouteLocation) => boolean | void) => () => void;
  href: (to: string) => string;
  destroy: () => void;
}
export interface RouteProps {
  location: RouteLocation;
  params: Record<string, string>;
  isAlive: () => boolean;
  children?: Snippet;
}
export interface RouteDefinition {
  id?: string;
  path: string;
  component: Component<RouteProps>;
  children?: readonly RouteDefinition[];
  keepAlive?: boolean;
  shouldDispose?: (id: string) => boolean;
  preload?: (props: RouteProps) => void;
}
export interface RouterProps {
  routes?: readonly RouteDefinition[];
  children?: Snippet<[Router]>;
  fallback?: Snippet;
}

const base = "https://svelte-tv.invalid";
export const SSR_PATH = "/";
export const routerContext = Symbol("svelte-tv.router");

export function useRouter(): Router {
  const router = getContext<Router | undefined>(routerContext);
  if (!router) throw new Error("useRouter must be called inside a router");
  return router;
}

export const useNavigate = () => useRouter().navigate;
export const useLocation = () => useRouter().location;

// History entries outlive a reload, so keys from an earlier load must not recur.
const session = Math.random().toString(36).slice(2, 8);
let keys = 0;
const nextKey = () => `${session}.${(++keys).toString(36)}`;

function location(to: string, state?: unknown, from = SSR_PATH, key = nextKey()): RouteLocation {
  // `//titles/42` would parse as a URL whose host is `titles`; joining
  // `${parent}/${id}` under `/` produces exactly that.
  const url = new URL(to.replace(/^\/{2,}/, "/"), base + from);
  const query: Record<string, string> = Object.create(null);
  url.searchParams.forEach((value, key) => { query[key] = value; });
  return { pathname: url.pathname, search: url.search, hash: url.hash, query, state, key };
}

function path({ pathname, search, hash }: RouteLocation) { return pathname + search + hash; }

// A second press of the button that navigated here must not need a second Back.
function repeats(next: RouteLocation, current: RouteLocation, replace?: boolean) {
  return !replace && next.state === undefined && current.state === undefined && path(next) === path(current);
}

function guards() {
  const listeners = new Set<(to: RouteLocation) => boolean | void>();
  return {
    beforeLeave(callback: (to: RouteLocation) => boolean | void) {
      listeners.add(callback);
      return () => { listeners.delete(callback); };
    },
    allows(to: RouteLocation) {
      for (const listener of listeners) if (listener(to) === false) return false;
      return true;
    },
    destroy() { listeners.clear(); },
  };
}

export function createMemoryRouter(initial = SSR_PATH): Router {
  const [read, write] = createFocusSignal(location(initial));
  const entries = [read()];
  let cursor = 0;
  const guard = guards();
  return {
    location: read,
    href: (to) => path(location(to, undefined, path(read()))),
    navigate(to, { replace, state } = {}) {
      if (typeof to === "number") {
        const next = entries[cursor + to];
        if (!next || !guard.allows(next)) return false;
        cursor += to;
        write(next);
      } else {
        const next = location(to, state, path(read()));
        if (repeats(next, read(), replace)) return true;
        if (!guard.allows(next)) return false;
        if (replace) entries[cursor] = next;
        else entries.splice(++cursor, entries.length - cursor, next);
        write(next);
      }
      return true;
    },
    beforeLeave: guard.beforeLeave,
    destroy: guard.destroy,
  };
}

export function bindEvent(target: EventTarget, type: string, handler: EventListener) {
  target.addEventListener(type, handler);
  return () => target.removeEventListener(type, handler);
}

export function hashParser(value: string, currentHash = (typeof window !== "undefined" && window.location?.hash) || "") {
  const to = value.replace(/^.*?#/, "");
  if (to.startsWith("/")) return to;
  const [, current = SSR_PATH] = currentHash.split("#", 2);
  return `${current || SSR_PATH}#${to}`;
}

interface HashEntry {
  __svelteTvHashRouter: string;
  index: number;
  key: string;
  path: string;
  state: unknown;
}

function hashEntry(state: unknown): HashEntry | undefined {
  if (!state || typeof state !== "object") return;
  const entry = state as Partial<HashEntry>;
  if (
    typeof entry.__svelteTvHashRouter === "string" && Number.isInteger(entry.index) &&
    typeof entry.key === "string" && typeof entry.path === "string"
  ) {
    return entry as HashEntry;
  }
}

export function createHashRouter(target: Window | undefined = typeof window === "undefined" ? undefined : window): Router {
  // NativeScript's canvas polyfill defines a `window` with a stub location and
  // no history, so test for what the hash router uses rather than for `window`.
  if (
    typeof target?.history?.replaceState !== "function" ||
    typeof target.location?.hash !== "string"
  ) return createMemoryRouter();
  const { history, location: browserLocation } = target;

  function adopt(current = SSR_PATH): HashEntry {
    const source = browserLocation.hash;
    const entry = {
      __svelteTvHashRouter: `${Date.now()}:${Math.random()}`,
      index: 0,
      key: nextKey(),
      path: source ? hashParser(source, "#" + current) : SSR_PATH,
      state: history.state,
    };
    history.replaceState(entry, "");
    return entry;
  }

  let entry = hashEntry(history.state) ?? adopt();
  let reverting: number | undefined;
  const [read, write] = createFocusSignal(location(entry.path, entry.state, SSR_PATH, entry.key));
  const guard = guards();
  const update = () => {
    // The History API has no relative position for entries outside this managed run.
    const landed = hashEntry(history.state) ?? adopt(path(read()));
    const inRun = landed.__svelteTvHashRouter === entry.__svelteTvHashRouter;
    if (inRun && landed.index === entry.index) {
      reverting = undefined;
      return;
    }
    if (inRun && landed.index === reverting) return;
    const next = location(landed.path, landed.state, SSR_PATH, landed.key);
    if (inRun && !guard.allows(next)) {
      // Undo the traversal rather than replacing the destination (which may also fire hashchange).
      reverting = landed.index;
      history.go(entry.index - landed.index);
      return;
    }
    entry = landed;
    reverting = undefined;
    write(next);
  };
  const stopHash = bindEvent(target, "hashchange", update);
  const stopPop = bindEvent(target, "popstate", update);
  return {
    location: read,
    href: (to) => "#" + path(location(to, undefined, path(read()))),
    navigate(to, { replace, state } = {}) {
      if (reverting !== undefined) return false;
      if (typeof to === "number") {
        // Before the first entry is outside the app, which Back should leave instead.
        if (entry.index + to < 0) return false;
        if (to !== 0) history.go(to);
      } else {
        const next = location(to, state, path(read()));
        if (repeats(next, read(), replace)) return true;
        if (!guard.allows(next)) return false;
        const current = hashEntry(history.state) ?? adopt(path(read()));
        const nextEntry = { ...current, index: current.index + (replace ? 0 : 1), key: next.key, path: path(next), state };
        if (replace) history.replaceState(nextEntry, "", "#" + nextEntry.path);
        else history.pushState(nextEntry, "", "#" + nextEntry.path);
        entry = nextEntry;
        write(next);
      }
      return true;
    },
    beforeLeave: guard.beforeLeave,
    destroy() { stopHash(); stopPop(); guard.destroy(); },
  };
}

function decode(value: string) {
  try { return decodeURIComponent(value); }
  catch { return value; }
}

export function matchRoute(pattern: string, pathname: string) {
  const segments = pathname.split("/").filter(Boolean);
  const tokens = pattern.split("/").filter(Boolean);
  const params: Record<string, string> = Object.create(null);
  let misses: (Set<number> | undefined)[] | undefined;
  const isOptional = (token: string | undefined) => token?.startsWith(":") && token.endsWith("?");

  function capture(name: string, segment: string) {
    if (!(name in params)) params[name] = decode(segment);
  }

  function match(tokenIndex: number, index: number): number | undefined {
    if (tokenIndex === tokens.length) return index === segments.length ? 0 : undefined;
    const token = tokens[tokenIndex]!;
    const segment = segments[index];
    if (token.startsWith("*")) {
      if (tokenIndex !== tokens.length - 1) return;
      params[token.slice(1) || "splat"] = decode(segments.slice(index).join("/"));
      return -1;
    }
    if (isOptional(token)) {
      if (misses?.[tokenIndex]?.has(index)) return;
      let end = tokenIndex + 1;
      while (isOptional(tokens[end])) end++;
      const limit = Math.min(end - tokenIndex, segments.length - index);
      // Let a required suffix match first, but fill named params before a catch-all.
      const trailing = end === tokens.length || tokens[end]!.startsWith("*");
      for (let count = trailing ? limit : 0; count <= limit; count++) {
        const score = match(end, index + count);
        if (score === undefined) continue;
        for (let offset = count - 1; offset >= 0; offset--) {
          capture(tokens[tokenIndex + offset]!.slice(1, -1), segments[index + offset]!);
        }
        return score + count * 2;
      }
      // Different optional prefixes can leave exactly the same suffix to match.
      const missed = (misses ??= []);
      (missed[tokenIndex] ??= new Set()).add(index);
    } else if (token.startsWith(":") && segment !== undefined) {
      const score = match(tokenIndex + 1, index + 1);
      if (score !== undefined) {
        capture(token.slice(1), segment);
        return score + 2;
      }
    } else if (token === segment) {
      const score = match(tokenIndex + 1, index + 1);
      if (score !== undefined) return score + 3;
    }
  }

  const score = match(0, 0);
  if (score !== undefined) return { params, score };
}

export interface RouteRecord {
  key: string;
  id: string;
  pattern: string;
  route: RouteDefinition;
  children: RouteRecord[];
}

export interface RoutePresentation {
  record: RouteRecord;
  location: RouteLocation;
  params: Record<string, string>;
  active: boolean;
}

export function routeRecords(routes: readonly RouteDefinition[], parent = "", ancestors: string[] = []): RouteRecord[] {
  return routes.map((route) => {
    const pattern = "/" + [parent, route.path].join("/").split("/").filter(Boolean).join("/");
    const id = route.id ?? pattern;
    const lineage = [...ancestors, id];
    return {
      key: JSON.stringify(lineage), id, pattern, route,
      children: routeRecords(route.children ?? [], pattern, lineage),
    };
  });
}

export function resolveRouteBranch(records: readonly RouteRecord[], pathname: string) {
  let best: { route: RouteDefinition; params: Record<string, string>; score: number; branch: RouteRecord[] } | undefined;
  function visit(records: readonly RouteRecord[], parents: RouteRecord[]) {
    for (const record of records) {
      const branch = [...parents, record];
      const match = matchRoute(record.pattern, pathname);
      if (match && (!best || match.score > best.score || (match.score === best.score && branch.length > best.branch.length))) {
        best = { route: record.route, ...match, branch };
      }
      visit(record.children, branch);
    }
  }
  visit(records, []);
  return best;
}

export function resolveRoute(routes: readonly RouteDefinition[], current: RouteLocation) {
  const match = resolveRouteBranch(routeRecords(routes), current.pathname);
  if (match) return { route: match.route, params: match.params, score: match.score };
}

export function KeepAliveRoute(route: RouteDefinition): RouteDefinition {
  return { ...route, keepAlive: true };
}

export const SUPPORTS_PROXY = typeof Proxy === "function";
export function createMemoWithoutProxy<T extends Record<string | symbol, unknown>>(read: () => T, keys = Object.keys(read())): T {
  const target = {} as T;
  for (const key of keys) Object.defineProperty(target, key, { enumerable: true, configurable: true, get: () => read()[key] });
  return target;
}

export function collectDynamicParams(branches: { routes: { pattern?: string }[] }[]): string[] {
  const params = new Set<string>();
  for (const { routes } of branches) {
    for (const { pattern } of routes) {
      for (const match of pattern?.match(/:\w+/g) ?? []) params.add(match.slice(1));
    }
  }
  return [...params];
}
