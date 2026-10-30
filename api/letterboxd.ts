import {clientIp, handle, HttpError, json} from './_lib/http.js';
import {readFeed, readFilmPage, USERNAME} from './_lib/letterboxd.js';
import {rateLimit} from './_lib/store.js';

/**
 * GET /api/letterboxd?user=: the member's latest diary entries, read from their public RSS feed, each with the
 * film's TMDB id. The feed has no CORS headers, so the page reads it through here. Cached for 10 minutes.
 *
 * GET /api/letterboxd?film=<TMDB id>: the film's Letterboxd rating, synopsis and tagline, from its page. Cached for a
 * day. It shares this function with the feed: the Hobby plan allows 12 functions per deployment.
 */
export function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams;
    if (params.has('film')) {
      const tmdbId = Number(params.get('film'));
      if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw new HttpError(400, 'Give a TMDB film id');
      await rateLimit(`letterboxd-film:${clientIp(request)}`, 600, 3600);
      const found = await readFilmPage(tmdbId);
      return json(found ?? {rating: null, count: null, url: null, summary: null, tagline: null}, {
        headers: {'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800'},
      });
    }
    const user = (params.get('user') ?? '').trim();
    if (!USERNAME.test(user)) throw new HttpError(400, 'That is not a Letterboxd username');
    await rateLimit(`letterboxd:${clientIp(request)}`, 60, 3600);
    return json(await readFeed(user), {
      headers: {'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600'},
    });
  });
}
