import {normalize} from './logs';
import type {Film} from './types';

/** "Kore-eda" and "Koreeda" are the same director, as in the Directors view. */
function directorKey(name: string) {
  return normalize(name).replace(/ /g, '');
}

export function sameDirector(first: string, second: string) {
  return directorKey(first) === directorKey(second);
}

/** The films by this director, oldest first. */
export function filmsBy(name: string, films: Film[]) {
  return films
    .filter(film => film.directors.some(other => sameDirector(other, name)))
    .sort((first, second) => first.date.localeCompare(second.date));
}
