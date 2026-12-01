import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {measure} from '../layout';
import type {LetterboxdData, LetterboxdFilm} from '../letterboxd';
import {normalize, type LogsByFilm} from '../logs';
import {useLetterboxdPages} from '../letterboxdPages';
import {knownFilm, lookUpFilms} from '../personal';
import {pickSeeds, rankFilms, spreadPicks, useRelated, type Recommendation} from '../picks';
import {scrollBehavior, useSideScroll} from '../sideScroll';
import {cssVars} from '../style';
import type {Film} from '../types';
import {FilmCard} from './FilmCard';
import {Stats} from './Stats';

interface ReelProps {
  /** Every film known: the timeline's and the visitor's other Letterboxd films. */
  films: Film[];
  logs: LogsByFilm | null;
  letterboxd: LetterboxdData | null;
  /** The visitor's Letterboxd films still being looked up on TMDB. */
  pending: number;
  /** The scene and country filters. */
  passes: (film: Film) => boolean;
  lit: ReadonlySet<string> | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** The reel's films in order, for the film panel's previous and next buttons. */
  onFilmsChange: (films: Film[]) => void;
  onConnect: () => void;
}

/** What "Up next" shows. */
type Next = 'all' | 'watchlist' | 'picks';
/**
 * How "Up next" is sorted: best match first, highest Letterboxd rating first, or by release date (decade by
 * decade), oldest or newest first.
 */
type Order = 'match' | 'both' | 'rating' | 'oldest' | 'newest';
/** The reel itself, or the stats about the visitor's films. */
type Mode = 'reel' | 'stats';

interface Item {
  key: string;
  film: Film;
  reason?: {text: string; detail: string};
  /** The day a diary card's film was logged. */
  day?: string;
}

interface Block {
  key: string;
  kind: 'before' | 'month' | 'gap' | 'today' | 'next';
  label: string;
  /** The full name, e.g. "October 2026". */
  title: string;
  year: number | null;
  items: Item[];
  /** Left edge in the scrolling track, in pixels. */
  x: number;
  width: number;
}

const PICK_COUNT = 40;
const BEFORE_COUNT = 30;
/** Months in a row without a film shrink to one narrow block from this many on. */
const GAP_MONTHS = 4;
const LEAD = 24;
const TODAY_WIDTH = 76;
const OUTRO_WIDTH = 400;
const NEXT_KEY = 'retroreel.next';
const ORDER_KEY = 'retroreel.next-order';
const MODE_KEY = 'retroreel.reel-mode';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CURRENT_YEAR = new Date().getFullYear();

const NEXT_LABELS: Record<Next, string> = {all: 'All', watchlist: 'Watchlist', picks: 'New picks'};
const ORDER_LABELS: Record<Order, string> = {
  match: 'Best match',
  both: 'Best of both',
  rating: 'Letterboxd rating',
  oldest: 'Oldest first',
  newest: 'Newest first',
};
const ORDER_TITLES: Partial<Record<Order, string>> = {
  both: 'Halfway between best match and Letterboxd rating',
  rating: 'Highest average rating on Letterboxd first',
};
const NEXT_BANDS: Record<Next, string> = {
  all: 'Up next: your watchlist and new picks',
  watchlist: 'Up next: your watchlist',
  picks: 'Up next: new picks for you',
};

function storedNext(): Next {
  try {
    const saved = localStorage.getItem(NEXT_KEY);
    return saved === 'watchlist' || saved === 'picks' ? saved : 'all';
  } catch {
    return 'all';
  }
}

/** "2026-10" is "October 2026". */
function monthTitle(month: string) {
  return new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
}

function nextMonth(month: string) {
  const [year, number] = month.split('-').map(Number);
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
}

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Each value's place among them, from 0 (the lowest) to 1 (the highest). Equal values share a place. */
function placesOf(values: number[]) {
  const sorted = [...values].sort((first, second) => first - second);
  const places = new Map<number, number>();
  sorted.forEach((value, index) => {
    if (!places.has(value)) places.set(value, sorted.length > 1 ? index / (sorted.length - 1) : 1);
  });
  return places;
}

/** "A, B and C". */
function listOf(names: string[]) {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
}

function reasonOf(recommendation: Recommendation) {
  return {
    text: `Because of ${recommendation.because[0].title}`,
    detail: `TMDB recommends it after ${listOf(recommendation.because.slice(0, 3).map(film => film.title))}`,
  };
}

