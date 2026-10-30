import {useEffect, useMemo, useState} from 'react';
import {fetchDirectedBy, type RelatedFilm} from '../api';
import {poster} from '../images';
import {filmsBy} from '../directors';
import {starText, type LogsByFilm} from '../logs';
import type {Film} from '../types';

interface DirectorSectionProps {
  name: string;
  /** The director's TMDB person id, from the film's credits: null until they arrive. */
  personId: number | null;
  allFilms: Film[];
  logs: LogsByFilm | null;
  /** The site owner adds films directly; visitors suggest them. */
  owner: boolean;
  lit: boolean;
  onJump: (id: string) => void;
  onSuggest: (pick: RelatedFilm) => void;
  onLight: (ids: ReadonlySet<string> | null) => void;
}

const MISSING_SHOWN = 12;
// Answers stay for the visit, so going back to a director shows their films at once.
const filmographies = new Map<number, {name: string; films: RelatedFilm[]}>();

/**
 * A director's films: those on the timeline, with what the visitor thought of them, and the others TMDB knows,
 * to suggest (or add, for the owner).
 */
export function DirectorSection({
  name,
  personId,
  allFilms,
  logs,
  owner,
  lit,
  onJump,
  onSuggest,
  onLight,
}: DirectorSectionProps) {
  const [answer, setAnswer] = useState<{name: string; films: RelatedFilm[]} | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (personId === null || filmographies.has(personId)) return;
    let cancelled = false;
    const load = async () => {
      try {
        const found = await fetchDirectedBy(personId);
        filmographies.set(personId, found);
        if (!cancelled) setAnswer(found);
      } catch (problem) {
        if (!cancelled) setError(problem instanceof Error ? problem.message : String(problem));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [personId]);

  const filmography = (personId !== null ? filmographies.get(personId) : undefined) ?? answer;
  const onTimeline = useMemo(() => filmsBy(name, allFilms), [name, allFilms]);
  const missing = useMemo(() => {
    const taken = new Set(allFilms.map(film => film.tmdb?.id));
    return (filmography?.films ?? []).filter(film => !taken.has(film.tmdbId));
  }, [filmography, allFilms]);
  const seen = logs ? onTimeline.filter(film => logs.get(film.id)?.watched).length : null;

  return (
    <section className="explore director-section" aria-label={`Films by ${name}`}>
      <h3>Films by {filmography?.name ?? name}</h3>
      <p className="field-hint">
        {onTimeline.length} on the timeline{seen !== null ? `, ${seen} seen` : ''}
        {filmography ? `, ${filmography.films.length} in all` : ''}.
      </p>
      {onTimeline.length > 0 && (
        <button
          type="button"
          className="toggle light-up"
          aria-pressed={lit}
          onClick={() => onLight(lit ? null : new Set(onTimeline.map(film => film.id)))}
        >
          {lit
            ? 'Turn the lights back on'
            : `Light up their ${onTimeline.length} ${onTimeline.length === 1 ? 'film' : 'films'}`}
        </button>
      )}
      <ul className="explore-list">
        {onTimeline.map(film => {
          const log = logs?.get(film.id);
          const mark = log?.watched ? ` · ${log.rating ? starText(log.rating) : '✓'}${log.liked ? ' ♥' : ''}` : '';
          return (
            <li key={film.id}>
              <button type="button" className="explore-item" onClick={() => onJump(film.id)}>
                {film.tmdb?.poster ? (
                  <img src={poster(film.tmdb.poster, 'w92')!} alt="" />
                ) : (
                  <span className="result-blank" />
                )}
                <span className="result-text">
                  <span className="result-title">{film.title}</span>
                  <span className="result-meta">
                    {film.year}
                    {mark}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p className="field-hint">{error}</p>}
      {personId !== null && !filmography && !error && <p className="field-hint">Finding their other films…</p>}
      {missing.length > 0 && (
        <div>
          <p className="explore-label">Not on the timeline yet</p>
          <ul className="explore-list">
            {(showAll ? missing : missing.slice(0, MISSING_SHOWN)).map(item => (
              <li key={item.tmdbId} className="explore-item is-missing">
                {item.poster ? <img src={poster(item.poster, 'w92')!} alt="" /> : <span className="result-blank" />}
                <span className="result-text">
                  <span className="result-title">{item.title}</span>
                  <span className="result-meta">{item.year ?? ''}</span>
                </span>
                <button type="button" className="text-button" onClick={() => onSuggest(item)}>
                  {owner ? 'Add' : 'Suggest'}
                </button>
              </li>
            ))}
          </ul>
          {missing.length > MISSING_SHOWN && (
            <button type="button" className="text-button" onClick={() => setShowAll(value => !value)}>
              {showAll ? 'Show fewer' : `Show all ${missing.length}`}
            </button>
          )}
        </div>
      )}
      {personId !== null && (
        <p className="explore-credit">
          Filmography from{' '}
          <a href={`https://www.themoviedb.org/person/${personId}`} target="_blank" rel="noreferrer">
            TMDB
          </a>
        </p>
      )}
    </section>
  );
}
