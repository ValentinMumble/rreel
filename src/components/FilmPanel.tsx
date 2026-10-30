import {Fragment, useEffect, useRef, useState} from 'react';
import {fetchCredits, type Credits, type LetterboxdPage, type RelatedFilm} from '../api';
import {countryName, flag} from '../countries';
import {filmsBy, sameDirector} from '../directors';
import {backdrop, poster, profile} from '../images';
import {cachedPage, loadPage} from '../letterboxdPages';
import {starText, type FilmLog, type LogsByFilm} from '../logs';
import {SCENES} from '../scenes';
import {scrollBehavior} from '../sideScroll';
import {cssVars} from '../style';
import type {Film} from '../types';
import {DirectorSection} from './DirectorSection';
import {ExploreSection} from './ExploreSection';

interface FilmPanelProps {
  film: Film;
  /** Undefined when the visitor has not connected Letterboxd, null when the film is not in their films. */
  log: FilmLog | null | undefined;
  hasPrevious: boolean;
  hasNext: boolean;
  /** True when the timeline shows only this film's scene (or country). */
  sceneActive: boolean;
  countryActive: boolean;
  onFilterScene: () => void;
  onFilterCountry: () => void;
  /** For the Explore and director sections: every film, the visitor's logs, who is looking. */
  allFilms: Film[];
  logs: LogsByFilm | null;
  owner: boolean;
  /** For a film of the personal layer: adds it to the shared timeline (owner) or suggests it. */
  onPromote: (film: Film) => Promise<'published' | 'pending'>;
  /** What lights up the timeline from this panel: "related", "director:<name>", or nothing. */
  litSource: string | null;
  onJump: (id: string) => void;
  onSuggest: (pick: RelatedFilm) => void;
  onLight: (ids: ReadonlySet<string> | null, source: string) => void;
  onPrevious: () => void;
  onNext: () => void;
  onClose: () => void;
}

// Credits stay for the visit, so going back to a film shows its cast at once.
const creditsCache = new Map<number, Credits>();