/** A recommended film as a Letterboxd entry, to build it from TMDB like the visitor's own films. */
function pickEntry(recommendation: Recommendation): LetterboxdFilm {
  return {
    tmdbId: recommendation.tmdbId,
    title: recommendation.title,
    year: recommendation.year,
    watched: false,
    liked: false,
    favorite: false,
    watchlist: false,
    rating: null,
    dates: [],
  };
}

/** "title|year" of every film the visitor has seen or put on the watchlist, even those not looked up yet. */
function letterboxdTitles(data: LetterboxdData | null) {
  const titles = new Set<string>();
  for (const entry of [...(data?.archive?.films ?? []), ...(data?.feed?.films ?? [])]) {
    if (entry.year !== null && (entry.watched || entry.watchlist))
      titles.add(`${normalize(entry.title)}|${entry.year}`);
  }
  return titles;
}

function storedOrder(): Order {
  try {
    const saved = localStorage.getItem(ORDER_KEY);
    return saved === 'both' || saved === 'rating' || saved === 'oldest' || saved === 'newest' ? saved : 'match';
  } catch {
    return 'match';
  }
}

function storedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'stats' ? 'stats' : 'reel';
  } catch {
    return 'reel';
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice just won't be remembered.
  }
}

/**
 * The visitor's own reel: the films they logged on Letterboxd, month by month, then today, then what to watch next:
 * their watchlist and new picks from TMDB's recommendations, best match first.
 */
