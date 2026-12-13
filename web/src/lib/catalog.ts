import type { Movie, SearchResult, Source } from '../../shared/types';

export type Edition = { movie: Movie; source: Source };
export function titleKey(title: string) {
  return title.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
}

export function groupTitles(results: SearchResult[]) {
  const groups = new Map<string, Edition[]>();
  for (const { source, items } of results) {
    for (const movie of items) {
      const key = JSON.stringify([titleKey(movie.title), movie.year, mediaKind(movie)]);
      const group = groups.get(key) ?? [];
      group.push({ source, movie });
      groups.set(key, group);
    }
  }
  return [...groups.values()];
}

export function mediaKind(movie: Movie) {
  if (/剧集|连续剧|电视剧|美剧|韩剧|日剧|国产剧|港剧|台剧|欧美剧|海外剧/.test(movie.category))
    return 'tv';
  if (/电影|片$/.test(movie.category)) return 'movie';
  return '';
}

// Only use explicit season labels. CMS playback lines are alternate streams.
export function seasonOf(name: string) {
  const match = name.match(/第\s*([一二三四五六七八九十百\d]+)\s*季|\bS(\d+)\s*E\d+/i);
  if (!match) return '其他';
  const n = match[1] || match[2];
  return '第' + (Number(n) || n) + '季';
}

export function matchEpisode(
  episodes: Movie['episodes'],
  current: Movie['episodes'][number],
  single: boolean
) {
  const number = (name: string) => name.trim().match(/^(?:第\s*)?0*(\d+)\s*(?:集|话)?$/)?.[1];
  const n = number(current.name);
  return (
    episodes.find((e) => titleKey(e.name) === titleKey(current.name)) ??
    (n ? episodes.find((e) => number(e.name) === n) : undefined) ??
    (single &&
    episodes.length === 1 &&
    !n &&
    !number(episodes[0].name) &&
    seasonOf(current.name) === '其他' &&
    seasonOf(episodes[0].name) === '其他'
      ? episodes[0]
      : undefined)
  );
}
