import { DirectoryPanel } from './components/DirectoryPanel';
import { useDirectory } from './lib/useDirectory';
import {
  batches,
  searchOrder,
  searchSources,
  ranked,
  mergeSources,
  searchItems,
  cachedTitle,
  resetSourceData,
  clearSourceCache,
  score,
} from './lib/sourceData';
import { Live } from './components/Live';
import { Episodes } from './components/Episodes';
import {
  matchEpisode,
  groupTitles,
  mediaKind,
  titleKey,
  mergeEditions,
  sameEdition,
  type Edition,
} from './lib/catalog';
import { clearDiscoveryCache } from './lib/discovery';
import { Discovery } from './components/Discovery';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Compass,
  Radio,
  History,
  Layers,
  Settings as SettingsIcon,
  Search,
  Plus,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  Play,
  RefreshCw,
  Film,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  Download,
  Upload,
  Check,
  ExternalLink,
  LoaderCircle,
  Globe,
  Menu,
} from 'lucide-react';
import type {
  Source,
  Movie,
  Episode,
  Library,
  SearchResult,
  Category,
  Channel,
  HistoryEntry,
} from '../shared/types';
import { defaults } from '../shared/defaults';
import { cms, concurrent } from './lib/api';
import { loadLibrary, saveLibrary, initialLibrary, validateLibrary } from './lib/store';
import { recordKey, sourceKey, time } from './lib/model';
import { Card } from './components/Card';
import { Player } from './components/Player';
import { SourceEditor } from './components/SourceEditor';

