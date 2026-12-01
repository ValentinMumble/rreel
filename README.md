# 🎞️ Rreel

https://rreel.vumble.dev

A horizontal timeline of landmark films, from Georges Méliès's _A Trip to the Moon_ (1902) to today: the movie
twin of [Retrospin](https://retrospin.vumble.dev). Scroll, drag or use the arrow keys to travel through the years.
The posters turn as they pass, Cover Flow style. Click a poster to read a short note about the film, watch its
trailer and explore the films around it.

You can filter by scene, by country (both behind the Filters button) and by name, and, once you connect Letterboxd, see which films you have seen,
rated, liked or put on your watchlist.

![The timeline in the mid-1960s, with Pierrot le Fou marked as seen on Letterboxd](docs/screenshots/timeline.png)

| A film's panel                                                                                                                     | On a phone                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| ![Pierrot le Fou's panel: its note, the day it was logged on Letterboxd, the trailer and related films](docs/screenshots/film.png) | <img src="docs/screenshots/phone.png" alt="The timeline in 1960 on a phone" width="200"> |

Three more views show the same films (with the same filters) another way:

- **Directors**: one row per director with two films or more, their posters placed by year, so careers and
  generations show at a glance. Sorted by first film or by number of films.
- **Map**: one bubble per country, sized by its number of films and colored by its main scene, for all time or
  decade by decade (Play steps through them). A country lists its films and can filter the timeline.
- **River**: films per scene over time, as a stream under the eras. A click on a band shows that scene on the
  timeline, around that year.

| Directors                                                                                                                    | Map                                                                                                    | River                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| ![Directors sorted by number of films, from Hitchcock and Kurosawa to Spielberg and Cameron](docs/screenshots/directors.png) | ![The map: one bubble per country, the United States and Europe the largest](docs/screenshots/map.png) | ![The river: films per scene from 1900 to today, under the eras](docs/screenshots/river.png) |

Once Letterboxd is connected, **My reel** is a timeline of the visitor's own films instead: the films they logged,
month by month, each with the day it was logged (after their favorite, liked and best rated films from before they kept a diary), then today, then
what to watch next. Up next mixes their watchlist with 40 new picks, best match first, each with the film it comes
from ("Because of Trainspotting"). A pick comes from TMDB's recommendations after the 30 films that say most about
the visitor's taste: favorites, likes, high ratings and the films logged lately. A film recommended after several of
them ranks first, films on the timeline count a third more, and each pick after the first from the same film counts
30% less, so the picks do not all come from one film. Watchlist films the recommendations lead to move up too. The
recommendations are kept a week in the browser. Up next can also be sorted by Letterboxd rating, by best of both
(the average of a film's places in the best match and the rating orders) or by release date, oldest or newest first,
decade by decade. Each card shows its Letterboxd rating once the browser has read it.

Its **Stats** switch shows fun facts about the visitor's films: films logged, hours watched, the longest streak of
days in a row, their film night (the weekday they log most), how old a film was when they watched it, and their top
decades, directors, countries and scenes.

## Letterboxd

Letterboxd has no open API: access is by application only, and Letterboxd does not grant it to personal projects.
So Rreel reads the two public sources Letterboxd points members to:

- **The export file** (on Letterboxd: Settings, Data, Export your data). It holds the whole history: watched
  films, diary, ratings, likes, watchlist and the four favorite films. The page reads the ZIP (or the folder,
  since Safari unzips downloads) in the browser. Nothing is uploaded.
- **The profile's RSS feed**, which holds the latest 50 diary entries, each with the film's TMDB id. The feed has
  no CORS headers, so the page reads it through `GET /api/letterboxd?user=`. It refreshes on each visit, so films
  logged after the export show up too.

A film's panel lists its cast (from TMDB), and its director's name is a link: a click lights up their films on
the timeline and lists them in the panel, with what the visitor thought of each, then their other films from TMDB
to suggest (or add, for the owner). Cast and filmography come through `GET /api/related?id=&credits=1` and
`?person=`.

A film's panel also shows its Letterboxd rating (the average of all members' ratings, out of 5), its synopsis and
its tagline. They come from the film's public page, which `letterboxd.com/tmdb/<TMDB id>/` leads to, read through
`GET /api/letterboxd?film=` and cached for a day.

The owner's export is also kept on the server (Redis `retroreel:owner-letterboxd`, owner only): a browser in owner
mode sends up an export newer than the server's (`POST /api/letterboxd`), and takes a newer one from there
(`GET /api/letterboxd?archive=1`), so every browser of the owner has the latest one.

