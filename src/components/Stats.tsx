import {useMemo, type ReactNode} from 'react';
import {countryName, flag} from '../countries';
import {poster, type PosterSize} from '../images';
import {normalize, type LogsByFilm} from '../logs';
import {SCENES} from '../scenes';
import {cssVars} from '../style';
import type {Film, SceneKey} from '../types';

interface StatsProps {
  /** The visitor's films, each with its Letterboxd log: on the timeline or their own. */
  films: Film[];
  logs: LogsByFilm;
  /** How many films the timeline holds. */
  landmarkCount: number;
  onSelect: (id: string) => void;
}

interface Bar {
  key: string;
  label: ReactNode;
  count: number;
  title: string;
  color?: string;
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TOP = 6;
/** Liked films shown, the latest logged first. */
const LIKED_SHOWN = 12;
const DAY = 24 * 60 * 60 * 1000;

/** The day a year before this visit, "YYYY-MM-DD". */
const YEAR_AGO = new Date(Date.now() - 365 * DAY).toISOString().slice(0, 10);

function dayAfter(day: string) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + DAY).toISOString().slice(0, 10);
}

function formatDay(day: string) {
  return new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'});
}

/** "2026-10" is "October 2026". */
function formatMonth(month: string) {
  return new Date(`${month}-01T12:00:00`).toLocaleDateString('en-GB', {month: 'long', year: 'numeric'});
}

function percent(part: number, whole: number) {
  return whole ? Math.round((part / whole) * 100) : 0;
}

/** The `count` biggest groups, biggest first. */
function top<T>(counts: Map<string, {item: T; count: number}>, count: number) {
  return [...counts.entries()].sort((first, second) => second[1].count - first[1].count).slice(0, count);
}

function Bars({bars}: {bars: Bar[]}) {
  const most = Math.max(1, ...bars.map(bar => bar.count));
  return (
    <ul className="stats-bars">
      {bars.map(bar => (
        <li key={bar.key} title={bar.title}>
          <span className="stats-name">{bar.label}</span>
          <span className="stats-track">
            <span
              className="stats-fill"
              style={cssVars(bar.color ? {'--bar': bar.color} : {}, {width: `${(bar.count / most) * 100}%`})}
            />
          </span>
          <span className="stats-count">{bar.count}</span>
        </li>
      ))}
    </ul>
  );
}

function Tile({value, label, detail}: {value: ReactNode; label: string; detail: ReactNode}) {
  return (
    <div className="stats-tile">
      <div className="stats-value">{value}</div>
      <div className="stats-label">{label}</div>
      <div className="stats-detail">{detail}</div>
    </div>
  );
}

