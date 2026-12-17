import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { defaults } from '../shared/defaults';
import { publicSource } from '../shared/publicSources';
import { batches, searchSources, mergeSources, directoryUpdate } from '../src/lib/sourceData';
import { stations } from '../src/lib/stations';
import { allowedURL } from '../worker/index';
const extra = publicSource(
  { name: '公共测试', url: 'https://api.tiankongapi.com/api.php/provide/vod/' },
  'cms'
);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
afterEach(() => vi.unstubAllGlobals());
describe('public sources', () => {
  it('keeps all original defaults, user edits, exclusions and deletions', () => {
    expect(defaults.filter((s) => s.enabled && s.kind === 'cms')).toHaveLength(13);
    expect(defaults.filter((s) => s.enabled && s.kind === 'live')).toHaveLength(3);
    const personal = [{ ...defaults[1], enabled: false, name: 'custom' }, ...defaults.slice(2)];
    const merged = mergeSources(personal, [...defaults, extra, extra], [extra.id]);
    expect(merged.slice(0, -1)).toEqual(personal);
    expect(merged.at(-1)).toEqual({ ...extra, enabled: false });
    expect(mergeSources([{ ...extra, id: 'mine', enabled: false }], [extra], [])).toHaveLength(1);
  });
  it('rejects unexpected URLs and limits new proxy targets to CMS paths', () => {
    expect(() => publicSource({ ...extra, url: 'https://example.com/vod' }, 'cms')).toThrow();
    expect(allowedURL(extra.url + '?ac=detail&wd=a', {}).origin).toBe(new URL(extra.url).origin);
    expect(() => allowedURL(extra.url + 'other', {})).toThrow();
    expect(() => allowedURL(extra.url + '?url=test', {})).toThrow();
  });
  it('checks only the manifest for unchanged data and rejects partial updates', async () => {
    const vod = JSON.stringify([extra]);
    const files = { vod: sha(vod), live: sha('[]') };
    let version = sha('1');
    const read = vi.fn(
      async (url: string) =>
        new Response(
          url.endsWith('manifest.json')
            ? JSON.stringify({ schema: 1, version, files })
            : url.endsWith('vod.json')
            ? vod
            : '[]'
        )
    );
    vi.stubGlobal('fetch', read);
    const signal = new AbortController().signal;
    const first = await directoryUpdate(undefined, signal);
    expect(first.sources).toEqual([extra]);
    expect((await directoryUpdate(first, signal)).sources).toEqual([extra]);
    expect(read).toHaveBeenCalledTimes(4);
    version = sha('2');
    files.live = sha('missing');
    await expect(directoryUpdate(first, signal)).rejects.toThrow('目录版本');
    expect(first.sources).toEqual([extra]);
  });
  it('counts distinct source hits, exhausts sparse searches and supports full search', async () => {
    const sources = defaults.filter((s) => s.kind === 'cms').slice(0, 13);
    for (const [hits, all, expected] of [
      [[0, 1, 2], false, 3],
      [[0, 1, 9], false, 10],
      [[0, 1], false, 13],
      [[], false, 13],
      [[0, 1, 2], true, 13],
    ] as const) {
      const seen: string[] = [];
      const used = await searchSources(
        sources,
        2,
        new AbortController().signal,
        async (source) => {
          seen.push(source.id);
          return hits.some((index) => sources[index] === source);
        },
        all
      );
      expect(used).toBe(expected);
      expect(seen).toEqual(sources.slice(0, expected).map((s) => s.id));
    }
  });
  it('keeps the initial playback matching budget', async () => {
    for (const [enough, all, total] of [
      [true, false, 3],
      [false, false, 8],
      [true, true, 13],
    ] as const) {
      const job = vi.fn(async () => {});
      await batches(defaults.slice(0, 13), 4, new AbortController().signal, job, () => enough, all);
      expect(job).toHaveBeenCalledTimes(total);
    }
  });
  it('retains unique streams and distinguishes regional variants', () => {
    const channel = {
      id: '1',
      url: 'https://example.com/1',
      name: '频道 (720p)',
      group: '测试',
      logo: '',
    };
    const list = stations(
      ['频道 (720p)', '频道', '频道 (粤语)', '频道'].map((name, i) => ({
        source: defaults[13],
        channel: { ...channel, name, url: channel.url + (i % 3) },
      }))
    );
    expect(list.map((s) => s.routes.length)).toEqual([2, 1]);
  });
});
