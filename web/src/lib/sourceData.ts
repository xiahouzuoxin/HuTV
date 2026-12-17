import { openDB } from 'idb';
import type { Source, Movie, Channel } from '../../shared/types';
import { defaults } from '../../shared/defaults';
import { publicSource } from '../../shared/publicSources';
import { readBoundedText } from '../../shared/bounded';
import { cms, concurrent, fetchText } from './api';
import { sourceKey, parseLive } from './model';
import { titleKey } from './catalog';

const hour = 3600000;
export const directoryAge = 24 * hour;
const root = 'https://raw.githubusercontent.com/xiahouzuoxin/HuTV/source-data/';
const db = () =>
  openDB('hutv-sources', 1, {
    upgrade(d) {
      d.createObjectStore('meta');
      const cache = d.createObjectStore('cache');
      cache.createIndex('time', 'time');
    },
  });
let connection: ReturnType<typeof db> | undefined;
const storage = () => (connection ??= db());

export interface Directory {
  version: string;
  checked: number;
  sources: Source[];
}
export function mergeSources(personal: Source[], additions: Source[], excluded: string[]) {
  const seen = new Set([...defaults, ...personal].map(sourceKey));
  const sources = [...personal];
  for (const item of additions) {
    const key = sourceKey(item);
    if (seen.has(key) || personal.some((s) => s.id === item.id)) continue;
    seen.add(key);
    sources.push({ ...item, enabled: !excluded.includes(item.id) });
  }
  return sources;
}
async function readFile(file: string, signal: AbortSignal) {
  const r = await fetch(root + file + '.json', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-cache',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  if (!r.ok) throw Error('无法读取公共目录');
  return readBoundedText(r, 128 * 1024);
}
export async function directoryUpdate(old: Directory | undefined, signal: AbortSignal) {
  const manifest = JSON.parse(await readFile('manifest', signal));
  if (
    manifest?.schema !== 1 ||
    typeof manifest.version !== 'string' ||
    !/^[a-f0-9]{64}$/.test(manifest.version)
  )
    throw Error('目录格式不正确');
  if (old && old.version === manifest.version) return { ...old, checked: Date.now() };
  const lists = await Promise.all(
    (['vod', 'live'] as const).map(async (key) => {
      const text = await readFile(key, signal);
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      const digest = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join(
        ''
      );
      if (digest !== manifest.files?.[key]) throw Error('目录版本暂未同步');
      const rows = JSON.parse(text);
      if (!Array.isArray(rows) || rows.length > 100) throw Error('公共目录无效');
      return rows.map((item) => publicSource(item, key === 'vod' ? 'cms' : 'live'));
    })
  );
  const sources = lists.flat();
  if (!sources.length) throw Error('目录为空');
  return { version: manifest.version, checked: Date.now(), sources };
}
export const readDirectory = async (): Promise<Directory | undefined> =>
  (await storage()).get('meta', 'directory');
export const saveDirectory = async (value: Directory) =>
  (await storage()).put('meta', value, 'directory');

type Health = { search?: number; play?: number; failures: number; retryAt: number };
let health = new Map<string, Health>();
export async function loadHealth() {
  const saved = await (await storage()).get('meta', 'health');
  if (saved instanceof Map) health = new Map([...saved, ...health]);
}
export function resetHealth() {
  health.clear();
  void storage()
    .then((d) => d.delete('meta', 'health'))
    .catch(() => {});
}
export async function clearSourceCache() {
  const d = await storage();
  await d.clear('cache');
}
export async function resetSourceData() {
  health.clear();
  const d = await storage();
  await Promise.all([d.clear('cache'), d.clear('meta')]);
}
export function observe(s: Source, kind: 'search' | 'play', ms: number, ok: boolean, exact = true) {
  const key = sourceKey(s);
  const record = health.get(key) ?? { failures: 0, retryAt: 0 };
  const sample = ok ? Math.max(20, 100 - ms / 100 - (exact ? 0 : 25)) : 0;
  record[kind] = (record[kind] ?? 60) * 0.55 + 0.45 * sample;
  if (!ok) {
    record.failures++;
    record.retryAt = Date.now() + Math.min(12 * hour, 60000 * 2 ** (record.failures - 1));
  } else {
    record.failures = 0;
    record.retryAt = 0;
  }
  health.set(key, record);
  if (health.size > 300) health.delete(health.keys().next().value!);
  void storage()
    .then((d) => d.put('meta', health, 'health'))
    .catch(() => {});
}
export function score(s: Source) {
  const h = health.get(sourceKey(s));
  return h ? Math.round((h.search ?? 60) * 0.35 + (h.play ?? 60) * 0.65) : 60;
}
export function ranked(sources: Source[], auto = true) {
  if (!auto) return sources;
  const ready = sources.filter((s) => (health.get(sourceKey(s))?.retryAt ?? 0) <= Date.now());
  return [...(ready.length ? ready : sources)].sort((a, b) => score(b) - score(a));
}
export function searchOrder(sources: Source[]) {
  const preferred = ranked(sources);
  const ready = new Set(preferred);
  return [...preferred, ...sources.filter((s) => !ready.has(s))];
}

export async function searchSources(
  sources: Source[],
  limit: number,
  signal: AbortSignal,
  work: (source: Source) => Promise<boolean>,
  all: boolean
) {
  let used = 0;
  // Each parallel task fills one hit, replacing empty or failed sources immediately.
  const targets = all ? sources : sources.slice(0, 3);
  await concurrent(targets, limit, signal, async () => {
    while (!signal.aborted && used < sources.length) {
      const found = await work(sources[used++]);
      if (found || all) return;
    }
  });
  return used;
}

export async function batches(
  sources: Source[],
  limit: number,
  signal: AbortSignal,
  work: (source: Source) => Promise<void>,
  enough: () => boolean,
  all = false
) {
  let used = 0;
  for (const n of all ? [sources.length] : [3, 5]) {
    const batch = sources.slice(used, used + n);
    if (!batch.length || signal.aborted) break;
    await concurrent(batch, limit, signal, work);
    used += batch.length;
    if (enough()) break;
  }
  return used;
}
async function cached<T>(
  key: string,
  ttl: number,
  bypass: boolean,
  signal: AbortSignal,
  read: () => Promise<T>,
  compact: (value: T) => T = (value) => value
): Promise<T> {
  if (!bypass) {
    const hit = await storage()
      .then((d) => d.get('cache', key))
      .catch(() => null);
    if (hit && Date.now() - hit.time < ttl) return hit.value;
  }
  signal.throwIfAborted();
  const value = await read();
  signal.throwIfAborted();
  void storage()
    .then(async (d) => {
      const tx = d.transaction('cache', 'readwrite');
      await tx.store.put({ value: compact(value), time: Date.now() }, key);
      const size = await tx.store.count();
      if (size > 96) {
        const oldest = await tx.store.index('time').getAllKeys(undefined, size - 96);
        for (const id of oldest) await tx.store.delete(id);
      }
      await tx.done;
    })
    .catch(() => {});
  return value;
}
const searchKey = (s: Source, term: string) =>
  JSON.stringify([s.id, sourceKey(s), s.requestMode, term]);

// Inspect the same IndexedDB records as searchItems without initiating a network request.
export async function cachedTitle(s: Source, term: string): Promise<Movie[] | undefined> {
  try {
    const hit = await (await storage()).get('cache', searchKey(s, term));
    if (hit && Date.now() - hit.time < 6 * hour && Array.isArray(hit.value)) return hit.value;
  } catch {
    // Browsing also works without IndexedDB.
  }
}

export function searchItems(
  s: Source,
  term: string,
  signal: AbortSignal,
  mode: 'match' | 'search' | 'refresh' = 'match'
) {
  const key = searchKey(s, term);
  return cached<Movie[]>(
    key,
    mode === 'match' ? 6 * hour : hour / 2,
    mode === 'refresh',
    signal,
    async () => {
      const start = performance.now();
      try {
        const { items } = await cms(s, 'search', { wd: term }, signal, mode === 'refresh');
        observe(
          s,
          'search',
          performance.now() - start,
          true,
          items.some((m) => titleKey(m.title) === titleKey(term))
        );
        return items;
      } catch (e) {
        if (!signal.aborted) observe(s, 'search', 0, false);
        throw e;
      }
    },
    // Use search results to skip duplicate streams in this session only.
    (items) => items.map((m) => ({ ...m, episodes: [] }))
  );
}
export function liveList(s: Source, signal: AbortSignal, refresh: boolean) {
  return cached<Channel[]>(
    'live:' + sourceKey(s) + ':' + s.requestMode,
    12 * hour,
    refresh,
    signal,
    async () => {
      const rows = parseLive(await fetchText(s.url, signal, s.requestMode), s.url);
      if (!rows.length) throw Error('此列表没有浏览器可用的频道');
      return rows;
    }
  );
}
