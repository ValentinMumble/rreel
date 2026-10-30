/**
 * Films to watch next. The seeds are the films that say most about the visitor's taste: their favorites, likes,
 * high ratings and the films they logged lately. TMDB recommends about 20 films after each seed (through
 * /api/related), and a film recommended after several seeds, high in their lists, ranks first.
 */
import {useEffect, useMemo, useState} from 'react';
import {fetchRelated, type RelatedFilm} from './api';
import type {FilmLog, LogsByFilm} from './logs';
import type {Film} from './types';

const KEY = 'retroreel.related';
const DAY = 24 * 60 * 60 * 1000;
/** Recommendations are kept a week in this browser, so the picks stay put between visits. */
const KEEP = 7 * DAY;
const SEED_COUNT = 30;
/** Requests to /api/related at a time. */
const PARALLEL = 4;
/** A film on the timeline is a landmark: it counts a third more. */
const LANDMARK_BONUS = 1.3;
/** Each pick after the first that one seed leads to counts this much less, so the picks do not all come from one film. */
const SPREAD = 0.7;

export interface Seed {
  film: Film;
  weight: number;
}

export interface Recommendation {
  tmdbId: number;
  title: string;
  year: number | null;
  score: number;
  /** The seeds it is recommended after, the one that counts most first. */
  because: Film[];
}

type Cache = Map<number, {at: number; films: RelatedFilm[]}>;

function load(): Cache {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, {at: number; films: RelatedFilm[]}>;
    const now = Date.now();
    return new Map(
      Object.entries(saved)
        .filter(([, entry]) => now - entry.at < KEEP)
        .map(([id, entry]) => [Number(id), entry]),
    );
  } catch {
    return new Map();
  }
}

const cache = load();
/** Seeds asked for and not answered yet. */
const waiting = new Set<number>();
/** Seeds whose recommendations could not be fetched during this visit. */
const failed = new Set<number>();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(cache)));
  } catch {
    // A full or blocked storage: the recommendations are fetched again on the next visit.
  }
}

/** How much a seen film says about the visitor's taste: nothing for a low rating or a film just marked as seen. */
function seedWeight(log: FilmLog, today: number) {
  if (!log.watched || (log.rating !== null && log.rating <= 2.5)) return 0;
  let weight = 0;
  if (log.favorite) weight += 4;
  if (log.liked) weight += 3;
  if (log.rating !== null && log.rating >= 3.5) weight += log.rating - 2.5;
  const [last] = log.dates;
  if (last) {
    const days = (today - Date.parse(last)) / DAY;
    weight += days <= 30 ? 2 : days <= 90 ? 1.5 : days <= 365 ? 1 : 0;
  }
  return weight;
}

/** The 30 films that say most about the visitor's taste, the latest logged first when they weigh the same. */
export function pickSeeds(films: Film[], logs: LogsByFilm, today = Date.now()): Seed[] {
  const seeds: Seed[] = [];
  for (const film of films) {
    const log = logs.get(film.id);
    const weight = log && film.tmdb ? seedWeight(log, today) : 0;
    if (weight > 0) seeds.push({film, weight});
  }
  const lastDay = (seed: Seed) => logs.get(seed.film.id)?.dates[0] ?? '';
  return seeds
    .sort((first, second) => second.weight - first.weight || lastDay(second).localeCompare(lastDay(first)))
    .slice(0, SEED_COUNT);
}

/** TMDB's recommendations after each film: from this browser when a week old at most, else from /api/related. */
export function useRelated(tmdbIds: number[]) {
  const [version, setVersion] = useState(0);
  const idsKey = tmdbIds.join(',');

  useEffect(() => {
    const queue = idsKey
      .split(',')
      .filter(Boolean)
      .map(Number)
      .filter(id => !cache.has(id) && !waiting.has(id) && !failed.has(id));
    if (queue.length === 0) return;
    let cancelled = false;
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined && !cancelled; id = queue.shift()) {
        waiting.add(id);
        try {
          cache.set(id, {at: Date.now(), films: await fetchRelated(id)});
          save();
        } catch {
          // Left out of the picks for this visit; asked again on the next one.
          failed.add(id);
        }
        waiting.delete(id);
        setVersion(current => current + 1);
      }
    };
    void Promise.all(Array.from({length: PARALLEL}, worker));
    return () => {
      cancelled = true;
    };
  }, [idsKey]);

  return useMemo(() => {
    void version; // One more seed answered.
    const ids = idsKey.split(',').filter(Boolean).map(Number);
    const related = new Map<number, RelatedFilm[]>();
    for (const id of ids) {
      const entry = cache.get(id);
      if (entry) related.set(id, entry.films);
    }
    // Done once every seed is answered, or failed and will not be asked again in this visit.
    const done = ids.every(id => related.has(id) || failed.has(id));
    return {related, done};
  }, [idsKey, version]);
}

/**
 * Every recommended film, best first: each seed adds its weight, less the lower the film sits in its list, and a
 * landmark (a film on the timeline) counts a third more.
 */
export function rankFilms(
  seeds: Seed[],
  related: ReadonlyMap<number, RelatedFilm[]>,
  isLandmark: (tmdbId: number) => boolean,
): Recommendation[] {
  const ranked = new Map<number, {film: RelatedFilm; score: number; shares: {seed: Film; share: number}[]}>();
  for (const seed of seeds) {
    const films = related.get(seed.film.tmdb!.id) ?? [];
    films.forEach((film, rank) => {
      const share = seed.weight * (1 - rank / (films.length + 5));
      const entry = ranked.get(film.tmdbId) ?? {film, score: 0, shares: []};
      entry.score += share;
      entry.shares.push({seed: seed.film, share});
      ranked.set(film.tmdbId, entry);
    });
  }
  return [...ranked.values()]
    .map(({film, score, shares}) => ({
      tmdbId: film.tmdbId,
      title: film.title,
      year: film.year,
      score: isLandmark(film.tmdbId) ? score * LANDMARK_BONUS : score,
      because: shares.sort((first, second) => second.share - first.share).map(item => item.seed),
    }))
    .sort((first, second) => second.score - first.score);
}

/**
 * The best `count` films, spread over the seeds: each film after the first that a seed leads to counts 30% less.
 * Their scores are the lowered ones, so they keep this order when sorted.
 */
export function spreadPicks(recommendations: Recommendation[], count: number): Recommendation[] {
  const left = [...recommendations];
  const uses = new Map<string, number>();
  const chosen: Recommendation[] = [];
  while (chosen.length < count && left.length > 0) {
    let bestIndex = 0;
    let bestScore = -1;
    left.forEach((recommendation, index) => {
      const score = recommendation.score * SPREAD ** (uses.get(recommendation.because[0].id) ?? 0);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    });
    const [best] = left.splice(bestIndex, 1);
    uses.set(best.because[0].id, (uses.get(best.because[0].id) ?? 0) + 1);
    chosen.push({...best, score: bestScore});
  }
  return chosen;
}