/** The film's cast and directors from TMDB, once they arrive: null until then. */
function useCredits(tmdbId: number | null) {
  const [answer, setAnswer] = useState<{tmdbId: number; credits: Credits} | null>(null);

  useEffect(() => {
    if (tmdbId === null || creditsCache.has(tmdbId)) return;
    let cancelled = false;
    const load = async () => {
      try {
        const credits = await fetchCredits(tmdbId);
        creditsCache.set(tmdbId, credits);
        if (!cancelled) setAnswer({tmdbId, credits});
      } catch {
        // No cast shown: the panel works without it.
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [tmdbId]);

  if (tmdbId === null) return null;
  return creditsCache.get(tmdbId) ?? (answer?.tmdbId === tmdbId ? answer.credits : null);
}

function formatDate(date: string) {
  if (date.length !== 10) return date;
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatRuntime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${String(minutes % 60).padStart(2, '0')}` : `${minutes} min`;
}

/** "1.4M", "28K". */
const COMPACT = new Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 1});

/** What Letterboxd says about the film, once it answers: null until then. */
function useLetterboxdPage(tmdbId: number | null) {
  const [answer, setAnswer] = useState<{tmdbId: number; page: LetterboxdPage} | null>(null);

  useEffect(() => {
    if (tmdbId === null || cachedPage(tmdbId)) return;
    let cancelled = false;
    const load = async () => {
      // Null when Letterboxd could not be read: the panel works without it.
      const page = await loadPage(tmdbId);
      if (page && !cancelled) setAnswer({tmdbId, page});
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [tmdbId]);

  if (tmdbId === null) return null;
  return cachedPage(tmdbId) ?? (answer?.tmdbId === tmdbId ? answer.page : null);
}

/** The film's average rating on Letterboxd. Nothing when it has none. */
function LetterboxdAverage({tmdbId, answer}: {tmdbId: number; answer: LetterboxdPage}) {
  if (answer.rating === null) return null;
  const count = answer.count ? `, from ${answer.count.toLocaleString('en-GB')} ratings` : '';
  return (
    <a
      className="lb-score"
      href={answer.url ?? `https://letterboxd.com/tmdb/${tmdbId}/`}
      target="_blank"
      rel="noreferrer"
      title={`Letterboxd: ${answer.rating.toFixed(2)} out of 5${count}`}
      aria-label={`Letterboxd rating: ${answer.rating.toFixed(1)} out of 5${count}`}
    >
      <span className="lb-score-value">{answer.rating.toFixed(1)}</span>
      <span className="lb-score-side">
        <span className="lb-stars" style={cssVars({'--fill': `${(answer.rating / 5) * 100}%`})} />
        <span className="lb-score-label">
          <span className="lb-dots" />
          Letterboxd
          {answer.count ? ` · ${COMPACT.format(answer.count)} ratings` : ''}
        </span>
      </span>
    </a>
  );
}

function LogBox({log}: {log: FilmLog}) {
  const [lastDay] = log.dates;
  return (
    <div className="panel-log">
      <h3>On your Letterboxd</h3>
      <ul>
        {log.favorite && <li className="is-favorite">One of your four favorite films</li>}
        {log.watched && (
          <li className="is-seen">
            {lastDay
              ? log.dates.length > 1
                ? `Logged ${log.dates.length} times, last on ${formatDate(lastDay)}`
                : `Logged on ${formatDate(lastDay)}`
              : 'In your watched films'}
          </li>
        )}
        {log.rating && <li className="is-rated">Rated {starText(log.rating)}</li>}
        {log.liked && <li className="is-liked">Liked</li>}
        {log.watchlist && <li className="is-watchlist">On your watchlist</li>}
      </ul>
    </div>
  );
}

export function FilmPanel({
  film,
  log,
  hasPrevious,
  hasNext,
  sceneActive,
  countryActive,
  onFilterScene,
  onFilterCountry,
  allFilms,
  logs,
  owner,
  onPromote,
  litSource,
  onJump,
  onSuggest,
  onLight,
  onPrevious,
  onNext,
  onClose,
}: FilmPanelProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const scene = SCENES[film.scene];
  const tmdb = film.tmdb;
  // The trailer loads only when asked for: YouTube is heavy, and opening a film should stay instant.
  const [playing, setPlaying] = useState<string | null>(null);
  /** The answer to "add it to the timeline", for the film it was asked for. */
  const [promotion, setPromotion] = useState<{id: string; text: string} | null>(null);
  const promotionText = promotion?.id === film.id ? promotion.text : null;

  const promote = async () => {
    setPromotion({id: film.id, text: 'busy'});
    try {
      const status = await onPromote(film);
      setPromotion({
        id: film.id,
        text:
          status === 'published'
            ? 'It is on the timeline for everyone now.'
            : 'Suggested: it joins the timeline once reviewed.',
      });
    } catch (problem) {
      setPromotion({id: film.id, text: problem instanceof Error ? problem.message : String(problem)});
    }
  };
  const still = backdrop(tmdb?.backdrop);
  const letterboxd = useLetterboxdPage(tmdb?.id ?? null);
  const credits = useCredits(tmdb?.id ?? null);
  /** The director whose films the panel shows, for the film it was opened on. */
  const [director, setDirector] = useState<{filmId: string; name: string} | null>(null);
  const directorName = director?.filmId === film.id ? director.name : null;
  const directorRef = useRef<HTMLDivElement>(null);
  // Their TMDB id from the credits: by name, or the only director when the names are spelled apart.
  const directorId = directorName
    ? (credits?.directors.find(person => sameDirector(person.name, directorName))?.id ??
      (credits?.directors.length === 1 ? credits.directors[0].id : null))
    : null;

  /** A click on a director: their films light up, and their section opens at the bottom of the panel. */
  const openDirector = (name: string) => {
    setDirector({filmId: film.id, name});
    const theirs = filmsBy(name, allFilms);
    if (theirs.length > 0) onLight(new Set(theirs.map(item => item.id)), `director:${name}`);
    requestAnimationFrame(() => directorRef.current?.scrollIntoView({behavior: scrollBehavior(), block: 'start'}));
  };

  useEffect(() => {
    // Opened from the search box (Enter steps through matches): leave the focus there.
    if (document.activeElement?.closest('.search')) return;
    closeRef.current?.focus({preventScroll: true});
  }, []);

  useEffect(() => {
    panelRef.current?.scrollTo({top: 0});
  }, [film.id]);

  // A click outside the panel closes it, except on a film, which opens that film instead, and in a dialog
  // opened from the panel (adding a film from Explore).
  // Listening in the bubble phase means a drag on the timeline (whose click is swallowed) never closes it.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      // A button the click just replaced (the trailer's still turns into the player) is no longer on the page.
      if (!(target instanceof Element) || !target.isConnected) return;
      if (panelRef.current?.contains(target) || target.closest('[data-film], .map-bubble, .dialog-backdrop')) return;
      onCloseRef.current();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  return (
    <>
      <div className="panel-backdrop" onClick={onClose} />
      <aside ref={panelRef} className="panel" aria-labelledby="panel-title" style={cssVars({'--scene': scene.color})}>
        <div className="panel-nav">
          <div className="panel-steps">
            <button
              type="button"
              className="round"
              onClick={onPrevious}
              disabled={!hasPrevious}
              aria-label="Previous film"
            >
              ‹
            </button>
            <button type="button" className="round" onClick={onNext} disabled={!hasNext} aria-label="Next film">
              ›
            </button>
          </div>
          <button ref={closeRef} type="button" className="round" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="panel-head">
          <div className="panel-cover">
            {tmdb?.poster ? (
              <img src={poster(tmdb.poster, 'w342')!} alt={`Poster of ${film.title}`} />
            ) : (
              <span className="sleeve-blank">{film.title}</span>
            )}
          </div>
          <div className="panel-heading">
            <div className="panel-meta">
              <span>{formatDate(film.date)}</span>
              {film.runtime ? <span>{formatRuntime(film.runtime)}</span> : null}
            </div>
            <h2 id="panel-title">{film.title}</h2>
            {film.originalTitle && <p className="panel-original">{film.originalTitle}</p>}
            <p className="panel-artist">
              {film.directors.map((name, index) => (
                <Fragment key={name}>
                  {index > 0 && ', '}
                  <button
                    type="button"
                    className="director-link"
                    aria-pressed={directorName === name}
                    title={`${name}'s films`}
                    onClick={() => openDirector(name)}
                  >
                    {name}
                  </button>
                </Fragment>
              ))}
            </p>
            {tmdb && letterboxd && <LetterboxdAverage tmdbId={tmdb.id} answer={letterboxd} />}
          </div>
        </div>

        <div className="panel-tags">
          {film.country && (
            <button
              type="button"
              className="country-tag"
              aria-pressed={countryActive}
              title={countryActive ? 'Show every country' : `Show only ${countryName(film.country)}`}
              onClick={onFilterCountry}
            >
              {flag(film.country)} {countryName(film.country)}
            </button>
          )}
          <button
            type="button"
            className="scene-tag"
            aria-pressed={sceneActive}
            title={sceneActive ? 'Show every scene' : `Show only ${scene.label}`}
            onClick={onFilterScene}
          >
            {scene.label}
          </button>
        </div>

        {film.note && <p className="panel-note">{film.note}</p>}

        {letterboxd?.summary && (
          <div className="panel-summary">
            {letterboxd.tagline && <p className="panel-tagline">{letterboxd.tagline}</p>}
            <p>{letterboxd.summary}</p>
          </div>
        )}

        {log && <LogBox log={log} />}
        {log === null && <p className="panel-unseen">Not in your Letterboxd films yet.</p>}

        {film.personal && (
          <div className="panel-personal">
            <p>
              {log
                ? 'One of your Letterboxd films: it is on your timeline only, in this browser.'
                : 'Picked for you from TMDB recommendations: it is not on the timeline yet.'}
            </p>
            {promotionText && promotionText !== 'busy' ? (
              <p className="field-hint">{promotionText}</p>
            ) : (
              <button type="button" className="go" disabled={promotionText === 'busy'} onClick={() => void promote()}>
                {promotionText === 'busy'
                  ? 'Adding…'
                  : owner
                    ? 'Add it to the timeline'
                    : 'Suggest it for the timeline'}
              </button>
            )}
          </div>
        )}

        {(still || tmdb?.trailer) && (
          <div className="trailer">
            {tmdb?.trailer && playing === tmdb.trailer ? (
              <iframe
                key={tmdb.trailer}
                title={`Trailer of ${film.title}`}
                src={`https://www.youtube-nocookie.com/embed/${tmdb.trailer}?autoplay=1&rel=0`}
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            ) : (
              <button
                type="button"
                className="trailer-still"
                disabled={!tmdb?.trailer}
                onClick={() => setPlaying(tmdb?.trailer ?? null)}
                aria-label={tmdb?.trailer ? `Play the trailer of ${film.title}` : undefined}
              >
                {still && <img src={still} alt="" loading="lazy" />}
                {tmdb?.trailer && (
                  <span className="trailer-play">
                    <span aria-hidden="true">▶</span> Trailer
                  </span>
                )}
              </button>
            )}
          </div>
        )}

        {tmdb && (
          <p className="film-links">
            <a
              className="letterboxd-link"
              href={`https://letterboxd.com/tmdb/${tmdb.id}/`}
              target="_blank"
              rel="noreferrer"
            >
              <span className="lb-dots" aria-hidden="true" />
              Letterboxd
            </a>
            {tmdb.imdbId && (
              // Stremio knows films by their IMDb id; this opens the film's streams in the app.
              <a
                className="stremio-link"
                href={`stremio:///detail/movie/${tmdb.imdbId}/${tmdb.imdbId}`}
                title="Open in the Stremio app"
              >
                <span className="stremio-mark" aria-hidden="true" />
                Stremio
              </a>
            )}
            <a href={`https://www.themoviedb.org/movie/${tmdb.id}`} target="_blank" rel="noreferrer">
              TMDB
            </a>
            {tmdb.imdbId && (
              <a href={`https://www.imdb.com/title/${tmdb.imdbId}/`} target="_blank" rel="noreferrer">
                IMDb
              </a>
            )}
          </p>
        )}

        {credits && credits.cast.length > 0 && (
          <section className="explore panel-cast" aria-label="Cast">
            <h3>Cast</h3>
            <ul>
              {credits.cast.map(member => (
                <li key={member.id}>
                  <a href={`https://www.themoviedb.org/person/${member.id}`} target="_blank" rel="noreferrer">
                    {member.profile ? (
                      <img src={profile(member.profile)!} alt="" loading="lazy" />
                    ) : (
                      <span className="cast-blank" aria-hidden="true">
                        {member.name.charAt(0)}
                      </span>
                    )}
                    <span className="cast-text">
                      <span className="cast-name">{member.name}</span>
                      {member.character && <span className="cast-role">{member.character}</span>}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div ref={directorRef}>
          {directorName && (
            <DirectorSection
              key={directorName}
              name={directorName}
              personId={directorId}
              allFilms={allFilms}
              logs={logs}
              owner={owner}
              lit={litSource === `director:${directorName}`}
              onJump={onJump}
              onSuggest={onSuggest}
              onLight={ids => onLight(ids, `director:${directorName}`)}
            />
          )}
        </div>

        {tmdb && (
          <ExploreSection
            key={film.id}
            film={film}
            allFilms={allFilms}
            owner={owner}
            lit={litSource === 'related'}
            onJump={onJump}
            onSuggest={onSuggest}
            onLight={ids => onLight(ids, 'related')}
          />
        )}
        <p className="panel-keys">
          <kbd>←</kbd> <kbd>→</kbd> previous and next film, <kbd>Esc</kbd> to close
        </p>
      </aside>
    </>
  );
}
