import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Radio, RefreshCw, Search } from 'lucide-react';
import type { Channel, Episode, HistoryEntry, Movie, Settings, Source } from '../../shared/types';
import { fetchText } from '../lib/api';
import { parseLive } from '../lib/model';
import { Player } from './Player';

interface Props {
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
  const [channels, setChannels] = useState<Channel[]>([]);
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
    setChannels([]);
    fetchText(source.url, controller.signal, source.requestMode)
      .then((text) => {
        if (controller.signal.aborted) return;
        const rows = parseLive(text, source.url);
        if (!rows.length) throw Error('此列表没有浏览器可用的频道');
        setChannels(rows);
        setGroup((old) => (rows.some((c) => c.group === old) ? old : null));
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : '无法读取频道列表');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [source, refresh]);

  const groups = useMemo(() => [...new Set(channels.map((c) => c.group))], [channels]);
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return channels.filter(
      (c) => (!group || group === c.group) && c.name.toLowerCase().includes(term)
    );
  }, [channels, group, query]);
  const recent = useMemo(() => {
    const byUrl = new Map(channels.map((c) => [c.url, c]));
    return history
      .filter((h) => h.live && h.source.id === sourceId)
      .flatMap((h) => byUrl.get(h.movie.id) ?? [])
      .slice(0, 8);
  }, [channels, history, sourceId]);
  const current = active?.source.id === sourceId ? active.episode?.url : undefined;
  const index = matches.findIndex((c) => c.url === current);
  const lead = recent[0] ?? channels[0];
  const play = (c: Channel) => {
    if (source) onPlay(c, source);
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
            <select
              aria-label="选择直播源"
              value={sourceId}
              onChange={(e) => {
                setGroup(null);
                setQuery('');
                changeSource(e.target.value);
              }}
            >
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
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
                <small>
                  {active.movie.category} · {active.source.name}
                </small>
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
              暂无可用的直播订阅
              <button className="button primary" onClick={manage}>
                管理直播订阅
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
