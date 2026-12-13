import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Radio, RefreshCw, Search } from 'lucide-react';
import type { Channel, Episode, HistoryEntry, Movie, Settings, Source } from '../../shared/types';
import { concurrent } from '../lib/api';
import { liveList, score } from '../lib/sourceData';
import { stations, type Station, type Route } from '../lib/stations';
import { Player } from './Player';

interface Props {
  browseSingle: boolean;
  sources: Source[];
  sourceId: string;
  changeSource: (id: string) => void;
  active: { source: Source; movie: Movie; episode?: Episode } | null;
  history: HistoryEntry[];
  settings: Settings;
  onPlay: (channel: Channel, source: Source) => void;
  onProgress: (position: number, duration: number) => void;
  manage: () => void;
}

function Logo({ channel }: { channel: Channel }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="station-logo">
      {channel.logo && !failed ? (
        <img
          loading="lazy"
          src={channel.logo}
          referrerPolicy="no-referrer"
          alt=""
          onError={() => setFailed(true)}
        />
      ) : (
        <Radio size={22} />
      )}
    </span>
  );
}

export function Live({
  browseSingle,
  sources,
  sourceId,
  changeSource,
  active,
  history,
  settings,
  onPlay,
  onProgress,
  manage,
}: Props) {
  const source = sources.find((s) => s.id === sourceId);
  const [aggregate, setAggregate] = useState(!browseSingle && settings.combineLive !== false);
  const [routes, setRoutes] = useState<Route[]>([]);
  const channels = useMemo(() => stations(routes), [routes]);
  const [manual, setManual] = useState(false);
  const failed = useRef(new Set<string>());
  const lastRefresh = useRef(0);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setRoutes([]);
    const force = lastRefresh.current !== refresh;
    lastRefresh.current = refresh;
    const results = new Map<string, Route[]>();
    const selected = aggregate ? sources : [source];
    void concurrent(
      selected,
      Math.min(settings.concurrency, 3),
      controller.signal,
      async (item) => {
        try {
          const rows = await liveList(item, controller.signal, force);
          if (controller.signal.aborted) return;
          results.set(
            item.id,
            rows.map((channel) => ({ channel, source: item }))
          );
          setRoutes(selected.flatMap((s) => results.get(s.id) ?? []));
          setLoading(false);
        } catch {
          /* Show other working lists when a provider is unavailable. */
        }
      }
    ).then(() => {
      if (controller.signal.aborted) return;
      if (!results.size) setError('频道暂时无法加载，请稍后重试');
      setGroup((old) =>
        [...results.values()].some((list) => list.some((r) => r.channel.group === old)) ? old : null
      );
      setLoading(false);
    });
    return () => controller.abort();
  }, [aggregate, source, sources, refresh, settings.concurrency]);

  const groups = useMemo(() => [...new Set(channels.map((c) => c.group))], [channels]);
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return channels.filter(
      (c) => (!group || group === c.group) && c.name.toLowerCase().includes(term)
    );
  }, [channels, group, query]);
  const byUrl = useMemo(() => {
    const map = new Map<string, Station>();
    for (const c of channels) for (const r of c.routes) map.set(r.channel.url, c);
    return map;
  }, [channels]);
  const recent = useMemo(
    () =>
      [...new Set(history.filter((h) => h.live).flatMap((h) => byUrl.get(h.movie.id) ?? []))].slice(
        0,
        8
      ),
    [history, byUrl]
  );
  const station = byUrl.get(active?.episode?.url ?? '');
  const current = station?.url;
  const index = matches.findIndex((c) => c.url === current);
  const lead = recent[0] ?? channels[0];
  const ordered = (c: Station) => {
    if (settings.smartSources === false) return c.routes;
    const last = history.find((h) => h.live && byUrl.get(h.movie.id) === c)?.movie.id;
    return [...c.routes].sort(
      (a, b) =>
        Number(b.channel.url === last) - Number(a.channel.url === last) ||
        score(b.source) - score(a.source)
    );
  };
  const play = (c: Station) => {
    failed.current.clear();
    setManual(false);
    const best = ordered(c)[0];
    onPlay(best.channel, best.source);
  };
  const fallback = () => {
    if (manual || settings.failover === false || !station || !active?.episode) return;
    failed.current.add(active.episode.url);
    if (failed.current.size >= 3) return;
    const next = ordered(station).find((r) => !failed.current.has(r.channel.url));
    if (next) onPlay(next.channel, next.source);
  };
  const step = (direction: number) => {
    const n = matches.length;
    if (n) play(matches[index < 0 ? (direction > 0 ? 0 : n - 1) : (index + direction + n) % n]);
  };
  const canStep = matches.length > (index < 0 ? 0 : 1);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const row = box.querySelector<HTMLElement>('[aria-current=true]');
    if (!row) {
      box.scrollTop = 0;
      return;
    }
    const offset = row.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (offset < 0 || offset + row.offsetHeight > box.clientHeight)
      box.scrollTop += offset - (box.clientHeight - row.offsetHeight) / 2;
  }, [current, matches]);

  return (
    <section className="live-page">
      <header className="live-title">
        <h1>在线直播</h1>
        {sources.length > 0 && (
          <>
            {!aggregate && (
              <select
                aria-label="选择直播源"
                value={aggregate ? '' : sourceId}
                onChange={(e) => {
                  setGroup(null);
                  setQuery('');
                  setAggregate(!e.target.value);
                  if (e.target.value) changeSource(e.target.value);
                }}
              >
                <option value="">全部直播源</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <button
              className="icon-button"
              aria-label="刷新频道"
              disabled={loading}
              onClick={() => setRefresh((n) => n + 1)}
            >
              <RefreshCw size={17} className={loading ? 'spinning' : ''} />
            </button>
          </>
        )}
      </header>
      <div className="live-layout">
        <div className="live-stage">
          {active?.episode ? (
            <Player
              source={active.source}
              onFailure={fallback}
              movie={active.movie}
              episode={active.episode}
              settings={{ ...settings, autoNext: false, rate: 1 }}
              start={0}
              opening={0}
              onProgress={onProgress}
              live={{ step, canStep }}
            />
          ) : (
            <div className="station-cover">
              {lead ? (
                <>
                  <Logo key={lead.id} channel={lead} />
                  <small>{recent.length ? '上次观看' : lead.group}</small>
                  <h2>{lead.name}</h2>
                  <button className="feature-action" onClick={() => play(lead)}>
                    <Play size={17} fill="currentColor" />
                    观看直播
                  </button>
                </>
              ) : (
                <Radio size={48} />
              )}
            </div>
          )}
          {active && (
            <div className="now-playing">
              <div aria-live="polite">
                <strong>{active.movie.title}</strong>
                <small>{active.movie.category}</small>
              </div>
              <button disabled={!canStep} onClick={() => step(-1)}>
                <ChevronLeft size={18} />
                上一台
              </button>
              <button disabled={!canStep} onClick={() => step(1)}>
                下一台
                <ChevronRight size={18} />
              </button>
            </div>
          )}
          {station && station.routes.length > 1 && (
            <details key={station.id} className="playback-options">
              <summary>
                播放选项{' '}
                <small>
                  {manual ? '手动选线' : settings.failover !== false ? '自动换线' : '切换线路'}
                </small>
                <ChevronRight size={15} />
              </summary>
              <div className="tabs editions">
                <button
                  aria-pressed={!manual}
                  className={!manual ? 'active' : ''}
                  onClick={() => {
                    setManual(false);
                    failed.current.clear();
                  }}
                >
                  {settings.failover !== false ? '自动换线' : '自动选线'}
                </button>
                {station.routes.map((r, i) => (
                  <button
                    key={r.channel.url}
                    aria-pressed={active?.episode?.url === r.channel.url}
                    className={active?.episode?.url === r.channel.url ? 'active' : ''}
                    onClick={() => {
                      setManual(true);
                      onPlay(r.channel, r.source);
                    }}
                  >
                    {i + 1} · {r.source.name}
                  </button>
                ))}
              </div>
            </details>
          )}
          {recent.length > 0 && (
            <div className="recent-stations">
              <span>最近观看</span>
              {recent.map((c) => (
                <button key={c.id} aria-pressed={current === c.url} onClick={() => play(c)}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <aside className="guide" aria-label="频道列表">
          {!source ? (
            <div className="guide-state">
              暂无可用频道
              <button className="button primary" onClick={manage}>
                打开偏好设置
              </button>
            </div>
          ) : loading ? (
            <div role="status" className="guide-state">
              正在读取频道…
            </div>
          ) : error ? (
            <div role="alert" className="guide-state">
              {error}
              <button className="button" onClick={() => setRefresh((n) => n + 1)}>
                重试
              </button>
            </div>
          ) : (
            <>
              <label className="guide-search">
                <Search size={17} />
                <input
                  type="search"
                  aria-label="搜索频道"
                  placeholder="搜索频道"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <span>{matches.length}</span>
              </label>
              <div className="tabs station-groups">
                {[null, ...groups].map((g) => (
                  <button
                    key={g === null ? 'all' : 'g' + g}
                    className={g === group ? 'active' : ''}
                    aria-pressed={g === group}
                    onClick={() => setGroup(g)}
                  >
                    {g ?? '全部频道'}
                  </button>
                ))}
              </div>
              <div className="station-list" ref={list}>
                {!matches.length && (
                  <div className="guide-state">
                    没有匹配的频道
                    <button
                      className="button"
                      onClick={() => {
                        setQuery('');
                        setGroup(null);
                      }}
                    >
                      清除筛选
                    </button>
                  </div>
                )}
                {matches.map((c, i) => (
                  <button key={c.id} aria-current={i === index} onClick={() => play(c)}>
                    <Logo channel={c} />
                    <span>
                      <strong>{c.name}</strong>
                      <small>{c.group}</small>
                    </span>
                    {i === index ? <b>当前</b> : <Play size={15} fill="currentColor" />}
                  </button>
                ))}
              </div>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
