import {clientIp, handle, HttpError, json} from './_lib/http.js';
import {rateLimit} from './_lib/store.js';
import {directedBy, movieCredits, relatedMovies} from './_lib/tmdb.js';

const WEEK = 'public, s-maxage=604800, stale-while-revalidate=86400';

/**
 * Film facts from TMDB, cached a week. They share one function: the Hobby plan allows 12 per deployment.
 * - GET /api/related?id=: the films TMDB recommends next to this one, best first.
 * - GET /api/related?id=&credits=1: the film's cast and directors.
 * - GET /api/related?person=: the films a person directed, oldest first.
 */
export function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams;
    await rateLimit(`related:${clientIp(request)}`, 300, 3600);
    if (params.has('person')) {
      const {name, films} = await directedBy(Number(params.get('person')));
      const list = films.map(({tmdbId, title, year, poster}) => ({tmdbId, title, year, poster}));
      return json({name, films: list}, {headers: {'Cache-Control': WEEK}});
    }
    const id = Number(params.get('id'));
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Give a TMDB film id');
    if (params.has('credits')) return json(await movieCredits(id), {headers: {'Cache-Control': WEEK}});
    const films = (await relatedMovies(id)).map(({tmdbId, title, year, poster}) => ({tmdbId, title, year, poster}));
    return json({films}, {headers: {'Cache-Control': WEEK}});
  });
}
