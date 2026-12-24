# Mount Tam Webring

A small webring that loops around Mount Tam. It's a handful of personal sites linked in a circle, and a standing invitation: if you're visiting the Bay, interning here, or just around, hit me up and I'll take you up to see the sunrise!

## Join the ring

Anyone can join. It takes one file and one pull request.

1. **Add the widget to your site**, usually in the footer. Replace `your-slug` with the name of your member file (step 2) and `THE-RING` with the ring's address:

   ```html
   <div data-webring="mount-tam" data-member="your-slug"></div>
   <script src="https://THE-RING/embed.js" defer></script>
   ```

   It renders `← ⛰ →`: the previous member, the ring, the next member. It inherits your text color; set `--webring-size`, `--webring-color` or `--webring-accent` in your CSS to change it. Prefer your own markup? Plain links to `/prev/your-slug` and `/next/your-slug` work too.

2. **Create your member file** at `members/your-slug.json` (lowercase letters, numbers and dashes):

   ```json
   {
     "name": "Your Name",
     "url": "https://you.com",
     "from": "Somewhere",
     "instagram": "https://instagram.com/you",
     "x": "https://x.com/you",
     "linkedin": "https://linkedin.com/in/you",
     "joined": "2026-12-16"
   }
   ```

   `name` and `url` (https) are required. `from` is wherever you want to say you're from. `instagram`, `x` (accepts `x.com` or `twitter.com`), and `linkedin` are optional `https://` profile links shown as icons in the Members directory. `joined` is today's date and sets your place in the ring.

3. **Open a pull request.** A check confirms the file is valid. Once it's merged you're on the map.

## How it works

| Path | What it does |
| --- | --- |
| `/` | The site: home, about, members, wander, join |
| `/next/:slug`, `/prev/:slug` | Redirect to the member after or before `:slug` |
| `/random` | Redirect to a random member (`?from=slug` skips that member) |
| `/api/members` | The member list as JSON |
| `/embed.js` | The widget |

It's a [Hono](https://hono.dev) app on Cloudflare Workers. The files in `members/` are checked and bundled into the Worker at build time, so there is no database: merging a pull request and deploying is the whole update. The hiker count lives in `ring.json`.

The map is real terrain. `scripts/build_map.py` builds `public/relief.jpg` and `public/elev.bin` from the [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS Open Data; rerun it only to change the map's framing. `scripts/build_bay.py` builds `public/bay.jpg`, the wide Bay Area view the opening zoom starts from; rerun it after `build_map.py`. `scripts/build_og.py` draws the link-preview image (`public/og.jpg`) and the raster favicons from that map; rerun it after changing the map.

## Development

```sh
npm install
npm run dev        # http://localhost:8787
npm test
npm run typecheck
npm run validate   # check members/ and ring.json
```

## Deploying

`npm run deploy` publishes with [Wrangler](https://developers.cloudflare.com/workers/wrangler/). Pushes to `main` deploy automatically once the repository has two Actions secrets: `CLOUDFLARE_API_TOKEN` (a token with the "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`.

## Credits

Layout and join flow inspired by [webring.ca](https://github.com/stanleypangg/webring.ca) by Stanley Pang.
