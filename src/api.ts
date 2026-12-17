import type {LetterboxdData} from './letterboxd';
import {ownerKey} from './owner';
import type {Film, SceneKey} from './types';

/** An answer that is not a success, with its status: a key the server refuses (403) is not a server in trouble (500). */
export class RequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Query values use encodeURIComponent (spaces as %20): a "+" for a space does not survive every proxy.
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  const key = ownerKey();
  if (key) headers.set('Authorization', `Bearer ${key}`);
  const response = await fetch(path, {...init, headers});
  const data: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = (data as {error?: string}).error;
    throw new RequestError(response.status, message ?? `The server answered ${response.status}`);
  }
  return data as T;
}

export async function fetchFilms() {
  // The CDN keeps the list for minutes: the owner's browser skips it, so a film just added is there after a reload.
  const fresh = ownerKey() ? `?fresh=${Date.now()}` : '';
  return (await request<{films: Film[]}>(`/api/films${fresh}`)).films;
}

export interface SearchResult {
  tmdbId: number;
  title: string;
  originalTitle: string | null;
  year: number | null;
  poster: string | null;
  status: 'published' | 'pending' | null;
}

export async function searchFilms(query: string) {
  return (await request<{results: SearchResult[]}>(`/api/search?q=${encodeURIComponent(query)}`)).results;
}

export function suggestFilm(input: {tmdbId: number; note: string; year: number | null}) {
  return request<{status: 'published' | 'pending'; film: Film}>('/api/suggest', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export interface Suggestion extends Film {
  suggestedAt: string;
}

export async function fetchSuggestions() {
  return (await request<{suggestions: Suggestion[]}>('/api/review')).suggestions;
}

export function reviewSuggestion(input: {
  action: 'approve' | 'reject';
  tmdbId: number;
  scene?: SceneKey;
  year?: number;
  note?: string;
}) {
  return request<{status: string; film?: Film}>('/api/review', {method: 'POST', body: JSON.stringify(input)});
}

/** A film TMDB recommends next to another one. */
export interface RelatedFilm {
  tmdbId: number;
  title: string;
  year: number | null;
  poster: string | null;
}

export async function fetchRelated(tmdbId: number) {
  return (await request<{films: RelatedFilm[]}>(`/api/related?id=${tmdbId}`)).films;
}

export interface CastMember {
  /** TMDB person id. */
  id: number;
  name: string;
  character: string | null;
  /** Photo path on image.tmdb.org. */
  profile: string | null;
}

/** A film's cast, in billing order, and its directors, with their TMDB person ids. */
export interface Credits {
  cast: CastMember[];
  directors: {id: number; name: string}[];
}

export function fetchCredits(tmdbId: number) {
  return request<Credits>(`/api/related?id=${tmdbId}&credits=1`);
}

/** The films a person directed, oldest first. */
export function fetchDirectedBy(personId: number) {
  return request<{name: string; films: RelatedFilm[]}>(`/api/related?person=${personId}`);
}

export interface FeedEntry {
  tmdbId: number;
  title: string;
  year: number | null;
  watchedDate: string | null;
  rating: number | null;
  liked: boolean;
}

export function fetchLetterboxdFeed(username: string) {
  return request<{username: string; name: string; entries: FeedEntry[]}>(
    `/api/letterboxd?user=${encodeURIComponent(username)}`,
  );
}

/** What Letterboxd says about a film: each part is null when Letterboxd has none. */
export interface LetterboxdPage {
  /** The average of its members' ratings, out of 5. */
  rating: number | null;
  count: number | null;
  /** The film's page on Letterboxd. */
  url: string | null;
  summary: string | null;
  tagline: string | null;
}

export function fetchLetterboxdPage(tmdbId: number) {
  // v=2: the answer gained the synopsis, so the copies the CDN kept from before (a day at most) are not used.
  return request<LetterboxdPage>(`/api/letterboxd?film=${tmdbId}&v=2`);
}

/** The film built from TMDB for a Letterboxd film, with its timeline status. */
export interface MatchedFilm extends Film {
  status: 'published' | 'pending' | null;
}

export async function matchFilms(films: {title: string; year: number | null; tmdbId: number | null}[]) {
  return (await request<{films: (MatchedFilm | null)[]}>('/api/match', {method: 'POST', body: JSON.stringify({films})}))
    .films;
}

/** Owner only: the latest Letterboxd export kept on the server, so each of the owner's browsers has it. */
export function fetchOwnerLetterboxd() {
  return request<Pick<LetterboxdData, 'username' | 'archive'>>('/api/letterboxd?archive=1');
}

/** Owner only: keeps this export on the server. */
export function saveOwnerLetterboxd(data: Pick<LetterboxdData, 'username' | 'archive'>) {
  return request<{saved: boolean}>('/api/letterboxd', {method: 'POST', body: JSON.stringify(data)});
}

/** Owner only: adds the films logged on Letterboxd since the sync started. */
export async function syncFeed() {
  return (await request<{added: Film[]}>('/api/sync', {method: 'POST', body: '{}'})).added;
}
