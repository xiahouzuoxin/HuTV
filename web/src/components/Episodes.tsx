import { useEffect, useState } from 'react';
import type { Episode } from '../../shared/types';
import { seasonOf } from '../lib/catalog';

export function Episodes({
  episodes,
  active,
  choose,
}: {
  episodes: Episode[];
  active?: Episode;
  choose: (episode: Episode) => void;
}) {
  const [reverse, setReverse] = useState(false);
  const [season, setSeason] = useState(seasonOf(active?.name ?? episodes[0].name));
  const [page, setPage] = useState(0);
  const seasons = [...new Set(episodes.map((e) => seasonOf(e.name)))];
  const selected = seasons.includes(season) ? season : seasons[0];
  const list = episodes.filter((e) => seasonOf(e.name) === selected);
  if (reverse) list.reverse();
  const size = 36;
  const current = Math.min(page, Math.floor((list.length - 1) / size));
  useEffect(() => {
    if (!active || !episodes.some((e) => e.id === active.id)) return;
    const target = seasonOf(active.name);
    setSeason(target);
    const group = episodes.filter((e) => seasonOf(e.name) === target);
    if (reverse) group.reverse();
    setPage(Math.floor(group.findIndex((e) => e.id === active.id) / size));
  }, [active?.id, reverse, episodes]);
  return (
    <>
      <div className="episode-tools">
        {seasons.length > 1 && (
          <select
            aria-label="选择季"
            value={selected}
            onChange={(e) => {
              setSeason(e.target.value);
              setPage(0);
            }}
          >
            {seasons.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
        {list.length > size && (
          <select
            aria-label="集数范围"
            value={current}
            onChange={(e) => setPage(Number(e.target.value))}
          >
            {Array.from({ length: Math.ceil(list.length / size) }, (_, i) => (
              <option key={i} value={i}>
                {list[i * size].name} – {list[Math.min((i + 1) * size, list.length) - 1].name}
              </option>
            ))}
          </select>
        )}
        {list.length > 1 && (
          <button
            onClick={() => {
              setReverse(!reverse);
              setPage(0);
            }}
          >
            {reverse ? '正序' : '倒序'}
          </button>
        )}
      </div>
      <div className="episode-grid">
        {list.slice(current * size, (current + 1) * size).map((e) => (
          <button
            key={e.id}
            className={e.id === active?.id ? 'active' : ''}
            aria-current={e.id === active?.id}
            onClick={() => choose(e)}
          >
            {e.name}
          </button>
        ))}
      </div>
    </>
  );
}
