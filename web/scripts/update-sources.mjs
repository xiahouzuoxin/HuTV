import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readBoundedText } from '../shared/bounded.ts';
import { publicSource, liveCategories, vodURLs, liveURLs } from '../shared/publicSources.ts';
const upstream = {
  vod: 'https://raw.githubusercontent.com/cms-player/vod-source/main/source.json',
  live: 'https://raw.githubusercontent.com/iptv-org/iptv/master/PLAYLISTS.md',
};
const digest = (s) => createHash('sha256').update(s).digest('hex');
const encode = (x) => JSON.stringify(x, null, 2) + '\n';
async function get(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!r.ok) throw Error('HTTP ' + r.status);
  return readBoundedText(r);
}
export function candidates(type, text) {
  const byUrl = new Map();
  if (type === 'vod') {
    const json = JSON.parse(text.replace(/,\s*([}\]])/g, '$1'));
    for (const row of Array.isArray(json) ? json : json.sites ?? []) {
      const url = row?.api ?? row?.url;
      if (vodURLs.has(url) && typeof row.name === 'string') byUrl.set(url, row.name);
    }
  } else {
    for (const url of liveURLs)
      if (text.includes(url)) {
        const key = url.split('/').pop().split('.')[0];
        byUrl.set(url, 'IPTV-org ' + liveCategories[key]);
      }
  }
  return [...byUrl].map(([url, name]) => {
    const s = publicSource({ name, url }, type === 'vod' ? 'cms' : 'live');
    return { name: s.name, url };
  });
}
async function build(type, dir, read) {
  let old = [];
  try {
    old = JSON.parse(await readFile(join(dir, type + '.json'), 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  try {
    const rows = candidates(type, await read(upstream[type]));
    if (!rows.length) throw Error('Empty upstream');
    const valid = [];
    for (let i = 0; i < rows.length; i += 3) {
      const batch = await Promise.all(
        rows.slice(i, i + 3).map(async (item) => {
          try {
            const raw = await read(item.url + (type === 'vod' ? '?ac=list&pg=1' : ''));
            const ok =
              type === 'vod'
                ? JSON.parse(raw)?.list?.some((v) => v.vod_id && v.vod_name)
                : raw.includes('#EXTINF:') && /^https?:\/\//m.test(raw);
            if (ok) return item;
          } catch {
            /* A single upstream failure should not discard the directory. */
          }
          console.warn('Unavailable:', item.url);
        })
      );
      valid.push(...batch.filter(Boolean));
    }
    if (valid.length) return valid;
    throw Error('No usable additions');
  } catch (e) {
    console.warn(type, e.message, 'keeping previous list');
    return old.map((x) => {
      const { name, url } = publicSource(x, type === 'vod' ? 'cms' : 'live');
      return { name, url };
    });
  }
}
export async function update(dir, read = get) {
  await mkdir(dir, { recursive: true });
  const [vod, live] = await Promise.all(['vod', 'live'].map((type) => build(type, dir, read)));
  if (!vod.length && !live.length) throw Error('No valid directory to publish');
  const files = { vod: digest(encode(vod)), live: digest(encode(live)) };
  const manifest = { schema: 1, version: digest(encode(files)), files };
  for (const [key, data] of Object.entries({
    vod,
    live,
    manifest,
    metadata: { upstream, counts: { vod: vod.length, live: live.length } },
  }))
    await writeFile(join(dir, key + '.json'), encode(data));
  console.log('Checked directory:', vod.length, 'VOD,', live.length, 'live');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await update(process.argv[2]);
