/**
 * What Letterboxd says about films (rating, synopsis, tagline), through /api/letterboxd?film=. Kept a month in this
 * browser (an average of thousands of ratings barely moves), so the film panel and My reel's Letterboxd rating
 * order show them at once on the next visits.
 */
import {useEffect, useMemo, useState} from 'react';
import {fetchLetterboxdPage, type LetterboxdPage} from './api';

const KEY = 'retroreel.letterboxd-pages';
const KEEP = 30 * 24 * 60 * 60 * 1000;
/** Requests at a time when a whole list is read. */
const PARALLEL = 4;

type Cache = Map<number, {at: number; page: LetterboxdPage}>;

function load(): Cache {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, {at: number; page: LetterboxdPage}>;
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
/** Films being asked for, so two askers share one request. */
const waiting = new Map<number, Promise<LetterboxdPage | null>>();
/** Films whose page could not be read during this visit. */
const failed = new Set<number>();
/** The lists showing pages, told when one more arrives (from the film panel too). */
const listeners = new Set<() => void>();

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(cache)));
  } catch {
    // A full or blocked storage: the pages are read again on the next visit.
  }
}

export function cachedPage(tmdbId: number) {
  return cache.get(tmdbId)?.page;
}

/** One film's page, from this browser or the server. Null when it could not be read. */
export function loadPage(tmdbId: number): Promise<LetterboxdPage | null> {
  const known = cache.get(tmdbId);
  if (known) return Promise.resolve(known.page);
  const asked = waiting.get(tmdbId);
  if (asked) return asked;
  const request = (async () => {
    try {
      const page = await fetchLetterboxdPage(tmdbId);
      cache.set(tmdbId, {at: Date.now(), page});
      save();
      for (const listener of listeners) listener();
      return page;
    } catch {
      failed.add(tmdbId);
      return null;
    } finally {
      waiting.delete(tmdbId);
    }
  })();
  waiting.set(tmdbId, request);
  return request;
}

/**
 * The pages of these films this browser has, with how many have answered. The missing ones are read a few at a time
 * while `enabled`.
 */
export function useLetterboxdPages(tmdbIds: number[], enabled: boolean) {
  const [version, setVersion] = useState(0);
  const idsKey = tmdbIds.join(',');

  useEffect(() => {
    const listener = () => setVersion(current => current + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const queue = idsKey
      .split(',')
      .filter(Boolean)
      .map(Number)
      .filter(id => !cache.has(id) && !failed.has(id));
    if (queue.length === 0) return;
    let cancelled = false;
    const worker = async () => {
      for (let id = queue.shift(); id !== undefined && !cancelled; id = queue.shift()) {
        await loadPage(id);
        setVersion(current => current + 1);
      }
    };
    void Promise.all(Array.from({length: PARALLEL}, worker));
    return () => {
      cancelled = true;
    };
  }, [idsKey, enabled]);

  return useMemo(() => {
    void version; // One more film answered.
    const ids = idsKey.split(',').filter(Boolean).map(Number);
    const pages = new Map<number, LetterboxdPage>();
    for (const id of ids) {
      const page = cache.get(id)?.page;
      if (page) pages.set(id, page);
    }
    const answered = ids.filter(id => pages.has(id) || failed.has(id)).length;
    return {pages, answered, total: ids.length};
  }, [idsKey, version]);
}