Feed entries match timeline films by TMDB id. Export entries have no id: they match by title and year, allowing
one year of difference (festival premiere against release). Everything stays in the browser's localStorage.

The Letterboxd dialog also lists the visitor's watched films that are not on the timeline (favorites, liked and
top rated first, or all of them), looked up on TMDB through `POST /api/match` and cached in Redis. The owner adds
them with one click, visitors suggest them.

With "My other films" switched on, those films join the timeline too, in a dashed frame, for that visitor only:
each is built from TMDB like a catalog film (poster, director, country, scene, trailer) and kept in Redis and in
the browser, so only the first visit waits for the lookups. A personal film's panel offers to add it to the shared
timeline (owner) or to suggest it.

The owner's own Letterboxd feed (`OWNER_LETTERBOXD`) feeds the timeline: every film logged from the day the sync
first ran, and not on the timeline yet, is added, with the review as its note. `/api/sync` runs once a day through
Vercel Cron (`vercel.json`), and each time the owner opens the site. A film it added is never added again, even
after the owner removes it.

## How it works

- The films live in a Redis store (Upstash, connected to the Vercel project) under `retroreel:*` keys (the app's
  first name, kept so no data moves). The page
  loads them from `GET /api/films`, which the CDN caches for five minutes.
- Film data, posters, trailers and recommendations come from [TMDB](https://www.themoviedb.org), the database
  Letterboxd itself uses. The Explore section of a film uses TMDB's recommendations.
- Anyone can suggest a film: search TMDB, pick the film, add an optional note. The server fetches the poster,
  trailer, director and country, and picks a scene from TMDB's genres and keywords. Suggestions wait for review.
- The site owner opens the site once as `/#owner=<OWNER_KEY>`. The key stays in that browser, a Review button
  appears, and the owner's own suggestions go live at once.

## Run it

```bash
npm install
npm run dev
```

`npm run dev` runs Vite on http://127.0.0.1:5191 and answers `/api/*` itself (`local-api.ts`), with the variables
of `.env.local`. Without a Redis store, the films come from `scripts/.cache/films.json` (see below) or, before any
TMDB build, straight from `scripts/catalog.txt`, without posters. Once the Vercel project is linked
(`vercel link`, `vercel env pull .env.local`), `npm start` runs `vercel dev` on the same port.

## Environment variables

| Name                                   | Used by          | What                                                           |
| -------------------------------------- | ---------------- | -------------------------------------------------------------- |
| `TMDB_API_KEY`                         | API, data script | TMDB v3 API key or v4 read access token                        |
| `OWNER_KEY`                            | API              | Any long random string: the site owner's key                   |
| `OWNER_LETTERBOXD`                     | API              | The owner's Letterboxd username, whose new films the sync adds |
| `CRON_SECRET`                          | API              | Any long random string: Vercel Cron sends it to `/api/sync`    |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | API, seed script | Added by Vercel when the Upstash Redis store is connected      |

## The hand-picked catalog

`scripts/catalog.txt` holds the hand-picked films, one per line as `year | director | title | scene | note`.
Optional extra columns: `id:<TMDB id>` picks the exact film, `q:<text>` changes the TMDB search, `c:<XX>` sets the
country. Three steps, Python 3 and the standard library only:

```bash
npm run pin
```

`scripts/pin_ids.py` checks each new line against Wikidata (title, year and director, no key needed) and adds its
TMDB id. It lists the lines it cannot match and the matches worth a look.

```bash
npm run data
```

`scripts/build_data.py` fetches each film from TMDB (answers cached in `scripts/.cache/tmdb/`) and writes
`scripts/.cache/films.json`, then `scripts/seed_redis.py` adds or updates the catalog films in Redis and removes
the ones that left the catalog. Films that came in through suggestions are left alone.

Scenes (the colors) are defined in `src/scenes.ts`, the era bands in `src/eras.ts`, the themes in `src/themes.ts`.

## Keyboard

| Key                 | Action                                                                   |
| ------------------- | ------------------------------------------------------------------------ |
| Left / Right        | Move along the timeline, or to the previous / next film when one is open |
| Page Up / Page Down | Move by a screen                                                         |
| Home / End          | Jump to the start / end                                                  |
| /                   | Search                                                                   |
| Esc                 | Close the film                                                           |

## Credits

Film data and images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.
Rreel is not affiliated with Letterboxd.
