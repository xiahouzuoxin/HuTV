import type { Source } from './types.ts';

// Only these exact public endpoints may be tested or used automatically.
// Directory files are data, never code or instructions to fetch arbitrary URLs.
const cmsHosts = [
  'api.tiankongapi.com',
  'collect.wolongzy.cc',
  'www.feisuzyapi.com',
  'cj.ffzyapi.com',
  'api.apibdzy.com',
  'hhzyapi.com',
  'www.huyaapi.com',
  'm3u8.apiyhzy.com',
];
export const liveCategories: Record<string, string> = {
  documentary: '纪录片',
  science: '科学',
  education: '教育',
  music: '音乐',
  sports: '体育',
  travel: '旅行',
};
export const vodURLs = new Set(cmsHosts.map((host) => 'https://' + host + '/api.php/provide/vod/'));
export const liveURLs = new Set(
  Object.keys(liveCategories).map(
    (key) => 'https://iptv-org.github.io/iptv/categories/' + key + '.m3u'
  )
);
export function publicSource(input: unknown, kind: Source['kind']): Source {
  const item = input as { name?: unknown; url?: unknown };
  if (
    typeof item?.url !== 'string' ||
    !(kind === 'cms' ? vodURLs : liveURLs).has(item.url) ||
    typeof item.name !== 'string' ||
    !item.name.trim() ||
    item.name.length > 60 ||
    /[<>\u0000-\u001f]/.test(item.name)
  )
    throw Error('公共目录包含不受支持的订阅');
  return {
    id: 'public:' + item.url,
    name: item.name.trim(),
    kind,
    url: item.url,
    enabled: true,
    requestMode: 'auto',
  };
}
