import { describe, expect, it } from 'vitest';
import {
  groupTitles,
  matchEpisode,
  seasonOf,
  mergeEditions,
  sameEdition,
} from '../src/lib/catalog';
import type { Episode, Movie, SearchResult } from '../shared/types';

const ep = (name: string): Episode => ({ id: name, line: 'A', url: '', name });
describe('catalog', () => {
  it('groups versions while preserving remakes and different formats', () => {
    const result = (id: string, year: string, category: string): SearchResult => ({
      source: { id, url: '', name: id, enabled: true, kind: 'cms' },
      status: 'done',
      items: [{ id, sourceId: id, title: id === '1' ? 'A B' : 'ＡＢ', year, category } as Movie],
    });
    const groups = groupTitles([
      result('1', '2024', '动作片'),
      result('2', '2024', '电影'),
      result('3', '2022', '电影'),
      result('4', '2024', '美剧'),
    ]);
    expect(groups.map((g) => g.length)).toEqual([2, 1, 1]);
  });
  it('keeps the episode across different number formatting', () => {
    expect(matchEpisode([ep('02'), ep('03')], ep('第2集'), false)?.name).toBe('02');
    expect(matchEpisode([ep('第1集')], ep('第2集'), true)).toBeUndefined();
  });
  it('matches movie streams without conflating seasons', () => {
    expect(matchEpisode([ep('正片')], ep('HD'), true)?.name).toBe('正片');
    expect(matchEpisode([ep('S02E01')], ep('S01E01'), true)).toBeUndefined();
  });
  it('reads explicit seasons only', () => {
    expect(['S02E03', '第2季 第1集', '第24集'].map(seasonOf)).toEqual(['第2季', '第2季', '其他']);
  });
});

it('merges late sources once and excludes remakes and incompatible media', () => {
  const movie = { id: '1', title: 'Ａ B', year: '2025', category: '电影' } as Movie;
  const a = { movie, source: { id: 'a', name: 'a', kind: 'cms' as const, enabled: true, url: '' } };
  const b = { movie: { ...movie, title: 'ab', category: '' }, source: { ...a.source, id: 'b' } };
  expect(sameEdition(movie, b.movie)).toBe(true);
  expect(sameEdition(movie, { ...movie, year: '2024' })).toBe(false);
  expect(sameEdition(movie, { ...movie, category: '国产剧' })).toBe(false);
  expect(mergeEditions([a], [b, a], [b])).toEqual([a, b]);
});