/** Fun facts about the visitor's films: how much, when, how old, by whom and from where. */
export function Stats({films, logs, landmarkCount, onSelect}: StatsProps) {
  const stats = useMemo(() => {
    const watched: Film[] = [];
    const entries: {day: string; film: Film}[] = [];
    for (const film of films) {
      const log = logs.get(film.id);
      if (!log?.watched) continue;
      watched.push(film);
      for (const day of log.dates) if (/^\d{4}-\d{2}-\d{2}$/.test(day)) entries.push({day, film});
    }
    entries.sort((first, second) => first.day.localeCompare(second.day));

    // The diary: how much, which days, how long in a row.
    const minutes = entries.reduce((sum, entry) => sum + (entry.film.runtime ?? 0), 0);
    const loggedFilms = [...new Map(entries.map(entry => [entry.film.id, entry.film])).values()];
    const weekdays = WEEKDAYS.map(() => 0);
    for (const {day} of entries) weekdays[(new Date(`${day}T12:00:00`).getDay() + 6) % 7] += 1;
    let streak = {length: 0, end: ''};
    let run = 0;
    let previous: string | null = null;
    for (const day of new Set(entries.map(entry => entry.day))) {
      run = previous && dayAfter(previous) === day ? run + 1 : 1;
      if (run > streak.length) streak = {length: run, end: day};
      previous = day;
    }
    const ages = entries.map(entry => Number(entry.day.slice(0, 4)) - entry.film.year);
    const timed = loggedFilms.filter(film => film.runtime);
    const byRuntime = [...timed].sort((first, second) => (second.runtime ?? 0) - (first.runtime ?? 0));

    // Every film seen: by decade, director, country and scene.
    const decades = new Map<string, {item: number; count: number}>();
    const directors = new Map<string, {item: string; count: number}>();
    const countries = new Map<string, {item: string; count: number}>();
    const scenes = new Map<string, {item: SceneKey; count: number}>();
    const add = <T,>(groups: Map<string, {item: T; count: number}>, key: string, item: T) =>
      groups.set(key, {item, count: (groups.get(key)?.count ?? 0) + 1});
    for (const film of watched) {
      const decade = film.year - (film.year % 10);
      add(decades, String(decade), decade);
      // "Kore-eda" and "Koreeda" are the same director, as in the Directors view.
      for (const name of film.directors) add(directors, normalize(name).replace(/ /g, ''), name);
      if (film.country) add(countries, film.country, film.country);
      add(scenes, film.scene, film.scene);
    }
    const oldest = [...watched].sort((first, second) => first.date.localeCompare(second.date))[0];
    const [topDirector] = top(directors, 1);
    const directorKey = (name: string) => normalize(name).replace(/ /g, '');
    const topDirectorFilms = topDirector
      ? watched
          .filter(film => film.directors.some(name => directorKey(name) === topDirector[0]))
          .sort((first, second) => first.date.localeCompare(second.date))
      : [];

    // The last 12 months of the diary, and its busiest month.
    const recent = entries.filter(entry => entry.day > YEAR_AGO);
    const months = new Map<string, {item: string; count: number}>();
    for (const {day} of recent) add(months, day.slice(0, 7), day.slice(0, 7));
    const [busiestMonth] = top(months, 1);

    // What the visitor loved: their four favorites, and the films they liked, the latest logged first.
    const lastDay = (film: Film) => logs.get(film.id)?.dates[0] ?? '';
    const favorites = watched.filter(film => logs.get(film.id)?.favorite);
    const likedFilms = watched
      .filter(film => logs.get(film.id)?.liked && !logs.get(film.id)?.favorite)
      .sort((first, second) => lastDay(second).localeCompare(lastDay(first)));

    return {
      watched,
      entries,
      minutes,
      loggedFilms,
      weekdays,
      streak,
      averageAge: ages.length ? ages.reduce((sum, age) => sum + age, 0) / ages.length : 0,
      fresh: ages.filter(age => age <= 1).length,
      longest: byRuntime[0],
      shortest: byRuntime[byRuntime.length - 1],
      decades: [...decades.values()].sort((first, second) => first.item - second.item),
      directors: top(directors, TOP),
      countries: top(countries, TOP),
      countryCount: countries.size,
      scenes: top(scenes, 8),
      oldest,
      topDirectorFilms,
      recent,
      busiestMonth: busiestMonth?.[1],
      favorites,
      likedFilms,
      liked: watched.filter(film => logs.get(film.id)?.liked).length,
      landmarks: watched.filter(film => !film.personal).length,
    };
  }, [films, logs]);

  if (stats.watched.length === 0) {
    return (
      <div className="stats-board">
        <p className="view-empty">Log a few films on Letterboxd, and your stats show up here.</p>
      </div>
    );
  }

  const {entries, weekdays, streak} = stats;
  const busiest = weekdays.indexOf(Math.max(...weekdays));
  const mostWeekday = Math.max(1, ...weekdays);
  const hours = Math.round(stats.minutes / 60);
  const rewatches = entries.length - stats.loggedFilms.length;
  const filmLink = (film: Film | undefined) =>
    film ? (
      // data-film: the open panel takes it for a film to open, not a click outside that closes it.
      <button type="button" className="stats-film" data-film={film.id} onClick={() => onSelect(film.id)}>
        {film.title}
      </button>
    ) : null;
  const posterOf = (film: Film, caption: string, size: PosterSize = 'w92') => (
    <button
      type="button"
      className="stats-poster"
      data-film={film.id}
      title={caption}
      aria-label={caption}
      onClick={() => onSelect(film.id)}
    >
      {film.tmdb?.poster ? (
        <img src={poster(film.tmdb.poster, size)!} alt="" loading="lazy" decoding="async" />
      ) : (
        <span>{film.title}</span>
      )}
    </button>
  );
  const titled = (film: Film) => `${film.title} (${film.year})`;

  return (
    <div className="stats-board">
      <div className="stats-tiles">
        <Tile
          value={entries.length}
          label="Films logged"
          detail={entries[0] ? `since ${formatDay(entries[0].day)}` : 'no diary yet'}
        />
        <Tile
          value={`${hours} h`}
          label="In the dark"
          detail={`${(stats.minutes / 60 / 24).toFixed(1)} days nonstop`}
        />
        <Tile
          value={`${streak.length} ${streak.length === 1 ? 'day' : 'days'}`}
          label="Longest streak"
          detail={streak.end ? `in a row, up to ${formatDay(streak.end)}` : 'no diary yet'}
        />
        <Tile
          value={`${percent(stats.liked, stats.watched.length)}%`}
          label="Liked"
          detail={`${stats.liked} of the ${stats.watched.length} films you have seen`}
        />
        <Tile
          value={`${percent(stats.landmarks, landmarkCount)}%`}
          label="Of the timeline"
          detail={`${stats.landmarks} of its ${landmarkCount} films seen`}
        />
        <Tile
          value={rewatches}
          label={rewatches === 1 ? 'Rewatch' : 'Rewatches'}
          detail={rewatches ? 'films you logged once more' : 'every film once, so far'}
        />
      </div>

      {stats.recent.length > 0 && (
        <section className="stats-card stats-wide">
          <h3>Your last 12 months</h3>
          <p>
            {stats.recent.length} films
            {stats.busiestMonth &&
              `, the most in ${formatMonth(stats.busiestMonth.item)} (${stats.busiestMonth.count})`}
            . Oldest log on the left.
          </p>
          <div className="stats-wall">
            {stats.recent.map(({day, film}) => (
              <span key={`${day}:${film.id}`}>{posterOf(film, `${titled(film)}, logged on ${formatDay(day)}`)}</span>
            ))}
          </div>
        </section>
      )}

      {(stats.favorites.length > 0 || stats.likedFilms.length > 0) && (
        <section className="stats-card stats-wide">
          <h3>What you loved</h3>
          <p>
            {stats.favorites.length > 0 && `Your ${stats.favorites.length === 1 ? 'favorite' : 'favorites'}, then `}
            {stats.likedFilms.length > 0
              ? `the ${Math.min(LIKED_SHOWN, stats.likedFilms.length)} films you liked most lately.`
              : 'no liked film yet.'}
          </p>
          <div className="stats-loved">
            {stats.favorites.map(film => (
              <span key={film.id} className="is-favorite">
                {posterOf(film, `${titled(film)}: one of your four favorites`, 'w185')}
              </span>
            ))}
            {stats.likedFilms.slice(0, LIKED_SHOWN).map(film => (
              <span key={film.id}>{posterOf(film, `${titled(film)}: liked`)}</span>
            ))}
          </div>
        </section>
      )}

      {entries.length > 0 && (
        <section className="stats-card">
          <h3>Film night</h3>
          <p>
            {WEEKDAYS[busiest]}s are your film night: {weekdays[busiest]} of your {entries.length} films.
          </p>
          <ul className="stats-columns">
            {weekdays.map((count, index) => (
              <li
                key={WEEKDAYS[index]}
                className={index === busiest ? 'is-top' : undefined}
                title={`${WEEKDAYS[index]}: ${count} ${count === 1 ? 'film' : 'films'}`}
              >
                {index === busiest && <b>{count}</b>}
                <span className="stats-column-area">
                  <span className="stats-column" style={{height: `${(count / mostWeekday) * 100}%`}} />
                </span>
                <small>{WEEKDAYS[index].slice(0, 3)}</small>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="stats-card">
        <h3>Time machine</h3>
        {stats.oldest && (
          <span className="stats-aside">
            {posterOf(stats.oldest, `${titled(stats.oldest)}: the oldest you have seen`)}
          </span>
        )}
        <p>
          {entries.length > 0 && (
            <>
              A film was {Math.round(stats.averageAge)} years old, on average, when you watched it, and{' '}
              {percent(stats.fresh, entries.length)}% were new releases.{' '}
            </>
          )}
          The oldest you have seen: {filmLink(stats.oldest)} ({stats.oldest?.year}).
        </p>
        <Bars
          bars={stats.decades.map(({item, count}) => ({
            key: String(item),
            label: `${item}s`,
            count,
            title: `${count} ${count === 1 ? 'film' : 'films'} from the ${item}s`,
          }))}
        />
      </section>

      <section className="stats-card">
        <h3>Your directors</h3>
        <p>
          You have seen {stats.directors[0]?.[1].count} films by {stats.directors[0]?.[1].item}, more than by anyone
          else.
        </p>
        <Bars
          bars={stats.directors.map(([key, {item, count}]) => ({
            key,
            label: item,
            count,
            title: `${count} ${count === 1 ? 'film' : 'films'} by ${item}`,
          }))}
        />
        {stats.topDirectorFilms.length > 1 && (
          <div className="stats-strip">
            {stats.topDirectorFilms.map(film => (
              <span key={film.id}>{posterOf(film, titled(film))}</span>
            ))}
          </div>
        )}
      </section>

      <section className="stats-card">
        <h3>Around the world</h3>
        <p>
          Films from {stats.countryCount} {stats.countryCount === 1 ? 'country' : 'countries'}, most of them from{' '}
          {countryName(stats.countries[0]?.[1].item ?? '')}.
        </p>
        <Bars
          bars={stats.countries.map(([key, {item, count}]) => ({
            key,
            label: (
              <>
                <span aria-hidden="true">{flag(item)}</span> {countryName(item)}
              </>
            ),
            count,
            title: `${count} ${count === 1 ? 'film' : 'films'} from ${countryName(item)}`,
          }))}
        />
      </section>

      <section className="stats-card">
        <h3>Your scenes</h3>
        <p>The kinds of films you see most, in the timeline's colors.</p>
        <Bars
          bars={stats.scenes.map(([key, {item, count}]) => ({
            key,
            label: SCENES[item].label,
            count,
            title: `${count} ${count === 1 ? 'film' : 'films'}: ${SCENES[item].label}`,
            color: SCENES[item].color,
          }))}
        />
      </section>

      {stats.longest && stats.shortest && stats.longest !== stats.shortest && (
        <section className="stats-card">
          <h3>Longest sit</h3>
          <p>Your longest and your quickest logged film.</p>
          <div className="stats-pair">
            {[
              {film: stats.longest, label: 'Longest'},
              {film: stats.shortest, label: 'Quickest'},
            ].map(({film, label}) => (
              <figure key={label}>
                {posterOf(film, `${titled(film)}, ${film.runtime} minutes`, 'w185')}
                <figcaption>
                  <b>{label}</b> {filmLink(film)}, {film.runtime} min
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