export function Reel({
  films,
  logs,
  letterboxd,
  pending,
  passes,
  lit,
  selectedId,
  onSelect,
  onFilmsChange,
  onConnect,
}: ReelProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({width: window.innerWidth, height: window.innerHeight - 220});
  const [scrollLeft, setScrollLeft] = useState(0);
  const [next, setNext] = useState<Next>(storedNext);
  const [order, setOrder] = useState<Order>(storedOrder);
  const [mode, setMode] = useState<Mode>(storedMode);
  /** Bumped after each batch of picks built from TMDB. */
  const [built, setBuilt] = useState(0);
  const [pickError, setPickError] = useState<string | null>(null);
  useSideScroll(scrollerRef);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const observer = new ResizeObserver(() =>
      setViewport({width: scroller.clientWidth, height: scroller.clientHeight}),
    );
    observer.observe(scroller);
    return () => observer.disconnect();
  }, []);

  const mine = useMemo(() => (logs ? films.filter(film => logs.has(film.id)) : []), [films, logs]);
  const landmarks = useMemo(
    () => new Map(films.filter(film => !film.personal && film.tmdb).map(film => [film.tmdb!.id, film])),
    [films],
  );

  // What to watch next: TMDB's recommendations after the films that say most about the visitor's taste.
  const seeds = useMemo(() => (logs ? pickSeeds(mine, logs) : []), [mine, logs]);
  const seedIds = useMemo(() => seeds.map(seed => seed.film.tmdb!.id), [seeds]);
  const {related, done} = useRelated(seedIds);
  const ranked = useMemo(
    () => (done ? rankFilms(seeds, related, tmdbId => landmarks.has(tmdbId)) : []),
    [done, seeds, related, landmarks],
  );
  const titles = useMemo(() => letterboxdTitles(letterboxd), [letterboxd]);
  const picks = useMemo(() => {
    const seen = new Set<number>();
    const listed = new Set<number>();
    for (const film of mine) {
      const log = logs?.get(film.id);
      if (!film.tmdb || !log) continue;
      if (log.watched) seen.add(film.tmdb.id);
      if (log.watchlist) listed.add(film.tmdb.id);
    }
    const known = (title: string, year: number) =>
      [year - 1, year, year + 1].some(candidate => titles.has(`${normalize(title)}|${candidate}`));
    const fresh = ranked.filter(
      recommendation =>
        !seen.has(recommendation.tmdbId) &&
        !listed.has(recommendation.tmdbId) &&
        recommendation.year !== null &&
        recommendation.year <= CURRENT_YEAR &&
        !known(recommendation.title, recommendation.year),
    );
    return spreadPicks(fresh, PICK_COUNT);
  }, [ranked, mine, logs, titles]);

  // Picks that are not on the timeline are built from TMDB (poster, director, scene, trailer), once.
  const toBuild = useMemo(
    () => picks.filter(recommendation => !landmarks.has(recommendation.tmdbId)).map(pickEntry),
    [picks, landmarks],
  );
  useEffect(() => {
    if (toBuild.length === 0) return;
    let cancelled = false;
    const build = async () => {
      try {
        await lookUpFilms(
          toBuild,
          () => setBuilt(current => current + 1),
          () => cancelled,
        );
      } catch (error) {
        if (!cancelled) setPickError(`New picks: ${error instanceof Error ? error.message : String(error)}`);
      }
    };
    void build();
    return () => {
      cancelled = true;
    };
  }, [toBuild]);

  const pickFilms = useMemo(() => {
    void built; // A new batch of picks built: show them.
    return picks.flatMap(recommendation => {
      const landmark = landmarks.get(recommendation.tmdbId);
      if (landmark) return [{recommendation, film: landmark}];
      const match = knownFilm(pickEntry(recommendation));
      if (!match?.tmdb) return [];
      const {status: _status, ...film} = match;
      return [{recommendation, film: {...film, personal: true} as Film}];
    });
  }, [picks, landmarks, built]);

  const nextItems = useMemo(() => {
    const scores = new Map(ranked.map(recommendation => [recommendation.tmdbId, recommendation]));
    const items: (Item & {score: number})[] = [];
    if (next !== 'picks') {
      for (const film of mine) {
        if (!logs?.get(film.id)?.watchlist) continue;
        const recommendation = film.tmdb ? scores.get(film.tmdb.id) : undefined;
        items.push({
          key: `next:${film.id}`,
          film,
          reason: recommendation && reasonOf(recommendation),
          score: recommendation?.score ?? 0,
        });
      }
    }
    if (next !== 'watchlist') {
      for (const {recommendation, film} of pickFilms) {
        items.push({key: `next:${film.id}`, film, reason: reasonOf(recommendation), score: recommendation.score});
      }
    }
    return items.filter(item => passes(item.film));
  }, [ranked, pickFilms, mine, logs, next, passes]);

  // The orders using the Letterboxd rating read every film's rating first, a few at a time.
  const byRating = order === 'rating' || order === 'both';
  const nextIds = useMemo(() => nextItems.flatMap(item => (item.film.tmdb ? [item.film.tmdb.id] : [])), [nextItems]);
  const ratings = useLetterboxdPages(nextIds, byRating);

  const upNext = useMemo(() => {
    const ratingOf = (item: Item) => (item.film.tmdb ? ratings.pages.get(item.film.tmdb.id)?.rating : null) ?? null;
    const byDate = (first: Item, second: Item) => first.film.date.localeCompare(second.film.date);
    const byScore = (first: Item & {score: number}, second: Item & {score: number}) => second.score - first.score;
    // Best of both: the average of a film's places in the best match and the rating orders, so neither one wins by
    // the size of its numbers. A film with no rating yet takes the last place there.
    const blend = new Map<string, number>();
    if (order === 'both') {
      const matchPlaces = placesOf(nextItems.map(item => item.score));
      const ratingPlaces = placesOf(nextItems.flatMap(item => ratingOf(item) ?? []));
      for (const item of nextItems) {
        const rating = ratingOf(item);
        blend.set(item.key, (matchPlaces.get(item.score)! + (rating === null ? 0 : ratingPlaces.get(rating)!)) / 2);
      }
    }
    // Best of both, highest rated first (the films with no rating yet last), best match first (the watchlist films no
    // seed leads to last, newest first), or by release date.
    const sorted = [...nextItems].sort((first, second) =>
      order === 'both'
        ? blend.get(second.key)! - blend.get(first.key)! || byScore(first, second)
        : order === 'rating'
          ? (ratingOf(second) ?? -1) - (ratingOf(first) ?? -1) || byScore(first, second)
          : order === 'oldest'
            ? byDate(first, second) || byScore(first, second)
            : order === 'newest'
              ? byDate(second, first) || byScore(first, second)
              : byScore(first, second) || byDate(second, first),
    );
    // Each card shows its Letterboxd rating once this browser has it, whatever the order.
    return sorted.map(item => {
      const rating = ratingOf(item);
      if (rating === null) return item;
      const stars = `★ ${rating.toFixed(1)}`;
      const reason = item.reason
        ? {text: `${stars} · ${item.reason.text}`, detail: `${rating.toFixed(2)} on Letterboxd. ${item.reason.detail}`}
        : {text: `${stars} on Letterboxd`, detail: `${rating.toFixed(2)} out of 5 on Letterboxd`};
      return {...item, reason};
    });
  }, [nextItems, ratings, order]);

  // The diary: one card per day a film was logged, so a film seen twice shows twice.
  const diary = useMemo(() => {
    const entries: {day: string; film: Film}[] = [];
    for (const film of mine) {
      for (const day of logs?.get(film.id)?.dates ?? []) if (/^\d{4}-\d{2}-\d{2}$/.test(day)) entries.push({day, film});
    }
    entries.sort(
      (first, second) => first.day.localeCompare(second.day) || first.film.title.localeCompare(second.film.title),
    );
    const byMonth = new Map<string, Item[]>();
    for (const {day, film} of entries) {
      if (!passes(film)) continue;
      const month = day.slice(0, 7);
      byMonth.set(month, [...(byMonth.get(month) ?? []), {key: `${day}:${film.id}`, film, day}]);
    }
    return {byMonth, first: entries[0]?.day.slice(0, 7) ?? null, count: entries.length};
  }, [mine, logs, passes]);

  // Seen before the diary: the films with no day logged, of which the favorites, likes and best rated show.
  const before = useMemo(() => {
    const undated = mine.filter(film => {
      const log = logs?.get(film.id);
      return log?.watched && log.dates.length === 0;
    });
    const weight = (film: Film) => {
      const log = logs?.get(film.id);
      return (log?.favorite ? 10 : 0) + (log?.liked ? 3 : 0) + (log?.rating ?? 0);
    };
    const best = undated
      .filter(film => weight(film) >= 3 && passes(film))
      .sort((first, second) => weight(second) - weight(first))
      .slice(0, BEFORE_COUNT)
      .sort((first, second) => first.date.localeCompare(second.date));
    return {items: best.map(film => ({key: `before:${film.id}`, film})), total: undated.length};
  }, [mine, logs, passes]);

  const metrics = useMemo(() => measure(viewport.width, viewport.height), [viewport]);
  const step = metrics.cardWidth + metrics.gapX;
  // The rows interleave: each film sits a fraction of a card to the right of the one before, so a month reads in
  // order from left to right.
  const slot = step / metrics.rows;

  const blocks = useMemo(() => {
    const plan: Omit<Block, 'x' | 'width'>[] = [];
    const monthBlock = (month: string, items: Item[]): Omit<Block, 'x' | 'width'> => ({
      key: month,
      kind: 'month',
      label: MONTHS[Number(month.slice(5, 7)) - 1],
      title: monthTitle(month),
      year: Number(month.slice(0, 4)),
      items,
    });
    if (before.items.length) {
      plan.push({
        key: 'before',
        kind: 'before',
        label: 'Earlier',
        title: 'Before the diary',
        year: null,
        items: before.items,
      });
    }
    if (diary.first) {
      let empty: string[] = [];
      const flush = () => {
        if (empty.length >= GAP_MONTHS) {
          const title = `Nothing logged from ${monthTitle(empty[0])} to ${monthTitle(empty[empty.length - 1])}`;
          plan.push({key: `gap:${empty[0]}`, kind: 'gap', label: '⋯', title, year: null, items: []});
        } else {
          for (const month of empty) plan.push(monthBlock(month, []));
        }
        empty = [];
      };
      const last = currentMonth();
      for (let month = diary.first; month <= last; month = nextMonth(month)) {
        const items = diary.byMonth.get(month) ?? [];
        if (items.length === 0) {
          empty.push(month);
          continue;
        }
        flush();
        plan.push(monthBlock(month, items));
      }
      flush();
    }
    plan.push({key: 'today', kind: 'today', label: 'Today', title: 'Today', year: null, items: []});
    if ((order === 'oldest' || order === 'newest') && upNext.length > 0) {
      // By release date, one block per decade, so the order shows.
      const decades = new Map<number, Item[]>();
      for (const item of upNext) {
        const decade = item.film.year - (item.film.year % 10);
        decades.set(decade, [...(decades.get(decade) ?? []), item]);
      }
      for (const [decade, items] of decades) {
        const title = `Up next from the ${decade}s`;
        plan.push({key: `next:${decade}`, kind: 'next', label: `${decade}s`, title, year: null, items});
      }
    } else {
      plan.push({key: 'next', kind: 'next', label: 'Up next', title: 'Up next', year: null, items: upNext});
    }
    let x = LEAD;
    return plan.map(block => {
      const count = block.items.length;
      const width = block.kind === 'today' ? TODAY_WIDTH : count ? (count - 1) * slot + step : metrics.emptyWidth;
      const placed = {...block, x, width};
      x += width;
      return placed;
    });
  }, [before, diary, upNext, order, metrics, step, slot]);

  const last = blocks[blocks.length - 1];
  const total = last.x + last.width + OUTRO_WIDTH;

  // The bands above: before the diary, one per year of the diary, and up next.
  const bands = useMemo(() => {
    const span = (from: Block, to: Block) => ({left: from.x + 4, width: to.x + to.width - from.x - 8});
    const result: {key: string; label: string; color: string; left: number; width: number}[] = [];
    const months = blocks.filter(block => block.kind === 'month');
    for (const year of new Set(months.map(block => block.year))) {
      const inYear = months.filter(block => block.year === year);
      result.push({
        key: `year:${year}`,
        label: String(year),
        color: 'var(--lb-green)',
        ...span(inYear[0], inYear[inYear.length - 1]),
      });
    }
    const earlier = blocks.find(block => block.kind === 'before');
    if (earlier) {
      result.push({key: 'before', label: 'Before the diary', color: 'var(--lb-orange)', ...span(earlier, earlier)});
    }
    const upcoming = blocks.filter(block => block.kind === 'next');
    result.push({
      key: 'next',
      label: NEXT_BANDS[next],
      color: 'var(--lb-blue)',
      ...span(upcoming[0], upcoming[upcoming.length - 1]),
    });
    return result;
  }, [blocks, next]);

  // The panel's previous and next buttons follow the reel: each film once, in the reel's order.
  const ordered = useMemo(() => {
    const ids = new Set<string>();
    const list: Film[] = [];
    for (const block of blocks) {
      for (const item of block.items) {
        if (ids.has(item.film.id)) continue;
        ids.add(item.film.id);
        list.push(item.film);
      }
    }
    return list;
  }, [blocks]);
  useEffect(() => onFilmsChange(ordered), [ordered, onFilmsChange]);

  // The block in the middle of the screen stays there when the reel changes (films looked up, picks found, a
  // resize). The first time, the reel opens on today, the latest months on the left and up next on the right.
  const anchor = useRef<{key: string; offset: number} | null>(null);
  const blocksRef = useRef(blocks);
  useLayoutEffect(() => {
    blocksRef.current = blocks;
  });
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.clientWidth === 0) return;
    const held = anchor.current;
    const block = held ? blocks.find(candidate => candidate.key === held.key) : undefined;
    if (held && block) {
      scroller.scrollLeft = block.x + held.offset - scroller.clientWidth / 2;
      return;
    }
    const today = blocks.find(candidate => candidate.kind === 'today');
    if (today) scroller.scrollLeft = today.x - scroller.clientWidth * 0.6;
  }, [blocks]);

  const frame = useRef(0);
  const handleScroll = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      setScrollLeft(scroller.scrollLeft);
      const center = scroller.scrollLeft + scroller.clientWidth / 2;
      const all = blocksRef.current;
      const block = all.find(candidate => center < candidate.x + candidate.width) ?? all[all.length - 1];
      anchor.current = {key: block.key, offset: center - block.x};
    });
  };

  // A film opened from the panel's previous and next buttons comes into view.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!selectedId || !scroller) return;
    for (const block of blocksRef.current) {
      const index = block.items.findIndex(item => item.film.id === selectedId);
      if (index < 0) continue;
      const left = block.x + metrics.gapX / 2 + index * slot;
      if (left < scroller.scrollLeft || left + metrics.cardWidth > scroller.scrollLeft + scroller.clientWidth) {
        scroller.scrollTo({left: left + metrics.cardWidth / 2 - scroller.clientWidth / 2, behavior: scrollBehavior()});
      }
      return;
    }
  }, [selectedId, metrics, slot]);

  const jumpTo = (block: Block | undefined) => {
    const scroller = scrollerRef.current;
    if (!block || !scroller) return;
    const left = block.kind === 'today' ? block.x - scroller.clientWidth * 0.6 : block.x - LEAD;
    scroller.scrollTo({left, behavior: scrollBehavior()});
  };
  const chooseNext = (option: Next) => {
    setNext(option);
    remember(NEXT_KEY, option);
  };
  const chooseOrder = (option: Order) => {
    setOrder(option);
    remember(ORDER_KEY, option);
  };
  const chooseMode = (option: Mode) => {
    setMode(option);
    remember(MODE_KEY, option);
  };

  const years = [...new Set(blocks.filter(block => block.kind === 'month').map(block => block.year!))];
  const center = scrollLeft + viewport.width / 2;
  const centerBlock = blocks.find(block => center < block.x + block.width) ?? last;
  const current = centerBlock.kind === 'month' ? String(centerBlock.year) : centerBlock.kind;
  const windowStart = scrollLeft - viewport.width * 1.5;
  const windowEnd = scrollLeft + viewport.width * 2.5;
  const watchlistCount = mine.filter(film => logs?.get(film.id)?.watchlist).length;

  const style = cssVars({
    '--card-w': `${metrics.cardWidth}px`,
    '--card-h': `${metrics.cardHeight}px`,
    '--poster-h': `${metrics.posterHeight}px`,
    '--gap-x': `${metrics.gapX}px`,
    '--gap-y': `${metrics.gapY}px`,
    '--rows': metrics.rows,
    '--eras-h': `${metrics.erasHeight}px`,
    '--axis-h': `${metrics.axisHeight}px`,
  });

  return (
    <div className="reel-view">
      <div className="view-toolbar reel-toolbar">
        {/* The Reel / Stats switch comes first, so it stays in place when the reel's controls come and go. */}
        <div className="reel-heading">
          {logs && (
            <div className="view-switch" role="group" aria-label="Show">
              <button type="button" aria-pressed={mode === 'reel'} onClick={() => chooseMode('reel')}>
                Reel
              </button>
              <button type="button" aria-pressed={mode === 'stats'} onClick={() => chooseMode('stats')}>
                Stats
              </button>
            </div>
          )}
          {logs ? (
            <p>
              <strong>{diary.count}</strong> logged{diary.first ? ` since ${diary.first.slice(0, 4)}` : ''} ·{' '}
              <strong>{watchlistCount}</strong> on your watchlist ·{' '}
              {done ? (
                <>
                  <strong>{pickFilms.length}</strong> new picks
                </>
              ) : (
                `finding new picks (${related.size} of ${seeds.length})…`
              )}
              {pending > 0 && ` · looking up ${pending} of your films…`}
              {byRating &&
                ratings.answered < ratings.total &&
                ` · reading ratings (${ratings.answered} of ${ratings.total})…`}
              {pickError && <span className="notice"> {pickError}</span>}
            </p>
          ) : (
            <p>Your reel shows the films you logged on Letterboxd, and what to watch next.</p>
          )}
        </div>
        {logs && mode === 'reel' && (
          <div className="reel-controls">
            {/* A drop-down for the years, so the toolbar fits on one line; Today has its own button. */}
            <select
              className="reel-select"
              aria-label="Jump to"
              title="Jump to"
              value={current === 'before' || /^\d{4}$/.test(current) ? current : ''}
              onChange={event => {
                const target = event.target.value;
                jumpTo(
                  target === 'before'
                    ? blocks.find(block => block.kind === 'before')
                    : blocks.find(block => block.year === Number(target)),
                );
              }}
            >
              <option value="" disabled hidden>
                Jump to
              </option>
              {blocks[0].kind === 'before' && <option value="before">Earlier</option>}
              {years.map(year => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="toggle"
              title="Back to today, between your diary and up next"
              onClick={() => jumpTo(blocks.find(block => block.kind === 'today'))}
            >
              Today
            </button>
            <div className="view-switch" role="group" aria-label="Up next shows">
              {(Object.keys(NEXT_LABELS) as Next[]).map(option => (
                <button key={option} type="button" aria-pressed={next === option} onClick={() => chooseNext(option)}>
                  {NEXT_LABELS[option]}
                </button>
              ))}
            </div>
            <div className="view-switch" role="group" aria-label="Sort up next">
              {(Object.keys(ORDER_LABELS) as Order[]).map(option => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={order === option}
                  title={ORDER_TITLES[option]}
                  onClick={() => chooseOrder(option)}
                >
                  {ORDER_LABELS[option]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {logs && mode === 'stats' && (
        <Stats films={mine} logs={logs} landmarkCount={landmarks.size} onSelect={onSelect} />
      )}
      {/* Hidden, not removed, behind the stats: the reel keeps its place and its scroll handlers. */}
      <div className="timeline reel" style={style} hidden={Boolean(logs) && mode === 'stats'}>
        <div ref={scrollerRef} className="scroller" onScroll={handleScroll}>
          {logs ? (
            <div className="track" style={{width: total}}>
              <div className="eras" aria-hidden="true">
                {bands.map(band => (
                  <div
                    key={band.key}
                    className="era"
                    style={cssVars({'--era': band.color}, {left: band.left, width: band.width, top: 10})}
                  >
                    <span className="era-label">{band.label}</span>
                  </div>
                ))}
              </div>
              <div className="reel-lead" style={{width: LEAD}} />
              <div className="years">
                {blocks.map(block => {
                  const classes = [
                    'year',
                    `reel-${block.kind}`,
                    block.kind !== 'month' && block.kind !== 'gap' ? 'is-decade' : '',
                    block.kind === 'month' && block.label === 'Jan' ? 'is-decade' : '',
                    block.items.length === 0 && (block.kind === 'month' || block.kind === 'gap') ? 'is-empty' : '',
                  ];
                  const near = block.x < windowEnd && block.x + block.width > windowStart;
                  return (
                    <section
                      key={block.key}
                      className={classes.filter(Boolean).join(' ')}
                      style={{width: block.width}}
                      aria-label={block.title}
                    >
                      <div className="year-head">
                        <span className="year-label" title={block.title}>
                          {block.label}
                        </span>
                      </div>
                      {block.items.length > 0 && near && (
                        <div className="year-grid">
                          {block.items.map((item, index) => {
                            const left = block.x + metrics.gapX / 2 + index * slot;
                            if (left + step < windowStart || left > windowEnd) return null;
                            return (
                              <div
                                key={item.key}
                                className="reel-cell"
                                style={{
                                  gridColumn: `${index + 1} / span ${metrics.rows}`,
                                  gridRow: (index % metrics.rows) + 1,
                                }}
                              >
                                <FilmCard
                                  film={item.film}
                                  log={logs.get(item.film.id)}
                                  selected={item.film.id === selectedId}
                                  dimmed={lit !== null && !lit.has(item.film.id)}
                                  onSelect={onSelect}
                                  reason={item.reason}
                                  day={item.day}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
              <div className="outro" style={{width: OUTRO_WIDTH}}>
                <p className="kicker">New picks</p>
                <p>
                  Each pick comes from TMDB's recommendations after {seeds.length} of your films: your favorites, likes,
                  best ratings and the films you logged lately. A film recommended after several of them comes first,
                  and the films on the timeline count a little more. Watchlist films they lead to move up too.
                </p>
                {before.total > before.items.length && (
                  <p>
                    Before the diary: your favorite, liked and best rated films of the {before.total} you marked as seen
                    without a day.
                  </p>
                )}
                <p className="credits">
                  Recommendations from{' '}
                  <a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer">
                    TMDB
                  </a>
                  .
                </p>
              </div>
            </div>
          ) : (
            <div className="track">
              <div className="intro">
                <p className="kicker">Your reel</p>
                <h1>Seen, and next</h1>
                <p>
                  Connect Letterboxd to see the films you logged, month by month, then what to watch next: your
                  watchlist and new picks from the films you loved. Your films stay in this browser.
                </p>
                <button type="button" className="go" onClick={onConnect}>
                  Connect Letterboxd
                </button>
              </div>
            </div>
          )}
        </div>
        {logs && (
          <p className="reel-legend">
            <span>
              <i className="legend-frame" /> On the timeline
            </span>
            <span>
              <i className="legend-frame is-mine" /> Your film, not on the timeline
            </span>
            <span>
              <i className="legend-frame is-pick" /> New pick for you
            </span>
            <span>
              <i className="legend-ribbon" /> On your watchlist
            </span>
            <span>
              <b className="legend-seen">✓</b> Seen, with your stars
            </span>
            <span>
              <b className="legend-liked">♥</b> Liked
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