type View = 'library' | 'search' | 'live' | 'history' | 'settings';
const nav: { id: View; label: string; icon: typeof Compass }[] = [
  { id: 'library', label: '发现片库', icon: Compass },
  { id: 'live', label: '在线直播', icon: Radio },
  { id: 'history', label: '观看历史', icon: History },
];
interface Detail {
  movie: Movie;
  source: Source;
  episode?: Episode;
  start: number;
  live?: boolean;
}
const message = (e: unknown) => (e instanceof Error ? e.message : '请求失败，请稍后重试');
function Empty({
  icon = <Film />,
  title,
  description,
  children,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{description}</p>
      {children}
    </div>
  );
}
function StateError({ text, retry }: { text: string; retry?: () => void }) {
  return (
    <div className="state-error" role="alert">
      <p>{text}</p>
      {retry && (
        <button className="button ghost" onClick={retry}>
          <RefreshCw size={15} />
          重新尝试
        </button>
      )}
    </div>
  );
}
export default function App() {
  const [library, setLibrary] = useState<Library>(initialLibrary),
    [hydrated, setHydrated] = useState(false),
    [canPersist, setCanPersist] = useState(false),
    [storageError, setStorageError] = useState('');
  const [section, setSection] = useState<'home' | 'movie' | 'tv'>('home');
  const [view, setView] = useState<View>('library'),
    [query, setQuery] = useState(''),
    [keyword, setKeyword] = useState(''),
    [searchRun, setSearchRun] = useState(0),
    [results, setResults] = useState<SearchResult[]>([]),
    [editions, setEditions] = useState<Edition[]>([]),
    [pending, setPending] = useState<Movie | null>(null),
    [searching, setSearching] = useState(false);
  const [selectedSource, setSelectedSource] = useState('douban'),
    [category, setCategory] = useState(''),
    [categories, setCategories] = useState<Category[]>([]),
    [movies, setMovies] = useState<Movie[]>([]),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(1),
    [loading, setLoading] = useState(false),
    [loadError, setLoadError] = useState(''),
    [browseRun, setBrowseRun] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null),
    [detailLoading, setDetailLoading] = useState(false),
    [detailError, setDetailError] = useState(''),
    [line, setLine] = useState('');
  const detailController = useRef<AbortController | null>(null),
    searchController = useRef<AbortController | null>(null),
    stateRef = useRef(library);
  stateRef.current = library;
  const [editor, setEditor] = useState<Source | null | undefined>(undefined),
    [toast, setToast] = useState(''),
    [sourceKind, setSourceKind] = useState<'cms' | 'live'>('cms'),
    [dragged, setDragged] = useState<string | null>(null),
    [mobileNav, setMobileNav] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const advancedRef = useRef<HTMLElement>(null);
  const [browseLive, setBrowseLive] = useState(false);
  const [liveSource, setLiveSource] = useState('live-0');
  const directory = useDirectory(hydrated, library.settings.publicDirectory !== false);
  const combined = useMemo(
    () =>
      mergeSources(
        library.sources,
        library.settings.publicDirectory === false ? [] : directory.data?.sources ?? [],
        library.settings.excludedPublic ?? []
      ),
    [
      library.sources,
      library.settings.publicDirectory,
      library.settings.excludedPublic,
      directory.data,
    ]
  );
  const [scope, setScope] = useState<'auto' | 'all' | 'refresh'>('auto');
  const [more, setMore] = useState(false);
  const failedDetails = useRef(new Set<string>());
  // A session override is independent of the saved default and the number of routes.
  const [manualOverride, setManual] = useState<boolean | null>(null);
  const manual = manualOverride ?? library.settings.failover === false;
  const [matching, setMatching] = useState(false);
  const [waitingStream, setWaitingStream] = useState<{
    detail: Detail;
    position: number;
    seen: Set<string>;
  } | null>(null);
  const tried = useRef(new Set<string>());
  const [showRecent, setShowRecent] = useState(false);
  const source = combined.find((s) => s.id === selectedSource);
  const enabledCMS = useMemo(
    () => combined.filter((s) => s.enabled && s.kind === 'cms'),
    [combined]
  );
  const enabledLive = useMemo(
    () => combined.filter((s) => s.enabled && s.kind === 'live'),
    [combined]
  );
  const smart = library.settings.smartSources !== false;
  useEffect(() => {
    let alive = true;
    loadLibrary()
      .then((data) => {
        if (alive) {
          setLibrary(data);
          setCanPersist(true);
        }
      })
      .catch(() => {
        if (alive) setStorageError('浏览器无法读取本地数据。当前仍可使用，记录可能无法保留。');
      })
      .finally(() => {
        if (alive) setHydrated(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (hydrated && canPersist)
      saveLibrary(library).catch(() =>
        setStorageError('本地存储写入失败，请导出数据备份并检查浏览器可用空间。')
      );
  }, [library, hydrated, canPersist]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (selectedSource !== 'douban' && !enabledCMS.some((s) => s.id === selectedSource)) {
      setSelectedSource('douban');
      setCategory('');
      setPage(1);
    }
  }, [combined]);
  useEffect(() => {
    if (enabledLive.length && !enabledLive.some((s) => s.id === liveSource))
      setLiveSource(enabledLive[0].id);
  }, [combined]);
  const lookup = useRef<AbortController | null>(null);
  const scroll = useRef(0);
  const checkedSources = useRef(new Set<string>());
  const expansion = useRef<AbortController | null>(null);
  const optionsPanel = useRef<HTMLDetailsElement>(null);
  const [refreshed, setRefreshed] = useState<Edition[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [extraVersions, setExtraVersions] = useState<Edition[]>([]);
  const [expanding, setExpanding] = useState(false);
  const closeDetail = () => {
    lookup.current?.abort();
    expansion.current?.abort();
    expansion.current = null;
    checkedSources.current = new Set();
    setExpanded(false);
    setExpanding(false);
    setExtraVersions([]);
    setRefreshed(null);
    setRefreshing(false);
    detailController.current?.abort();
    setPending(null);
    setEditions([]);
    failedDetails.current.clear();
    setManual(null);
    setMatching(false);
    setWaitingStream(null);
    tried.current = new Set();
    setDetail(null);
    setDetailError('');
    setDetailLoading(false);
  };
  const back = () => {
    closeDetail();
    requestAnimationFrame(() => window.scrollTo(0, scroll.current));
  };
  useEffect(() => {
    if (detail?.live || (!detail && !pending)) return;
    const exit = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !document.fullscreenElement &&
        !document.querySelector('.player.fullscreen')
      )
        back();
    };
    window.addEventListener('keydown', exit);
    return () => window.removeEventListener('keydown', exit);
  }, [!!detail, !!pending]);
  const navigate = (v: View) => {
    setAdvanced(false);
    setBrowseLive(false);
    closeDetail();
    if (v === 'library') {
      setSelectedSource('douban');
      setSection('home');
    }
    setView(v);
    setMobileNav(false);
    if (v !== 'search') {
      searchController.current?.abort();
      setSearching(false);
    }
    window.scrollTo({ top: 0 });
  };
  const openAdvanced = (kind: 'cms' | 'live') => {
    navigate('settings');
    setSourceKind(kind);
    setAdvanced(true);
    requestAnimationFrame(() => advancedRef.current?.scrollIntoView({ block: 'start' }));
  };
  const notify = (s: string) => setToast(s);
  useEffect(() => {
    if (!hydrated || view !== 'library' || !source?.enabled) return;
    const c = new AbortController();
    setLoading(true);
    setLoadError('');
    setMovies([]);
    setCategories([]);
    Promise.all([
      cms(source, 'browse', { pg: String(page), ...(category ? { t: category } : {}) }, c.signal),
      cms(source, 'categories', {}, c.signal).catch(() => ({ categories: [] })),
    ])
      .then(([data, cat]) => {
        if (c.signal.aborted) return;
        setMovies(data.items);
        setPages(data.pages);
        setCategories(cat.categories);
      })
      .catch((e) => {
        if (!c.signal.aborted) setLoadError(message(e));
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [view, selectedSource, page, category, browseRun, hydrated, source?.url, source?.enabled]);
  useEffect(() => {
    if (!keyword || view !== 'search' || !hydrated) return;
    const c = new AbortController();
    searchController.current?.abort();
    searchController.current = c;
    setSearching(true);

    const all = scope !== 'auto' || !smart;
    const sources = all ? enabledCMS : searchOrder(enabledCMS);
    setMore(false);
    setResults(sources.map((source) => ({ source, items: [], status: 'loading' })));
    searchSources(
      sources,
      library.settings.concurrency,
      c.signal,
      async (source) => {
        try {
          const items = await searchItems(
            source,
            keyword,
            c.signal,
            scope === 'refresh' ? 'refresh' : 'search'
          );
          if (!c.signal.aborted)
            setResults((old) =>
              old.map((r) => (r.source.id === source.id ? { source, items, status: 'done' } : r))
            );
          return items.length > 0;
        } catch (e) {
          if (!c.signal.aborted)
            setResults((old) =>
              old.map((r) =>
                r.source.id === source.id
                  ? { source, items: [], status: 'error', error: message(e) }
                  : r
              )
            );
          return false;
        }
      },
      all
    ).then((used) => {
      if (c.signal.aborted) return;
      setResults((old) => old.filter((r) => r.status !== 'loading'));
      setMore(used < enabledCMS.length);
      setSearching(false);
    });
    return () => c.abort();
  }, [keyword, searchRun, view, hydrated]);
  const search = (text: string, all = false) => {
    const k = text.trim().slice(0, 100);
    if (!k) return;
    setShowRecent(false);
    navigate('search');
    setQuery(k);
    setKeyword(k);
    setScope(all ? 'all' : 'auto');
    setSearchRun((n) => n + 1);
    setLibrary((old) => ({
      ...old,
      searches: [k, ...old.searches.filter((s) => s !== k)].slice(0, 30),
    }));
  };
  const videoTime = () => document.querySelector('video')?.currentTime ?? detail?.start ?? 0;
  const openMovie = async (
    movie: Movie,
    s: Source,
    entry?: HistoryEntry,
    switching = false,
    fromShelf = false,
    retrying = false
  ) => {
    if (!retrying) failedDetails.current.clear();
    if (switching) setManual(true);
    setWaitingStream(null);
    tried.current = new Set();
    const previous =
      switching && (!detail?.movie.year || !movie.year || detail.movie.year === movie.year)
        ? detail?.episode
        : undefined;
    const position = switching ? videoTime() : 0;
    const wasManual = manualOverride;
    if (!fromShelf && !detail && !pending) scroll.current = window.scrollY;

    setPending(null);
    s = stateRef.current.sources.find((source) => source.id === s.id) ?? s;
    detailController.current?.abort();
    const c = new AbortController();
    detailController.current = c;
    setDetail({ movie, source: s, start: entry?.position ?? 0 });
    setLine('');
    setDetailError('');
    setDetailLoading(true);
    window.scrollTo({ top: 0 });
    try {
      const response = await cms(s, 'detail', { ids: movie.id }, c.signal);
      if (c.signal.aborted) return;
      const fresh = response.items[0];
      if (!fresh || (switching && !fresh.episodes.length)) throw Error('暂时无法获取影片详情');
      const ep = previous
        ? matchEpisode(fresh.episodes, previous, detail?.movie.episodes.length === 1)
        : entry
        ? fresh.episodes.find((e) => e.id === entry.episodeId) ||
          fresh.episodes.find(
            (e) => e.name === movie.episodes.find((e) => e.id === entry.episodeId)?.name
          )
        : undefined;
      if (previous && !ep) notify('这个版本缺少对应集数，请重新选集');
      setDetail({
        movie: fresh,
        source: s,
        start: ep ? position || entry?.position || 0 : 0,
        episode: ep,
      });
      const savedId = stateRef.current.history.find((h) => h.id === recordKey(s, fresh))?.episodeId;
      setLine(
        ep?.line ??
          fresh.episodes.find((e) => e.id === savedId)?.line ??
          fresh.episodes[0]?.line ??
          ''
      );
    } catch (e) {
      if (!c.signal.aborted) {
        if (switching && detail) {
          setManual(wasManual);
          setDetail({ ...detail, start: position });
          setLine(line);
          notify('切换失败，已恢复原线路');
        } else setDetailError(message(e));
      }
    } finally {
      if (!c.signal.aborted) setDetailLoading(false);
    }
  };
  const discover = async (pick: Movie) => {
    closeDetail();
    if (!pending) scroll.current = window.scrollY;
    setPending(pick);
    window.scrollTo(0, 0);
    const c = new AbortController();
    lookup.current = c;
    setMatching(true);
    const recent = library.history.find(
      (h) =>
        !h.live &&
        enabledCMS.some((s) => s.id === h.source.id) &&
        titleKey(h.movie.title) === titleKey(pick.title) &&
        (!mediaKind(h.movie) || mediaKind(h.movie) === mediaKind(pick))
    );
    const matches: Edition[] = recent ? [{ movie: recent.movie, source: recent.source }] : [];
    if (recent) {
      setEditions([...matches]);
      void openMovie(recent.movie, recent.source, undefined, false, true);
    }
    let failed = 0;
    const used = await batches(
      ranked(enabledCMS, smart),
      library.settings.concurrency,
      c.signal,
      async (source) => {
        try {
          checkedSources.current.add(source.id);
          const items = await searchItems(source, pick.title, c.signal);
          if (c.signal.aborted) return;
          const first = !matches.length;
          for (const movie of items) {
            if (matches.some((m) => m.source.id === source.id && m.movie.id === movie.id)) continue;
            if (titleKey(movie.title) !== titleKey(pick.title)) continue;
            if (mediaKind(movie) && mediaKind(movie) !== mediaKind(pick)) continue;
            matches.push({ movie, source });
          }
          setEditions([...matches]);
          if (first && matches.length)
            void openMovie(matches[0].movie, source, undefined, false, true);
        } catch {
          failed++;
        }
      },
      () => matches.length >= 2,
      !smart
    );
    if (!c.signal.aborted) setMatching(false);
    if (!c.signal.aborted && !matches.length)
      setDetailError(
        !enabledCMS.length
          ? '点播已关闭，可在偏好设置中启用'
          : failed === used
          ? '暂时无法获取影片'
          : '没有找到同名影片，可搜索其他译名或版本'
      );
  };
  // History and direct CMS links also need alternatives, even without a search page.
  const anchor = detail?.movie;
  useEffect(() => {
    if (
      !anchor ||
      detail?.live ||
      (lookup.current && !lookup.current.signal.aborted) ||
      view === 'search'
    )
      return;
    const c = new AbortController();
    const matches: Edition[] = [{ movie: anchor, source: detail!.source }];
    setEditions([...matches]);
    setMatching(true);
    void batches(
      ranked(
        enabledCMS.filter((s) => s.id !== detail!.source.id),
        smart
      ),
      library.settings.concurrency,
      c.signal,
      async (source) => {
        try {
          checkedSources.current.add(source.id);
          const items = await searchItems(source, anchor.title, c.signal);
          if (c.signal.aborted) return;
          for (const movie of items) {
            if (
              titleKey(movie.title) === titleKey(anchor.title) &&
              (!anchor.year || !movie.year || anchor.year === movie.year) &&
              (!mediaKind(anchor) || !mediaKind(movie) || mediaKind(anchor) === mediaKind(movie))
            )
              matches.push({ movie, source });
          }
          setEditions([...matches]);
        } catch {
          /* A failed alternate must not interrupt the current stream. */
        }
      },
      () => matches.length >= 3,
      !smart
    ).finally(() => {
      if (!c.signal.aborted) setMatching(false);
    });
    return () => c.abort();
  }, [!!anchor, view]);
  const openingKey = detail ? recordKey(detail.source, detail.movie) : '';
  const chooseEpisode = (episode: Episode, start = 0) => {
    tried.current = new Set();
    if (!detail?.episode) window.scrollTo(0, 0);
    setDetail((old) =>
      old
        ? {
            ...old,
            episode,
            start: Math.max(
              start,
              stateRef.current.openings[recordKey(old.source, old.movie)] || 0
            ),
          }
        : old
    );
    setLine(episode.line);
  };
  const recordProgress = (active: Detail, position: number, duration: number) => {
    if (!active.episode) return;
    const id = recordKey(active.source, active.movie);
    const entry: HistoryEntry = {
      id,
      movie: active.movie,
      source: active.source,
      episodeId: active.episode.id,
      position,
      duration,
      updatedAt: Date.now(),
      live: active.live,
    };
    setLibrary((old) => ({
      ...old,
      history: [entry, ...old.history.filter((h) => h.id !== id)].slice(0, 200),
    }));
  };
  const playChannel = (channel: Channel, s: Source) => {
    const movie: Movie = {
      id: channel.url,
      sourceId: s.id,
      title: channel.name,
      poster: channel.logo,
      remarks: '直播',
      year: '',
      area: '',
      category: channel.group,
      summary: '此频道由你的直播订阅提供。直播内容与可用性取决于源服务器。',
      actors: '',
      director: '',
      language: '',
      episodes: [{ id: channel.id, name: channel.name, url: channel.url, line: channel.group }],
    };
    if (view !== 'live') navigate('live');
    if (view !== 'live' && enabledLive.some((item) => item.id === s.id)) setLiveSource(s.id);
    setDetail({ movie, source: s, episode: movie.episodes[0], start: 0, live: true });
    setDetailError('');
    setDetailLoading(false);
  };
  const exportData = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(stateRef.current, null, 2)], { type: 'application/json' })
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'HuTV-Web-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const reorder = (from: string, to: string) => {
    setLibrary((old) => {
      const list = [...old.sources];
      const a = list.findIndex((s) => s.id === from),
        b = list.findIndex((s) => s.id === to);
      if (a < 0 || b < 0) return old;
      const [item] = list.splice(a, 1);
      list.splice(b, 0, item);
      return { ...old, sources: list };
    });
  };
  const lineEpisodes = useMemo(
    () => detail?.movie.episodes.filter((e) => e.line === line) ?? [],
    [detail?.movie, line]
  );
  const lines = useMemo(
    () => [...new Set(detail?.movie.episodes.map((e) => e.line))],
    [detail?.movie]
  );
  const titles = useMemo(() => groupTitles(results), [results]);
  // Keep the clicked result as the anchor even when a late response changes
  // the first card in its group or a manual switch selects a supplemental source.
  const selectedResult = view === 'search' ? editions[0] : undefined;
  const resultEditions = useMemo(() => {
    if (!selectedResult) return [];
    return results.flatMap(({ source, items }) =>
      items
        .filter((movie) => sameEdition(movie, selectedResult.movie))
        .map((movie) => ({ movie, source }))
    );
  }, [selectedResult, results]);
  const versions = useMemo(() => {
    if (!detail || detail.live) return [];
    const matches = refreshed ?? mergeEditions(editions, resultEditions, extraVersions);
    return mergeEditions(matches, [{ movie: detail.movie, source: detail.source }]);
  }, [refreshed, editions, resultEditions, extraVersions, detail?.source, detail?.movie]);

  // A keyword search can stop on two unrelated hits. Only supplement a lone
  // result, after the original batch settles. Never fan out to every provider.
  useEffect(() => {
    if (!selectedResult || searching || resultEditions.length > 1 || !smart) return;
    const { movie: anchor, source: primary } = selectedResult;
    const checked = new Set([primary.id]);
    if (keyword === anchor.title) {
      for (const result of results) if (result.status === 'done') checked.add(result.source.id);
    }
    const candidates = ranked(enabledCMS.filter((s) => !checked.has(s.id))).slice(0, 3);
    if (!candidates.length) return;
    const c = new AbortController();
    setMatching(true);
    void concurrent(candidates, library.settings.concurrency, c.signal, async (source) => {
      try {
        checkedSources.current.add(source.id);
        const items = await searchItems(source, anchor.title, c.signal);
        if (c.signal.aborted) return;
        const extra = items
          .filter((movie) => sameEdition(movie, anchor))
          .map((movie) => ({ movie, source }));
        if (extra.length) setEditions((old) => mergeEditions(old, extra));
      } catch {
        // Alternative providers are optional. Keep the current film mounted.
      }
    }).finally(() => {
      if (!c.signal.aborted) setMatching(false);
    });
    return () => {
      c.abort();
      setMatching(false);
    };
  }, [
    selectedResult,
    searching,
    resultEditions,
    keyword,
    results,
    smart,
    enabledCMS,
    library.settings.concurrency,
  ]);

  // An expanded picker is a request for more choices. Keep this work scoped
  // to the detail page, independent of playback and manual source switches.
  useEffect(() => {
    if (
      !expanded ||
      !detail ||
      detail.live ||
      detailLoading ||
      matching ||
      (view === 'search' && searching) ||
      expansion.current
    )
      return;
    const c = new AbortController();
    expansion.current = c;
    const anchor = detail.movie;
    const checked = new Set(checkedSources.current);
    for (const version of versions) checked.add(version.source.id);
    if (view === 'search' && keyword === anchor.title) {
      for (const r of results) if (r.status === 'done') checked.add(r.source.id);
    }
    // A previous keyword search can have found the same film under a shorter query.
    const known = results.flatMap((result) => {
      const source = enabledCMS.find(
        (s) => s.id === result.source.id && sourceKey(s) === sourceKey(result.source)
      );
      if (!source || checked.has(source.id)) return [];
      const items = result.items.filter((movie) => sameEdition(anchor, movie));
      if (items.length) checked.add(source.id);
      return items.map((movie) => ({ source, movie }));
    });
    const candidates = enabledCMS.filter((s) => !checked.has(s.id));
    setExpanding(true);
    void Promise.all(
      candidates.map(async (source) => ({
        source,
        items: await cachedTitle(source, anchor.title),
      }))
    )
      .then((rows) => {
        if (c.signal.aborted) return;
        const cached = rows.flatMap(({ source, items }) =>
          (items ?? [])
            .filter((movie) => sameEdition(anchor, movie))
            .map((movie) => ({ source, movie }))
        );
        setExtraVersions(mergeEditions(known, cached));
        // Cover every enabled provider, including low-ranked sources. Only the
        // concurrency limit applies here, not the discovery page's early exit.
        const untried = rows.filter((row) => !row.items).map((row) => row.source);
        return concurrent(untried, library.settings.concurrency, c.signal, async (source) => {
          try {
            const items = await searchItems(source, anchor.title, c.signal);
            if (c.signal.aborted) return;
            const found = items
              .filter((movie) => sameEdition(anchor, movie))
              .map((movie) => ({ source, movie }));
            if (found.length) setExtraVersions((old) => mergeEditions(old, found));
          } catch {
            // One unavailable provider must not interrupt playback.
          }
        });
      })
      .finally(() => {
        if (!c.signal.aborted) setExpanding(false);
      });
  }, [
    expanded,
    detail,
    detailLoading,
    matching,
    searching,
    view,
    versions,
    enabledCMS,
    keyword,
    results,
    library.settings.concurrency,
  ]);

  const refreshSources = async () => {
    if (!detail || detail.live || refreshing || !enabledCMS.length) return;
    const anchor = detail.movie;
    expansion.current?.abort();
    const c = new AbortController();
    expansion.current = c;
    setExpanding(false);
    setRefreshing(true);
    if (optionsPanel.current) optionsPanel.current.open = true;
    // Replace each successful provider's old results, even if now empty.
    // Preserve a failed provider's last known matches and the active player.
    const failed = new Set<string>();
    const found = new Map<string, Edition[]>();
    try {
      await concurrent(enabledCMS, library.settings.concurrency, c.signal, async (source) => {
        try {
          const items = await searchItems(source, anchor.title, c.signal, 'refresh');
          found.set(
            source.id,
            items.filter((movie) => sameEdition(anchor, movie)).map((movie) => ({ source, movie }))
          );
        } catch {
          failed.add(source.id);
        }
      });
      if (c.signal.aborted) return;
      const updated = enabledCMS.flatMap(
        (source) => found.get(source.id) ?? versions.filter((v) => v.source.id === source.id)
      );
      setRefreshed(mergeEditions(updated));
      notify(
        failed.size
          ? '已查询全部片源，' + failed.size + ' 个查询失败，保留上次结果'
          : '已刷新 ' + enabledCMS.length + ' 个片源'
      );
    } finally {
      if (!c.signal.aborted) setRefreshing(false);
    }
  };

  const selectMode = (isManual: boolean) => {
    setManual(isManual);
    tried.current = new Set();
    failedDetails.current.clear();
    setWaitingStream(null);
  };
  // Alternate results can arrive after the first provider has returned an empty detail.
  useEffect(() => {
    if (
      !detail ||
      detail.live ||
      manual ||
      detailLoading ||
      (!detailError && detail.movie.episodes.length)
    )
      return;
    const attempted = failedDetails.current;
    attempted.add(recordKey(detail.source, detail.movie));
    if (attempted.size >= 3) return;
    const alternative = versions.find(
      ({ movie, source }) =>
        !attempted.has(recordKey(source, movie)) && sameEdition(movie, detail.movie)
    );
    if (alternative)
      void openMovie(alternative.movie, alternative.source, undefined, false, false, true);
  }, [detail, manual, detailLoading, detailError, versions]);
  const fallback = async (position: number) => {
    if (!detail?.episode || manual) return;
    const seen = tried.current;
    const current = detail.episode;
    seen.add(current.url);
    if (seen.size >= 3) return;
    const controller = detailController.current;
    const signal = controller?.signal;
    const start = position || detail.start;
    function switchTo(movie: Movie, source: Source, episode: Episode) {
      if (signal?.aborted || tried.current !== seen || !seen.has(current.url)) return;
      setDetail((old) => (old === detail ? { movie, source, episode, start } : old));
      setLine(episode.line);
      notify('已自动切换播放线路');
    }
    const alt = matchEpisode(
      detail.movie.episodes.filter((e) => !seen.has(e.url)),
      current,
      false
    );
    if (alt) {
      switchTo(detail.movie, detail.source, alt);
      return;
    }
    const options = versions.filter(
      (x) => x.source.id !== detail.source.id && sameEdition(x.movie, detail.movie)
    );
    if (!options.length) {
      // Player emits failure only once. A slower provider can still arrive.
      setWaitingStream({ detail, position: start, seen });
      return;
    }
    for (const { source, movie } of options
      .sort((a, b) => score(b.source) - score(a.source))
      .slice(0, 3)) {
      if (signal?.aborted || tried.current !== seen || !seen.has(current.url)) return;
      const known = movie.episodes.filter((ep) => matchEpisode([ep], current, false));
      if (known.length && known.every((ep) => seen.has(ep.url))) continue;
      try {
        const fresh = (await cms(source, 'detail', { ids: movie.id }, signal)).items[0];
        if (!fresh || !sameEdition(fresh, detail.movie)) continue;
        const ep = matchEpisode(
          fresh.episodes.filter((e) => !seen.has(e.url)),
          current,
          detail.movie.episodes.length === 1
        );
        if (ep) {
          switchTo(fresh, source, ep);
          return;
        }
      } catch {
        /* Try the next matching edition. */
      }
    }
  };
  useEffect(() => {
    if (!waitingStream) return;
    if (manual || detail !== waitingStream.detail || tried.current !== waitingStream.seen) {
      setWaitingStream(null);
    } else if (
      versions.some(
        ({ source, movie }) => source.id !== detail.source.id && sameEdition(movie, detail.movie)
      )
    ) {
      setWaitingStream(null);
      void fallback(waitingStream.position);
    }
  }, [waitingStream, detail, manual, versions]);

  const resume = library.history.find(
    (h) => h.id === openingKey && h.position > 0 && (!h.duration || h.position < h.duration - 5)
  );
  const saved = detail?.movie.episodes.find((e) => e.id === resume?.episodeId && e.line === line);
  const sectionHeading = (
    eyebrow: string,
    title: string,
    description: string,
    action?: ReactNode
  ) => (
    <div className="page-heading">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
  return (
    <div className="app-shell">
      <aside className={'sidebar ' + (mobileNav ? 'open' : '')}>
        <a
          href="#"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            navigate('library');
          }}
        >
          <img src="/hutv.svg" alt="" />
          <span>
            HuTV<small>WEB PLAYER</small>
          </span>
        </a>
        <div className="sidebar-label">我的观影空间</div>
        <nav>
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={view === id || (view === 'search' && id === 'library') ? 'active' : ''}
              onClick={() => navigate(id)}
            >
              <Icon size={19} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-note">
            <span className="online-dot" />
            <div>
              只属于你的片库<small>数据保存在当前浏览器</small>
            </div>
          </div>
          <button
            className={view === 'settings' ? 'nav-settings active' : 'nav-settings'}
            onClick={() => navigate('settings')}
          >
            <SettingsIcon size={19} />
            偏好设置
          </button>
          <p>简单连接，自由观看。</p>
          <span className="version">HuTV Web · 0.1</span>
        </div>
      </aside>
      {mobileNav && <div className="nav-shade" onClick={() => setMobileNav(false)} />}
      <main className="main">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            aria-label="打开导航"
            onClick={() => setMobileNav(!mobileNav)}
          >
            <Menu size={22} />
          </button>
          <button className="wordmark" onClick={() => navigate('library')}>
            <img src="/hutv.svg" alt="" width="34" height="34" />
            HuTV
          </button>
          <nav className="cinema-nav">
            {nav.map(({ id, label }) => (
              <button key={id} className={view === id ? 'active' : ''} onClick={() => navigate(id)}>
                {label}
              </button>
            ))}
            <button
              className={view === 'settings' ? 'active' : ''}
              onClick={() => navigate('settings')}
            >
              偏好设置
            </button>
          </nav>
          <form
            className="global-search"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setShowRecent(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setShowRecent(false);
                e.currentTarget.querySelector('input')?.blur();
              }
            }}
            onSubmit={(e) => {
              e.preventDefault();
              search(query);
            }}
          >
            <Search size={18} />
            <input
              aria-label="搜索影片"
              autoComplete="off"
              onFocus={() => setShowRecent(true)}
              onClick={() => setShowRecent(true)}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShowRecent(!e.target.value);
              }}
              placeholder="搜索电影、剧集，发现下一部好片"
            />
            <kbd>↵</kbd>
            {showRecent && library.searches.length > 0 && (
              <section className="recent-searches" aria-label="最近搜索">
                <span>最近搜索</span>
                {library.searches.slice(0, 6).map((s) => (
                  <button
                    type="button"
                    key={s}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => search(s)}
                  >
                    <History size={15} />
                    <span>{s}</span>
                    <ArrowRight size={14} />
                  </button>
                ))}
              </section>
            )}
          </form>
        </header>
        {storageError && (
          <div className="storage-notice" role="alert">
            {storageError}
            <button onClick={exportData}>导出备份</button>
          </div>
        )}
        <div className="page-content">
          {hydrated && view === 'library' && selectedSource === 'douban' && (
            <div hidden={!!detail || !!pending}>
              <Discovery section={section} setSection={setSection} onOpen={discover} />
            </div>
          )}
          {!hydrated ? (
            <div className="loading-state">
              <LoaderCircle className="spinning" />
              正在打开你的片库…
            </div>
          ) : view === 'live' ? (
            <Live
              sources={enabledLive}
              sourceId={liveSource}
              changeSource={setLiveSource}
              active={detail?.live ? detail : null}
              onPlay={playChannel}
              history={library.history}
              settings={library.settings}
              onProgress={(position, duration) => {
                if (detail) recordProgress(detail, position, duration);
              }}
              browseSingle={browseLive}
              manage={() => openAdvanced('live')}
            />
          ) : pending ? (
            <section className="match-panel">
              <button className="back-button" onClick={back}>
                <ArrowLeft size={17} />
                返回片库
              </button>
              <h1>{pending.title}</h1>
              {detailError ? (
                <>
                  <StateError text={detailError} retry={() => discover(pending)} />
                  <button
                    className="button primary"
                    onClick={() =>
                      enabledCMS.length ? search(pending.title, true) : openAdvanced('cms')
                    }
                  >
                    {enabledCMS.length ? '搜索更多版本' : '打开偏好设置'}
                  </button>
                </>
              ) : (
                <p role="status">正在匹配播放版本…</p>
              )}
            </section>
          ) : detail ? (
            <>
              <button className="back-button" onClick={back}>
                <ArrowLeft size={17} />
                返回
                {view === 'history' ? '观看历史' : view === 'search' ? '搜索结果' : '片库'}
              </button>
              {detail.episode && (
                <Player
                  source={detail.source}
                  onFailure={fallback}
                  movie={detail.movie}
                  episode={detail.episode}
                  settings={{
                    ...library.settings,
                    autoNext: !detail.live && library.settings.autoNext,
                  }}
                  start={detail.start}
                  opening={library.openings[openingKey] || 0}
                  onProgress={(position, duration) => recordProgress(detail, position, duration)}
                  onEpisode={(e) => chooseEpisode(e)}
                  onOpening={(v) => {
                    if (detail.live) return;
                    setLibrary((old) => ({
                      ...old,
                      openings: { ...old.openings, [openingKey]: Math.floor(v) },
                    }));
                    notify(v ? '已记录起播位置 ' + time(v) : '已清除起播位置');
                  }}
                  onReload={async () => {
                    if (detail.live) return;
                    const fresh = (await cms(detail.source, 'detail', { ids: detail.movie.id }))
                      .items[0];
                    const episode = fresh?.episodes.find(
                      (e) => e.line === detail.episode!.line && e.name === detail.episode!.name
                    );
                    if (!episode) throw Error('未找到当前集数，请尝试其他线路');
                    setDetail((old) =>
                      old === detail
                        ? {
                            ...old,
                            movie: fresh,
                            episode,
                            start:
                              stateRef.current.history.find((h) => h.id === openingKey)?.position ??
                              0,
                          }
                        : old
                    );
                  }}
                />
              )}
              {!detail.live && (
                <div className="vod-options">
                  <button
                    type="button"
                    className="refresh-sources"
                    aria-label="刷新全部片源"
                    title="跳过缓存，重新匹配全部点播源"
                    aria-busy={refreshing}
                    disabled={
                      refreshing ||
                      detailLoading ||
                      matching ||
                      (view === 'search' && searching) ||
                      !enabledCMS.length
                    }
                    onClick={refreshSources}
                  >
                    <RefreshCw size={16} className={refreshing ? 'spinning' : ''} />
                    {refreshing ? '刷新中' : '刷新'}
                  </button>
                  <details
                    ref={optionsPanel}
                    className="playback-options"
                    onToggle={(e) => setExpanded(e.currentTarget.open)}
                  >
                    <summary>
                      播放选项 <small>{manual ? '手动选线' : '自动换线'}</small>
                      <ChevronDown size={15} />
                    </summary>
                    <div className="tabs route-mode" role="group" aria-label="选线模式">
                      <button
                        className={manual ? '' : 'active'}
                        aria-pressed={!manual}
                        onClick={() => selectMode(false)}
                      >
                        自动换线
                      </button>
                      <button
                        className={manual ? 'active' : ''}
                        aria-pressed={manual}
                        onClick={() => selectMode(true)}
                      >
                        手动选线
                      </button>
                      {versions.length === 1 && lines.length <= 1 && (
                        <small role="status">
                          {refreshing || matching || expanding || (view === 'search' && searching)
                            ? '正在查找备用片源…'
                            : detailLoading
                            ? '正在加载线路…'
                            : '暂无备用线路'}
                        </small>
                      )}
                    </div>
                    <div className="source-summary">
                      <span>
                        {versions.length} 个版本 · 当前源 {lines.length} 条线路
                      </span>
                      {(refreshing ||
                        expanding ||
                        matching ||
                        (view === 'search' && searching)) && (
                        <span role="status">正在匹配片源…</span>
                      )}
                    </div>
                    <div className="tabs editions" aria-label="播放版本">
                      <span>播放源</span>
                      {versions.map(({ source, movie }) => (
                        <button
                          key={source.id + '|' + movie.id}
                          aria-pressed={
                            detail.source.id === source.id && detail.movie.id === movie.id
                          }
                          className={
                            detail.source.id === source.id && detail.movie.id === movie.id
                              ? 'active'
                              : ''
                          }
                          onClick={() => {
                            if (detail.source.id !== source.id || detail.movie.id !== movie.id)
                              void openMovie(movie, source, undefined, true);
                            else selectMode(true);
                          }}
                        >
                          {[movie.year, movie.category, source.name].filter(Boolean).join(' · ')}
                        </button>
                      ))}
                    </div>

                    {lines.length > 1 && (
                      <div className="tabs editions stream-lines" aria-label="播放线路">
                        <span>线路</span>
                        {lines.map((l) => (
                          <button
                            key={l}
                            className={line === l ? 'active' : ''}
                            onClick={() => {
                              selectMode(true);
                              if (!detail.episode) {
                                setLine(l);
                                return;
                              }
                              const next = matchEpisode(
                                detail.movie.episodes.filter((e) => e.line === l),
                                detail.episode,
                                false
                              );
                              if (next) chooseEpisode(next, videoTime());
                              else {
                                setLine(l);
                                notify('这条线路没有当前集，请重新选集');
                              }
                            }}
                          >
                            {l}
                          </button>
                        ))}
                      </div>
                    )}
                  </details>
                </div>
              )}
              {detailLoading ? (
                <div className="loading-state">
                  <LoaderCircle className="spinning" />
                  正在读取影片详情…
                </div>
              ) : detailError ? (
                <StateError
                  text={detailError}
                  retry={() => openMovie(detail.movie, detail.source)}
                />
              ) : (
                <>
                  <div className={detail.episode ? 'watching' : 'preview'}>
                    <section className="detail-card">
                      <img
                        className="detail-poster"
                        src={detail.movie.poster || '/hutv.svg'}
                        alt={detail.movie.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = '/hutv.svg';
                        }}
                      />
                      <div className="detail-copy">
                        <h1>{detail.movie.title}</h1>
                        <div className="detail-meta">
                          {[
                            detail.movie.year,
                            detail.movie.area,
                            detail.movie.category,
                            detail.movie.language,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          {detail.movie.rating && (
                            <span className="detail-rating">
                              {detail.movie.rating.kind === 'douban'
                                ? '豆瓣评分（源提供）'
                                : '源评分'}{' '}
                              {detail.movie.rating.value.toFixed(1)}
                            </span>
                          )}
                        </div>
                        {detail.movie.director && (
                          <p className="credits">
                            <span>导演</span>
                            {detail.movie.director}
                          </p>
                        )}
                        {detail.movie.actors && (
                          <p className="credits actors">
                            <span>演员</span>
                            {detail.movie.actors}
                          </p>
                        )}
                        <p className="summary">{detail.movie.summary || '暂无剧情简介。'}</p>
                        {!detail.episode && detail.movie.episodes[0] && (
                          <button
                            className="button primary"
                            onClick={() =>
                              saved && resume
                                ? chooseEpisode(saved, resume.position)
                                : chooseEpisode(
                                    detail.movie.episodes.find(
                                      (episode) => episode.line === line
                                    ) ?? detail.movie.episodes[0]
                                  )
                            }
                          >
                            <Play size={17} fill="currentColor" />
                            {saved && resume
                              ? '继续观看 · ' + saved.name + ' ' + time(resume.position)
                              : '开始观看'}
                          </button>
                        )}
                      </div>
                    </section>
                    {!detail.live &&
                      (lineEpisodes.length !== 1 ||
                        new Set(detail.movie.episodes.map((e) => e.name)).size > 1) && (
                        <section className="episode-section">
                          <div className="section-title">
                            <h2>
                              选集播放 <small>{lineEpisodes.length} 集</small>
                            </h2>
                            <span className="muted">点击集数即可播放</span>
                          </div>
                          {!detail.movie.episodes.length ? (
                            <Empty
                              title="没有可直接播放的地址"
                              description="请尝试其他播放版本。"
                            />
                          ) : (
                            <Episodes
                              key={line}
                              episodes={lineEpisodes}
                              active={detail.episode}
                              choose={chooseEpisode}
                            />
                          )}
                        </section>
                      )}
                  </div>
                </>
              )}
            </>
          ) : view === 'library' ? (
            <>
              {section === 'home' && !!library.history.length && (
                <section className="continue-section">
                  <div className="section-title">
                    <h2>继续观看</h2>
                    <button className="text-button" onClick={() => navigate('history')}>
                      全部历史
                      <ArrowRight size={15} />
                    </button>
                  </div>
                  <div className="continue-list">
                    {library.history.slice(0, 3).map((h) => (
                      <button
                        key={h.id}
                        className="continue-card"
                        onClick={() =>
                          h.live
                            ? playChannel(
                                {
                                  id: h.episodeId,
                                  name: h.movie.title,
                                  url: h.movie.episodes[0].url,
                                  logo: h.movie.poster,
                                  group: h.movie.category || '直播',
                                },
                                h.source
                              )
                            : openMovie(h.movie, h.source, h)
                        }
                      >
                        <img
                          src={h.movie.poster || '/hutv.svg'}
                          alt=""
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src = '/hutv.svg';
                          }}
                        />
                        <div>
                          <strong>{h.movie.title}</strong>
                          <small>
                            {h.live ? '重新连接直播' : `继续观看 · ${time(h.position)}`}
                          </small>
                          <span className="mini-progress">
                            <i
                              style={{
                                width: `${Math.min(100, (h.position / (h.duration || 1)) * 100)}%`,
                              }}
                            />
                          </span>
                        </div>
                        <Play size={18} />
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {selectedSource !== 'douban' && (
                <section className="library-section">
                  <div className="section-title">
                    <button className="back-button" onClick={() => navigate('library')}>
                      返回片库
                    </button>
                    <button
                      className="icon-button"
                      aria-label="刷新片库"
                      onClick={() => setBrowseRun((x) => x + 1)}
                      disabled={loading}
                    >
                      <RefreshCw size={17} />
                    </button>
                  </div>
                  <div className="library-toolbar">
                    <div className="source-select">
                      <Layers size={16} />
                      <select
                        aria-label="选择点播源"
                        value={selectedSource}
                        onChange={(e) => {
                          setSelectedSource(e.target.value);
                          setPage(1);
                          setCategory('');
                        }}
                      >
                        <option value="douban">豆瓣推荐</option>
                        {enabledCMS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown size={14} />
                    </div>
                    {selectedSource !== 'douban' && (
                      <div className="tabs category-tabs">
                        <button
                          className={!category ? 'active' : ''}
                          onClick={() => {
                            setCategory('');
                            setPage(1);
                          }}
                        >
                          全部
                        </button>
                        {categories
                          .filter((c) => c.id !== 'all')
                          .map((c) => (
                            <button
                              key={c.id}
                              className={category === c.id ? 'active' : ''}
                              onClick={() => {
                                setCategory(c.id);
                                setPage(1);
                              }}
                            >
                              {c.name}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                  {loading ? (
                    <div className="skeleton-grid">
                      {Array.from({ length: 6 }, (_, i) => (
                        <div key={i} className="skeleton-card" />
                      ))}
                    </div>
                  ) : loadError ? (
                    <StateError text={loadError} retry={() => setBrowseRun((n) => n + 1)} />
                  ) : !enabledCMS.length ? (
                    <Empty
                      title="先添加一个点播订阅"
                      description="连接 CMS JSON 接口，即可浏览和搜索影片。"
                    >
                      <button className="button primary" onClick={() => setEditor(null)}>
                        <Plus size={16} />
                        添加订阅
                      </button>
                    </Empty>
                  ) : !movies.length ? (
                    <Empty title="这个分类还没有影片" description="试试其他分类或切换订阅源。" />
                  ) : (
                    <div className="movie-grid">
                      {movies.map((m) => (
                        <Card key={m.id} movie={m} onClick={() => source && openMovie(m, source)} />
                      ))}
                    </div>
                  )}
                  {selectedSource !== 'douban' && pages > 1 && (
                    <div className="pagination">
                      <button
                        className="button ghost"
                        disabled={page <= 1 || loading}
                        onClick={() => setPage((p) => p - 1)}
                      >
                        上一页
                      </button>
                      <span>
                        {page} / {pages}
                      </span>
                      <button
                        className="button ghost"
                        disabled={page >= pages || loading}
                        onClick={() => setPage((p) => p + 1)}
                      >
                        下一页
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          ) : view === 'search' ? (
            <>
              {sectionHeading(
                'FIND YOUR NEXT FAVORITE',
                `“${keyword}” 的搜索结果`,
                searching ? '正在查找影片…' : `${titles.length} 部影片`,
                searching ? (
                  <button
                    className="button ghost"
                    onClick={() => {
                      searchController.current?.abort();
                      setSearching(false);
                      setResults((old) =>
                        old.map((r) =>
                          r.status === 'loading'
                            ? { ...r, status: 'error', error: '已取消搜索' }
                            : r
                        )
                      );
                    }}
                  >
                    停止搜索
                  </button>
                ) : (
                  <button
                    className="button ghost"
                    onClick={() => {
                      setScope(more ? 'all' : 'refresh');
                      setSearchRun((n) => n + 1);
                    }}
                  >
                    <RefreshCw size={15} />
                    {more ? '查看更多结果' : '重新搜索'}
                  </button>
                )
              )}
              <div className="movie-grid">
                {titles.map((group) => {
                  const { movie, source } = group[0];
                  return (
                    <Card
                      key={source.id + '|' + movie.id}
                      movie={movie}
                      onClick={() => {
                        setEditions(group);
                        void openMovie(movie, source);
                      }}
                    />
                  );
                })}
              </div>
              {!searching && !titles.length && (
                <Empty
                  title={
                    results.length && results.every((r) => r.status === 'error')
                      ? '暂时无法获取影片'
                      : '没有找到匹配影片'
                  }
                  description={
                    results.length ? '试试其他片名或稍后重试。' : '点播已关闭，可在偏好设置中启用。'
                  }
                >
                  {!results.length && (
                    <button className="button" onClick={() => openAdvanced('cms')}>
                      打开偏好设置
                    </button>
                  )}
                </Empty>
              )}
            </>
          ) : view === 'history' ? (
            <>
              {sectionHeading(
                'PICK UP WHERE YOU LEFT OFF',
                '故事，还没看完',
                '每一次暂停，都为下一次相遇留个位置。',
                library.history.length ? (
                  <button
                    className="button ghost"
                    onClick={() => {
                      if (confirm('清空所有观看记录？'))
                        setLibrary((old) => ({ ...old, history: [] }));
                    }}
                  >
                    <Trash2 size={15} />
                    清空历史
                  </button>
                ) : undefined
              )}
              {!library.history.length ? (
                <Empty
                  icon={<History />}
                  title="你的故事，从第一部开始"
                  description="播放影片后，观看进度会自动保存在这里。"
                >
                  <button className="button primary" onClick={() => navigate('library')}>
                    去发现片库
                    <ArrowRight size={16} />
                  </button>
                </Empty>
              ) : (
                <div className="movie-grid history-grid">
                  {library.history.map((h) => (
                    <Card
                      key={h.id}
                      movie={h.movie}
                      foot={
                        h.live
                          ? '直播 · ' + (h.movie.category || '频道')
                          : [
                              h.movie.episodes.length > 1
                                ? h.movie.episodes.find((e) => e.id === h.episodeId)?.name
                                : '',
                              time(h.position) + ' / ' + time(h.duration),
                            ]
                              .filter(Boolean)
                              .join(' · ')
                      }
                      onClick={() =>
                        h.live
                          ? playChannel(
                              {
                                id: h.episodeId,
                                name: h.movie.title,
                                url: h.movie.episodes[0].url,
                                logo: h.movie.poster,
                                group: h.movie.category || '直播',
                              },
                              h.source
                            )
                          : openMovie(h.movie, h.source, h)
                      }
                      onRemove={() =>
                        setLibrary((old) => ({
                          ...old,
                          history: old.history.filter((x) => x.id !== h.id),
                        }))
                      }
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {sectionHeading('MAKE IT YOURS', '偏好设置', '调整播放体验，管理本地数据。')}
              <div className="settings-grid">
                <section className="settings-card">
                  <h2>
                    <Play size={18} />
                    播放偏好
                  </h2>
                  <label className="setting-row">
                    <span>
                      默认播放速度<small>播放页中也可以随时调整</small>
                    </span>
                    <select
                      value={library.settings.rate}
                      onChange={(e) =>
                        setLibrary((old) => ({
                          ...old,
                          settings: { ...old.settings, rate: Number(e.target.value) },
                        }))
                      }
                    >
                      {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((r) => (
                        <option key={r} value={r}>
                          {r}×
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="setting-row">
                    <span>
                      自动播放下一集<small>在当前线路中顺序播放</small>
                    </span>
                    <span className="switch">
                      <input
                        type="checkbox"
                        aria-label="自动播放下一集"
                        checked={library.settings.autoNext}
                        onChange={(e) =>
                          setLibrary((old) => ({
                            ...old,
                            settings: { ...old.settings, autoNext: e.target.checked },
                          }))
                        }
                      />
                      <i />
                    </span>
                  </label>
                  <label className="setting-row">
                    <span>
                      自动换线<small>播放失败时尝试其他线路，手动选线优先</small>
                    </span>
                    <span className="switch">
                      <input
                        type="checkbox"
                        aria-label="自动换线"
                        checked={library.settings.failover !== false}
                        onChange={(e) =>
                          setLibrary((old) => ({
                            ...old,
                            settings: { ...old.settings, failover: e.target.checked },
                          }))
                        }
                      />
                      <i />
                    </span>
                  </label>
                </section>
                <section className="settings-card">
                  <h2>
                    <Layers size={18} />
                    本地数据
                  </h2>
                  <div className="setting-row">
                    <span>
                      备份与迁移<small>导出个人配置和观看记录</small>
                    </span>
                    <button className="button ghost" onClick={exportData}>
                      <Download size={15} />
                      导出
                    </button>
                  </div>
                  <div className="setting-row">
                    <span>
                      恢复备份<small>导入后将替换此浏览器中的现有数据</small>
                    </span>
                    <label className="button ghost file-input">
                      <Upload size={15} />
                      导入
                      <input
                        type="file"
                        aria-label="导入备份"
                        accept=".json,application/json"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            if (f.size > 5 * 1024 * 1024) throw Error('文件不能超过 5 MB');
                            const data = validateLibrary(JSON.parse(await f.text()));
                            if (confirm('用此备份替换现有本地数据？')) {
                              void resetSourceData().catch(() => {});
                              setLibrary(data);
                              setCanPersist(true);
                              setStorageError('');
                              notify('备份已恢复');
                            }
                          } catch (e) {
                            notify(message(e));
                          }
                        }}
                      />
                    </label>
                  </div>
                  <div className="setting-row">
                    <span>
                      搜索历史<small>{library.searches.length} 条记录</small>
                    </span>
                    <button
                      className="text-button"
                      onClick={() => {
                        void clearSourceCache().catch(() => {});
                        setLibrary((old) => ({ ...old, searches: [] }));
                        notify('搜索历史已清空');
                      }}
                    >
                      清空
                    </button>
                  </div>
                  <div className="setting-row">
                    <span>
                      重置此浏览器的数据<small>删除所有订阅、历史与个性化设置</small>
                    </span>
                    <button
                      className="text-button danger"
                      onClick={() => {
                        if (confirm('确定删除全部本地数据并恢复初始设置？此操作不可撤销。')) {
                          void resetSourceData().catch(() => {});
                          void clearDiscoveryCache().catch(() => {});
                          setLibrary(initialLibrary());
                          setCanPersist(true);
                          setStorageError('');
                          notify('已恢复初始设置');
                        }
                      }}
                    >
                      重置
                    </button>
                  </div>
                </section>
                <section className="advanced-settings" ref={advancedRef}>
                  <button
                    className="advanced-toggle"
                    aria-expanded={advanced}
                    aria-controls="advanced-content"
                    onClick={() => setAdvanced((v) => !v)}
                  >
                    <Layers size={19} />
                    <span>
                      高级设置<small>管理订阅、搜索和缓冲</small>
                    </span>
                    <ChevronDown size={18} />
                  </button>
                  <div id="advanced-content" hidden={!advanced}>
                    {advanced && (
                      <>
                        <DirectoryPanel
                          directory={directory}
                          settings={library.settings}
                          sources={combined.slice(library.sources.length)}
                          update={(patch) =>
                            setLibrary((old) => ({
                              ...old,
                              settings: { ...old.settings, ...patch },
                            }))
                          }
                        />
                        <div className="advanced-tuning">
                          <label className="setting-row">
                            <span>
                              搜索并发数<small>同时请求的点播源数量</small>
                            </span>
                            <select
                              value={library.settings.concurrency}
                              onChange={(e) =>
                                setLibrary((old) => ({
                                  ...old,
                                  settings: {
                                    ...old.settings,
                                    concurrency: Number(e.target.value),
                                  },
                                }))
                              }
                            >
                              {[2, 4, 6, 8].map((n) => (
                                <option key={n}>{n}</option>
                              ))}
                            </select>
                          </label>
                          <label className="setting-row">
                            <span>
                              HLS 前向缓冲目标<small>仅用于 HLS.js，实际缓冲由浏览器决定</small>
                            </span>
                            <select
                              value={library.settings.buffer}
                              onChange={(e) =>
                                setLibrary((old) => ({
                                  ...old,
                                  settings: { ...old.settings, buffer: Number(e.target.value) },
                                }))
                              }
                            >
                              {[15, 30, 60].map((n) => (
                                <option key={n} value={n}>
                                  {n} 秒
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="setting-row">
                            <span>
                              恢复默认订阅<small>只添加缺少的源，保留你的现有订阅</small>
                            </span>
                            <button
                              className="text-button"
                              onClick={() => {
                                setLibrary((old) => {
                                  const keys = new Set(old.sources.map(sourceKey));
                                  return {
                                    ...old,
                                    sources: [
                                      ...old.sources,
                                      ...structuredClone(defaults)
                                        .filter((s) => !keys.has(sourceKey(s)))
                                        .map((s) => ({ ...s, id: crypto.randomUUID() })),
                                    ],
                                  };
                                });
                                notify('默认订阅已补齐');
                              }}
                            >
                              恢复
                            </button>
                          </div>
                        </div>
                        <div className="section-title management-title">
                          <h2>订阅管理</h2>
                          <button className="button primary" onClick={() => setEditor(null)}>
                            <Plus size={17} />
                            添加订阅
                          </button>
                        </div>
                        <div className="section-title">
                          <div className="segmented">
                            <button
                              className={sourceKind === 'cms' ? 'active' : ''}
                              onClick={() => setSourceKind('cms')}
                            >
                              点播订阅{' '}
                              <small>
                                {library.sources.filter((s) => s.kind !== 'live').length}
                              </small>
                            </button>
                            <button
                              className={sourceKind === 'live' ? 'active' : ''}
                              onClick={() => setSourceKind('live')}
                            >
                              直播订阅{' '}
                              <small>
                                {library.sources.filter((s) => s.kind === 'live').length}
                              </small>
                            </button>
                          </div>
                          <span className="muted desktop-only">拖动卡片调整顺序</span>
                        </div>
                        <div className="source-grid">
                          {library.sources
                            .filter((s) =>
                              sourceKind === 'live' ? s.kind === 'live' : s.kind !== 'live'
                            )
                            .map((s, i, group) => (
                              <article
                                key={s.id}
                                className={'source-card ' + (!s.enabled ? 'disabled' : '')}
                                draggable
                                onDragStart={() => setDragged(s.id)}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={() => {
                                  if (dragged) reorder(dragged, s.id);
                                  setDragged(null);
                                }}
                              >
                                <div className="source-card-heading">
                                  <span className="source-avatar">
                                    {s.kind === 'live' ? <Radio size={22} /> : <Layers size={22} />}
                                  </span>
                                  <div>
                                    <h3>{s.name}</h3>
                                    <span>
                                      {s.kind === 'cms' ? 'CMS JSON · 点播' : 'M3U / TXT · 直播'}
                                    </span>
                                  </div>
                                  <label className="switch">
                                    <input
                                      type="checkbox"
                                      aria-label={'启用 ' + s.name}
                                      checked={s.enabled}
                                      onChange={(e) =>
                                        setLibrary((old) => ({
                                          ...old,
                                          sources: old.sources.map((x) =>
                                            x.id === s.id ? { ...x, enabled: e.target.checked } : x
                                          ),
                                        }))
                                      }
                                    />
                                    <i />
                                  </label>
                                </div>
                                <p className="source-address" title={s.url}>
                                  {s.url}
                                </p>
                                <div className="source-card-actions">
                                  <button
                                    onClick={() => {
                                      if (s.kind === 'live') {
                                        setLiveSource(s.id);
                                        navigate('live');
                                        setBrowseLive(true);
                                      } else {
                                        setCategory('');
                                        setPage(1);
                                        navigate('library');
                                        setSelectedSource(s.id);
                                      }
                                    }}
                                    disabled={!s.enabled}
                                  >
                                    浏览内容
                                    <ArrowRight size={14} />
                                  </button>
                                  <span />
                                  <button
                                    className="icon-button"
                                    aria-label={'上移 ' + s.name}
                                    disabled={!i}
                                    onClick={() => reorder(s.id, group[i - 1].id)}
                                  >
                                    <ArrowUp size={15} />
                                  </button>
                                  <button
                                    className="icon-button"
                                    aria-label={'下移 ' + s.name}
                                    disabled={i === group.length - 1}
                                    onClick={() => reorder(s.id, group[i + 1].id)}
                                  >
                                    <ArrowDown size={15} />
                                  </button>
                                  {
                                    <button
                                      className="icon-button"
                                      aria-label={'编辑 ' + s.name}
                                      onClick={() => setEditor(s)}
                                    >
                                      <Pencil size={15} />
                                    </button>
                                  }
                                  <button
                                    className="icon-button"
                                    aria-label={'删除 ' + s.name}
                                    onClick={() => {
                                      if (confirm(`删除“${s.name}”订阅？`))
                                        setLibrary((old) => ({
                                          ...old,
                                          sources: old.sources.filter((x) => x.id !== s.id),
                                        }));
                                    }}
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              </article>
                            ))}
                        </div>
                        <div className="source-footnote">
                          <Globe size={16} />
                          <p>
                            源的内容与可用性由提供方决定。网页端兼容性取决于源的跨域策略和浏览器解码能力。订阅资源仅供学习研究用途。
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </section>
                <section className="settings-card about-card">
                  <img src="/hutv.svg" alt="" />
                  <h2>HuTV Web</h2>
                  <p>简单连接，自由观看。</p>
                  <span>独立网页版本 · 0.1.0</span>
                  <p className="help">
                    订阅、关键词和观看记录保存在当前浏览器，与 iOS App
                    不同步。读取源数据时可能经本站代理发送至对应服务器；媒体和封面直接连接提供方。清除浏览器数据会删除本地记录，建议定期导出备份。
                  </p>
                  <a
                    className="text-button"
                    href="https://github.com/xiahouzuoxin/HuTV"
                    target="_blank"
                    rel="noreferrer"
                  >
                    GitHub 开源项目
                    <ExternalLink size={14} />
                  </a>
                </section>
              </div>
            </>
          )}
          <footer className="page-footer">
            <span>
              HuTV <i>Web</i>
            </span>
            <p>内容由第三方提供 · 仅供学习研究使用</p>
            <span className="footer-dot" />
          </footer>
        </div>
      </main>
      {editor !== undefined && (
        <SourceEditor
          source={editor ?? undefined}
          defaultKind={sourceKind}
          sources={library.sources}
          onClose={() => setEditor(undefined)}
          onSave={async (sources) => {
            if (canPersist) await saveLibrary({ ...stateRef.current, sources });
            setLibrary((old) => ({ ...old, sources }));
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      )}
    </div>
  );
}
