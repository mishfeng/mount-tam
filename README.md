# Mount Tam Webring

A small webring that loops around Mount Tam. It's a handful of personal sites linked in a circle, and a standing invitation: if you're visiting the Bay, interning here, or just around, hit me up and I'll take you up to see the sunrise!

## Join the ring

Anyone can join. It takes one file and one pull request — [create a pull request in one click](https://github.com/wallacelhtang/mount-tam/new/main?filename=members/your-name.json&value=%7B%0A%20%20%22name%22%3A%20%22Your%20Name%22%2C%0A%20%20%22url%22%3A%20%22https%3A%2F%2Fyou.com%22%2C%0A%20%20%22from%22%3A%20%22City%2C%20State%20or%20Province%22%2C%0A%20%20%22instagram%22%3A%20%22https%3A%2F%2Finstagram.com%2Fyou%22%2C%0A%20%20%22x%22%3A%20%22https%3A%2F%2Fx.com%2Fyou%22%2C%0A%20%20%22linkedin%22%3A%20%22https%3A%2F%2Flinkedin.com%2Fin%2Fyou%22%0A%7D%0A) with a pre-filled template, or follow the steps below.

1. **Add the embed to your site**, usually in the footer. Replace `your-slug` with the name of your member file (step 2) and `THE-RING` with the ring's address:

   ```html
   <iframe src="https://THE-RING/embed/your-slug" title="Mount Tam Webring" width="100%" height="84" frameborder="0"></iframe>
   ```

   Override colors per page with query parameters (`text_color`, `border_color`, `link_color`, `on_link_color`, `bg_color`), or set defaults in your member file's `embed` config below.

   Prefer a lightweight script widget instead? `embed.js` still works too:

   ```html
   <div data-webring="mount-tam" data-member="your-slug"></div>
   <script src="https://THE-RING/embed.js" defer></script>
   ```

   It renders Mount Tam between a ‹ previous and › next arrow; on hover or keyboard focus, fog rolls in and burns off while a striped sun rises behind the ridge. It is served from the ring, so design updates reach your site automatically. Style it with the CSS variables `--webring-size` (default `1rem`; the mountain is 2.5× that tall), `--webring-color`, `--webring-accent` (arrow hover color), and `--webring-fog` (defaults to your page background; set it on photo or gradient backgrounds). Plain links to `/prev/your-slug` and `/next/your-slug` also work.

2. **Create your member file** at `members/your-slug.json` (lowercase letters, numbers and dashes):

   ```json
   {
     "name": "Your Name",
     "url": "https://you.com",
     "from": "City, State or Province",
     "instagram": "https://instagram.com/you",
     "x": "https://x.com/you",
     "linkedin": "https://linkedin.com/in/you",
     "embed": {
       "colors": {
         "border": "#c7b89c",
         "text": "#1c3829",
         "links": "#27536e",
         "on_links": "#f6f0e3",
         "background": "transparent"
       },
       "stylesheets": [
         "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400&display=swap"
       ],
       "font_stack": "\"IBM Plex Mono\", monospace",
       "font_size": "13px"
     },
     "joined": "2026-12-16"
   }
   ```

   `name` and `url` (https) are required. `from` is your hometown (city, then state or province), shown in the Hometown column. `instagram`, `x` (accepts `x.com` or `twitter.com`), and `linkedin` are optional `https://` profile links shown as icons in the Members directory. `embed` is optional styling for `/embed/:slug`. `joined` is today's date; the live ring order shuffles automatically every UTC day.

3. **Open a pull request.** A check confirms the file is valid. Once it's merged you're on the map.

**Before you join: the widget counts your visitors.** Every page of your site that shows the widget (either kind) reports the view to the ring, and there is no setting to turn that off. [What the ring records](#what-the-ring-records) lists exactly what is kept. If your site has a privacy notice, mention it there.

## How it works

| Path | What it does |
| --- | --- |
| `/` | The site: home, about, members, wander, join |
| `/embed/:slug` | Customizable iframe widget (`← prev`, `list`, `rand`, `next →`) |
| `/next/:slug`, `/prev/:slug` | Redirect to the member after or before `:slug` in today's shuffled ring |
| `/random` | Redirect to a random healthy member (`?from=slug` skips that member) |
| `/api/members` | Today's healthy member list as JSON |
| `/embed.js` | Lightweight Shadow DOM script widget |
| `/api/collect` | Where the ring's pages and the script widget report page views |

An automated daily GitHub Action (`.github/workflows/healthcheck.yml`) runs `npm run healthcheck` to verify each member's site is reachable and embeds the webring. Sites that fail are recorded in `health.json`, temporarily excluded from the live ring and `/random`, and listed under "Healthcheck failures" in the Members directory until they pass again.

It's a [Hono](https://hono.dev) app on Cloudflare Workers. The files in `members/` are checked and bundled into the Worker at build time, so the ring itself needs no database: merging a pull request and deploying is the whole update. (Visitor statistics are the one thing kept in a database; the ring keeps working without it.) The hiker count lives in `ring.json`, and the page's words and the script widget's defaults live in `content.json`. `npm run build` checks `content.json` and writes the widget defaults into `public/embed.js`, so commit both when you change them by hand.

The map is real terrain. `scripts/build_map.py` builds `public/relief.jpg` and `public/elev.bin` from the [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data; rerun it only to change the map's framing. `scripts/build_bay.py` builds `public/bay.jpg`, the wide Bay Area view the opening zoom starts from; rerun it after `build_map.py`. `scripts/build_og.py` draws the link-preview image (`public/og.jpg`) and the raster favicons from that map; rerun it after changing the map.

## Development

```sh
npm install
npm run dev        # http://localhost:8787
npm test
npm run typecheck
npm run validate   # check members/, ring.json, and health.json
npm run healthcheck # check member sites and update health.json
```

## Admin dashboard

`/admin` is a private dashboard for the ring's owner:

- **Members**: edit a member's details, pause them (`"paused": true` in their file keeps them out of the ring and the public directory), or remove them.
- **Join requests**: open pull requests that add one member file, with their validation, checks and whether the widget is on the site yet. Tidy the details, then approve (merge) or reject (comment and close).
- **Content**: the site title and share description, the hiker count, the About text, the contact email and subject, the Join panel's steps and example values, and the script widget's default size, colors and timing.
- **Analytics**: visitors, sources, places and devices for the ring and for each member's site, ring clicks per member, and a page per visitor. See [What the ring records](#what-the-ring-records).
- **Health**: who is failing the healthcheck, why and since when; test every site on the spot or start a healthcheck run.

Apart from visitor statistics, nothing is stored outside the repository: every change is a commit or pull-request action on GitHub made as the signed-in owner, and the ring redeploys from `main` about a minute later. Only one GitHub account can sign in: the one whose numeric id is `ADMIN_GITHUB_ID` in `wrangler.toml`.

To turn it on:

1. On GitHub, open **Settings → Developer settings → OAuth Apps → New OAuth App**. Set the homepage URL to the ring's address and the authorization callback URL to `https://YOUR-RING/admin/callback`.
2. Copy the client ID, generate a client secret, and save both on the Worker, along with a long random string that encrypts the sign-in cookie:

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   openssl rand -base64 32 | npx wrangler secret put SESSION_SECRET
   ```

Signing in asks GitHub for the `public_repo` permission, which the dashboard uses to commit member changes, merge or close join requests, and start the Healthcheck workflow as you. The token is kept only in an encrypted, HttpOnly cookie that lasts a week; changing `SESSION_SECRET` signs everyone out. Until the secrets are set, `/admin` says it is not set up and the rest of the ring is unaffected.

For local development, put the same three values in `.dev.vars` (ignored by git) from a second OAuth app whose callback is `http://localhost:8787/admin/callback`.

## What the ring records

The ring keeps visitor statistics that only its owner can see, at `/admin/analytics`. It sets no cookies and stores nothing in the visitor's browser.

What is recorded:

- **On the ring's own pages**: each page view, which panel was opened, and how long the tab was visible.
- **On member sites**: each view of a page that shows the widget, with the member, the page's path and the site the visitor came from. The script widget reports it from the visitor's browser; the iframe widget is counted when the ring serves it, usually without the page path, which browsers withhold. Every member is included and there is no opt-out.
- **Ring clicks**: each use of previous, next or random, with the member it left and the member it led to.

Each event is tied to a visitor, and for each visitor the ring keeps: their IP address, a short id made by hashing the IP address and browser name together, the country, region, city and approximate coordinates Cloudflare derives from the IP address, time zone, language, screen width, and device, browser and operating system. The owner can attach a private label to an IP address. Query strings are never kept, only the page path.

Not recorded: the owner's own visits while signed in to the dashboard, and automated browsers. Known bots and crawlers are only counted by name, per day. Browsers that block trackers hide some visits, so the numbers are a minimum.

Records are kept until the owner deletes them; nothing is removed automatically. To keep within Cloudflare's free allowance, recording stops for the rest of the day (Pacific Time) after 12,000 events, or the number in an `ANALYTICS_DAILY_EVENT_LIMIT` variable, and a single visitor is limited to 600 events a day.

The statistics live in a [Cloudflare D1](https://developers.cloudflare.com/d1/) database named `mount-tam-analytics`, bound as `DB` in `wrangler.toml`. `wrangler deploy` creates it on the first deploy and finds it by name afterwards, and the Worker creates its tables on first use. If the database is missing or over its limits, nothing is recorded and the ring carries on.

## Deploying

`npm run deploy` publishes with [Wrangler](https://developers.cloudflare.com/workers/wrangler/). Pushes to `main` deploy automatically once the repository has two Actions secrets: `CLOUDFLARE_API_TOKEN` (a token with the "Edit Cloudflare Workers" template plus the account permission **D1: Edit**, which the analytics database needs) and `CLOUDFLARE_ACCOUNT_ID`.

## Credits

Layout and join flow inspired by [webring.ca](https://github.com/stanleypangg/webring.ca) by Stanley Pang.

The world outline on the analytics maps (`public/world.svg`) is drawn from [world-atlas](https://github.com/topojson/world-atlas) (Natural Earth, public domain).
