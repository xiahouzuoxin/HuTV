import { useEffect, useRef, useState } from 'react';
import { RefreshCw, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type { Movie } from '../../shared/types';
import { discoveryTags, type DiscoveryKind } from '../../shared/discovery';
import { cacheFresh, readDiscovery, requestDiscovery } from '../lib/discovery';
import { Card } from './Card';
type Open = (movie: Movie) => void;
type Section = DiscoveryKind | 'home';
export function Discovery({
  onOpen,
  section,
  setSection,
}: {
  onOpen: Open;
  section: Section;
  setSection: (section: Section) => void;
}) {
  const [filter, setFilter] = useState('热门');
  const home = section === 'home';
  return (
    <div className="discovery-content">
      <nav className="catalog-nav">
        {(['home', 'movie', 'tv'] as const).map((key, i) => (
          <button
            key={key}
            aria-pressed={section === key}
            onClick={() => {
              setFilter('热门');
              setSection(key);
            }}
          >
            {['首页', '电影', '剧集'][i]}
          </button>
        ))}
      </nav>
      {!home && (
        <div className="tabs discovery-tags" aria-label="推荐分类">
          {discoveryTags[section].map((tag) => (
            <button
              key={tag}
              className={filter === tag ? 'active' : ''}
              aria-pressed={filter === tag}
              onClick={() => setFilter(tag)}
            >
              {tag}
            </button>
          ))}
        </div>
      )}
      {home ? (
        <>
          <Shelf kind="movie" tag="热门" onOpen={onOpen} featured rail />
          <Shelf kind="tv" tag="热门" onOpen={onOpen} rail />
          <Shelf kind="movie" tag="最新" onOpen={onOpen} rail />
        </>
      ) : (
        <Shelf key={section + filter} kind={section} tag={filter} onOpen={onOpen} />
      )}
      <a className="provider" href="https://movie.douban.com/" target="_blank" rel="noreferrer">
        推荐来自豆瓣 ↗
      </a>
    </div>
  );
}
function Shelf({
  kind,
  tag,
  onOpen,
  featured,
  rail,
}: {
  kind: DiscoveryKind;
  tag: string;
  onOpen: Open;
  featured?: boolean;
  rail?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0),
    [items, setItems] = useState<Movie[]>([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(''),
    [refresh, setRefresh] = useState(0),
    [updatedAt, setUpdatedAt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setLoading(true);
    setItems([]);
    setUpdatedAt(0);
    void (async () => {
      const cached = await readDiscovery(kind, tag);
      if (controller.signal.aborted) return;
      if (cached) {
        setItems(cached.items);
        setUpdatedAt(cached.updatedAt);
        if (!refresh && cacheFresh(cached)) {
          setLoading(false);
          return;
        }
      }
      try {
        const record = await requestDiscovery(kind, tag, controller.signal, refresh > 0);
        if (controller.signal.aborted) return;
        setItems(record.items);
        setUpdatedAt(record.updatedAt);
      } catch (e) {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : '暂时无法获取推荐');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [kind, tag, refresh]);
  const slides = useRef<HTMLDivElement>(null);
  const picks = items.slice(0, 5);
  const label = tag + (kind === 'movie' ? '电影' : '剧集');
  return (
    <section className="shelf">
      {featured && picks.length > 0 && (
        <div className="featured" role="region" aria-label="今日精选">
          <div
            className="slides"
            ref={slides}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.clientWidth)
                setIndex(
                  Math.max(
                    0,
                    Math.min(picks.length - 1, Math.round(el.scrollLeft / el.clientWidth))
                  )
                );
            }}
          >
            {picks.map((pick, i) => (
              <div key={pick.id} className="spotlight" aria-hidden={i !== index}>
                {pick.poster && (
                  <>
                    <img className="ambience" src={pick.poster} alt="" draggable={false} />
                    <img className="feature-art" src={pick.poster} alt="" draggable={false} />
                  </>
                )}
                <div className="feature-copy">
                  <strong>今日精选　 /　 0{i + 1}</strong>
                  <h1>{pick.title}</h1>
                  <p>
                    {pick.rating && '★ ' + pick.rating.value.toFixed(1) + '　·　'}
                    {label}
                  </p>
                  <button
                    tabIndex={i === index ? 0 : -1}
                    className="feature-action"
                    onClick={() => onOpen(pick)}
                  >
                    <Play size={18} fill="currentColor" />
                    查看详情
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="dots">
            {picks.map((m, i) => (
              <button
                key={m.id}
                aria-label={'精选 ' + m.title}
                aria-pressed={i === index}
                onClick={() => {
                  const el = slides.current;
                  if (el)
                    el.scrollTo({
                      left: i * el.clientWidth,
                      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
                        ? 'instant'
                        : 'smooth',
                    });
                }}
              />
            ))}
          </div>
        </div>
      )}
      <div className="section-title">
        <h2>{label}</h2>
        <div className="discovery-status">
          {updatedAt > 0 && <span>{new Date(updatedAt).toLocaleDateString('zh-CN')} 更新</span>}
          <button
            className="icon-button"
            aria-label={rail ? '刷新' + label : '刷新豆瓣推荐'}
            disabled={loading}
            onClick={() => {
              setIndex(0);
              setRefresh((n) => n + 1);
            }}
          >
            <RefreshCw size={16} className={loading ? 'spinning' : ''} />
          </button>
          {rail &&
            [-1, 1].map((d) => (
              <button
                key={d}
                className="icon-button"
                aria-label={label + (d < 0 ? '向左' : '向右')}
                onClick={() => {
                  const el = row.current;
                  if (el) el.scrollBy({ left: d * el.clientWidth * 0.9, behavior: 'smooth' });
                }}
              >
                {d < 0 ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}
              </button>
            ))}
        </div>
      </div>
      {error && (
        <div className="state-error" role="alert">
          <p>
            {error}
            {items.length > 0 ? '，当前保留上次的推荐。' : ''}
          </p>
          <button className="button ghost" onClick={() => setRefresh((n) => n + 1)}>
            重新尝试
          </button>
        </div>
      )}
      {loading && !items.length ? (
        <div className="skeleton-grid">
          {Array.from({ length: 6 }, (_, i) => (
            <div className="skeleton-card" key={i} />
          ))}
        </div>
      ) : items.length > 0 ? (
        <div ref={row} className={rail ? 'poster-rail' : 'movie-grid'}>
          {items.map((movie) => (
            <Card key={movie.id} movie={movie} onClick={() => onOpen(movie)} />
          ))}
        </div>
      ) : !error ? (
        <div className="empty-state">
          <h3>这个分类暂时没有推荐</h3>
          <p>试试其他分类。</p>
        </div>
      ) : null}
    </section>
  );
}
