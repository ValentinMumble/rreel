import {clientIp, handle, HttpError, json, readJson} from './_lib/http.js';
import {readFeed, readFilmPage, USERNAME} from './_lib/letterboxd.js';
import {isOwner} from './_lib/owner.js';
import {OWNER_LETTERBOXD, rateLimit, redis} from './_lib/store.js';

/** The owner's export as their browser reads it (src/letterboxd.ts): the server keeps it as it comes. */
interface OwnerLetterboxd {
  username: string | null;
  archive: {films: unknown[]; exportedAt: string} | null;
}

/**
 * GET /api/letterboxd?user=: the member's latest diary entries, read from their public RSS feed, each with the
 * film's TMDB id. The feed has no CORS headers, so the page reads it through here. Cached for 10 minutes.
 *
 * GET /api/letterboxd?film=<TMDB id>: the film's Letterboxd rating, synopsis and tagline, from its page. Cached for a
 * day. It shares this function with the feed: the Hobby plan allows 12 functions per deployment.
 *
 * GET /api/letterboxd?archive=1, owner only: the owner's latest Letterboxd export, as saved by POST.
 */
export function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams;
    if (params.has('archive')) {
      if (!isOwner(request)) throw new HttpError(403, 'Only the site owner keeps an export here');
      const saved = await redis().get<OwnerLetterboxd>(OWNER_LETTERBOXD);
      return json(saved ?? {username: null, archive: null});
    }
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

/**
 * POST /api/letterboxd { username, archive }, owner only: keeps the owner's Letterboxd export (the films read from
 * the ZIP in their browser), so each of their browsers takes the latest one.
 */
export function POST(request: Request) {
  return handle(async () => {
    if (!isOwner(request)) throw new HttpError(403, 'Only the site owner keeps an export here');
    const body = await readJson(request);
    const archive = body.archive as {films?: unknown; exportedAt?: unknown} | null;
    if (!archive || !Array.isArray(archive.films) || typeof archive.exportedAt !== 'string') {
      throw new HttpError(400, 'Give the export as {archive: {films, exportedAt}}');
    }
    if (archive.films.length > 50000) throw new HttpError(400, 'That export is too big');
    const username = typeof body.username === 'string' && USERNAME.test(body.username) ? body.username : null;
    const saved: OwnerLetterboxd = {username, archive: {films: archive.films, exportedAt: archive.exportedAt}};
    await redis().set(OWNER_LETTERBOXD, saved);
    return json({saved: true, exportedAt: archive.exportedAt});
  });
}
