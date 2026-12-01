import {memo} from 'react';
import {poster} from '../images';
import {starText, type FilmLog} from '../logs';
import {SCENES} from '../scenes';
import {cssVars} from '../style';
import type {Film} from '../types';

interface FilmCardProps {
  film: Film;
  log: FilmLog | undefined;
  selected: boolean;
  dimmed: boolean;
  onSelect: (id: string) => void;
  /** For a film to watch next: why it is suggested, in place of the director. */
  reason?: {text: string; detail: string};
  /** In My reel's diary: the day it was logged ("YYYY-MM-DD"), shown before the director. */
  day?: string;
}

const SHORT_DAY = new Intl.DateTimeFormat('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});
const LONG_DAY = new Intl.DateTimeFormat('en-GB', {dateStyle: 'full'});
// Midday, so the day stays the same in every time zone.
const dateOf = (day: string) => new Date(`${day}T12:00:00`);

function logTitle(log: FilmLog) {
  const parts = [log.favorite ? 'One of your four favorites' : 'You have seen it'];
  if (log.rating) parts.push(`rated ${starText(log.rating)}`);
  if (log.liked) parts.push('liked');
  return parts.join(', ');
}

export const FilmCard = memo(function FilmCard({film, log, selected, dimmed, onSelect, reason, day}: FilmCardProps) {
  const path = film.tmdb?.poster;
  // A suggested film that is not in the visitor's Letterboxd films (not even on the watchlist) is a new pick.
  const isNewPick = Boolean(reason) && !log;
  return (
    <button
      type="button"
      className={`card${selected ? ' is-selected' : ''}${dimmed ? ' is-dimmed' : ''}${film.personal ? ' is-personal' : ''}${isNewPick ? ' is-pick' : ''}`}
      data-film={film.id}
      style={cssVars({'--scene': SCENES[film.scene].color})}
      onClick={() => onSelect(film.id)}
      aria-label={`${film.title}, ${film.directors.join(' and ')}, ${film.year}`}
    >
      <span className="card-art">
        <span className="strip" aria-hidden="true" />
        <span className="sleeve">
          {path ? (
            <img
              src={poster(path, 'w342')!}
              srcSet={`${poster(path, 'w185')} 185w, ${poster(path, 'w342')} 342w, ${poster(path, 'w500')} 500w`}
              sizes="(max-width: 640px) 150px, 240px"
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          ) : (
            <span className="sleeve-blank">{film.title}</span>
          )}
          {log?.watchlist && <span className="ribbon" title="On your watchlist" />}
          {isNewPick && <span className="pick-tag">For you</span>}
        </span>
        {log?.watched && (
          <span className={`seen${log.favorite ? ' is-favorite' : ''}`} title={logTitle(log)}>
            {log.rating ? starText(log.rating) : '✓'}
            {log.liked && <b>♥</b>}
          </span>
        )}
      </span>
      <span className="card-title">{film.title}</span>
      {reason ? (
        <span className="card-artist card-reason" title={reason.detail}>
          {reason.text}
        </span>
      ) : (
        <span className="card-artist">
          {day && (
            <span className="card-day" title={`Logged on ${LONG_DAY.format(dateOf(day))}`}>
              {SHORT_DAY.format(dateOf(day))} ·{' '}
            </span>
          )}
          {film.directors.join(', ')}
        </span>
      )}
    </button>
  );
});
