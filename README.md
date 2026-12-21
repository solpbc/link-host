# link-host

**Universal native-app handoff hosts for sol pbc.**

A single Cloudflare Worker that serves app-association surfaces for sol pbc's
native apps, dispatched by request host:

- `go.solstone.app` is the solstone universal-link surface: AASA claiming
  solstone, `assetlinks.json`, `/p` pairing fallback, `/j` journal-link fallback, and webcredentials.
- `link.solpbc.org` is the extro surface: AASA claiming extro only and
  `/x/sync` install-fallback. No solstone, no assetlinks, no webcredentials.

The solstone pair-flow QR host is now `https://go.solstone.app/p#…`. It moved
off `link.solpbc.org` before launch.

> link-host adds no analytics, cookies, third-party scripts, or application
> request logs. Its production config turns off Workers Logs, Cloudflare's log
> store for this Worker (property 3 below gives its limit). Payload data rides
> in the URL fragment, which never enters HTTP. Open source so you can verify.

## what it is

iOS Universal Links and Android App Links require an
`apple-app-site-association` and `assetlinks.json` file at the URL's host. This
Worker serves two app-association handoff hosts from one codebase:

- `go.solstone.app` for solstone pair-flow (`/p`) and journal (`/j`) links.
- `link.solpbc.org` for extro sync links.

Today `go.solstone.app` serves [private network](https://github.com/solpbc/spl)
pair-flow QR codes (`/p#…`) and journal links (`/j#…`): opening a link opens
the solstone app when it is installed, or lands on the fallback page with links
to the App Store, Google Play, and desktop installs.

Future sol pbc apps add their own paths to the relevant host via a small PR.

- **Operator:** sol pbc (deployed at `https://go.solstone.app` and
  `https://link.solpbc.org`).
- **License:** [AGPL-3.0-only](LICENSE).
- **Not the relay.** This Worker serves the two handoff hosts:
  `go.solstone.app` for solstone pair-flow and journal links, and
  `link.solpbc.org` for extro sync.
  They serve AASA/assetlinks + install-fallback pages, hold no keys, see no
  payload, and run no relay.

  `link.solstone.app` is a different service: the hosted
  [private network](https://github.com/solpbc/spl) `spl-relay` (`/enroll`, `/session`,
  `/tunnel`, the JWT `iss`, `/.well-known/jwks.json`). It lives in the `spl`
  repo, not this Worker.

  Rule of thumb: solstone pair QR → `go.solstone.app/p`; solstone journal link →
  `go.solstone.app/j`; extro sync link → `link.solpbc.org/x/sync`; anything that
  enrolls, issues a token, or carries tunnel bytes → `link.solstone.app`. Never
  cross handoff with relay.
- **Status:** solstone AASA carries the iOS/iPadOS app
  (`7QCG8V4M6H.app.solstone.swift`, claiming `/p`, `/j`, `/garmin`, and `webcredentials`)
  and the macOS app (`7QCG8V4M6H.app.solstone.observer`, claiming `/j` only; in
  AASA, `/p` and `webcredentials` stay on `app.solstone.swift`).
  extro AASA carries `7QCG8V4M6H.org.solpbc.extro`.
  assetlinks on `go.solstone.app` claims the shipped Android phone package
  (`app.solstone.observer.phone`) with both the direct-release signing certificate
  and the Play App Signing certificate. Only the phone package is claimed.
  File shape + headers + landing pages validate cleanly today; the iOS
  Universal Link handoff is wireable now.

## privacy properties

These are structural, not policy:

1. **The URL fragment never enters HTTP.** RFC 3986 fragments are processed
   client-side, so the pairing payload is absent from the request independently
   of any logging configuration.
2. **The pages set no cookies and run no analytics or third-party scripts.**
   The pairing and journal-link scripts are served from this origin. They copy
   the exact fragment into an explicit app-opening link and make no requests.
   On supported desktop browsers, `/j` offers an opt-in checkbox that saves only
   a single boolean preference in `localStorage` (`"1"` when enabled, removed
   when unchecked, never any fragment or identifier) so repeat visits can open
   the solstone app without another click.
   Inside Claude's desktop built-in browser, the journal-link page instead copies
   the link to the clipboard when the owner clicks, and still makes no requests.
   CSP blocks scripted connection APIs.
3. **Workers Logs is off.** `wrangler.toml` turns it off, invocation events
   included, and this source emits no application logs. That setting covers this
   Worker's log store. It doesn't change what Cloudflare's network records when
   it handles a request.
4. **Open source.** This repo is public from first commit. Readers can inspect
   the source and compare its expected responses with the live host.

A visit still leaves edge logs. Cloudflare hosts this Worker and collects
standard edge logs of each request. The fragment is never in them.

External API calls from the Worker: none.

## routes

### `go.solstone.app`

| route | response |
|---|---|
| `GET /.well-known/apple-app-site-association` | solstone AASA JSON, `application/json`, `Cache-Control: public, max-age=3600`, no redirects |
| `GET /.well-known/assetlinks.json` | solstone assetlinks JSON, same caching posture |
| `GET /p` | solstone landing page (HTML, strict CSP) |
| `GET /p.js` | the desktop pairing page's script (`text/javascript`, `Cache-Control: public, max-age=300`) |
| `GET /j` | journal-link fallback page (HTML, strict CSP) |
| `GET /j.js` | journal-link fragment validation and handoff script (explicit open, opt-in desktop auto-open, or copy in Claude's browser) |
| `GET /j-assets/*` | vendored font and official store badges; unknown assets return `404` |
| `GET /garmin` | static Garmin watch companion fallback page pointing to the App Store and Google Play listings (UA-ordered, HTML, strict CSP, zero scripts) |
| `GET /` | bare host page (HTML, strict CSP, host-derived title/H1, `X-Robots-Tag: noindex`) |
| `GET /robots.txt` | disallow `/p`, `/j`, `/garmin` and `/x`, allow `/` and `/.well-known/*` |
| `GET /x/sync` | `404` |

### `link.solpbc.org`

| route | response |
|---|---|
| `GET /.well-known/apple-app-site-association` | extro AASA JSON, `application/json`, `Cache-Control: public, max-age=3600`, no redirects |
| `GET /x/sync` | extro landing page (HTML, strict CSP) |
| `GET /` | bare host page (HTML, strict CSP, host-derived title/H1, `X-Robots-Tag: noindex`) |
| `GET /robots.txt` | disallow `/p`, `/j` and `/x`, allow `/` and `/.well-known/*` |
| `GET /p` | `404` |
| `GET /.well-known/assetlinks.json` | `404` |

On both hosts, anything else returns `404`; any `POST`/`PUT`/`DELETE`/`PATCH`
returns `405`.

The AASA/assetlinks payloads, HTML pages, and robots.txt are TypeScript string
modules in `src/`, inlined by the Worker router. There is no `static/` content.

## repo layout

```
src/
  index.ts            CF Worker — host-aware routes, headers, CSP
  index.test.ts       Worker route tests
  aasa.ts             two host-specific AASA payloads, solstone + extro
  assetlinks.ts       solstone assetlinks JSON (phone package + direct and Play certs)
  landing.ts          /p HTML and /p.js script — UA-aware solstone install-fallback page
  journal.ts          /j HTML and /j.js script — journal-link fallback
  journal-assets.ts   vendored font and official store badges
  journal-tokens.ts   shared design tokens
  landing-extro.ts    /x/sync HTML — extro install-fallback page
  index-page.ts       / HTML — bare host page
  robots.ts           robots.txt
wrangler.toml         CF Worker config (two custom-domain routes)
package.json          deps, scripts
tsconfig.json         strict TS
biome.json            lint + format
```

## journal links

`/j#<token>` keeps the complete token in the browser. The page validates the
outer grammar: 1–512 base64url characters without padding, optionally followed
by `~` and six digits. It neither decrypts nor re-encodes the token.

An explicit button opens `solstone://open#<token>` on iphone, ipad and supported
desktops. Android uses an `intent:` link for the phone package. On desktop
browsers with a persistent custom-scheme allowlist (Chromium- and Firefox-family
browsers on windows, mac and linux; excluding Safari, mobile browsers and
Claude's built-in browser), an unchecked-by-default option lets the owner opt in
to opening future `/j` visits in the solstone app automatically from that
browser. The preference is stored locally in `localStorage` as a single `"1"`
flag and removed when unchecked; no token is ever stored, and the explicit
button, opt-out checkbox and browser fallback remain visible. Installation help
expands below them. The page cannot detect installation, app launch or journal
reachability.

Claude's desktop built-in browser doesn't open app links like `solstone:`, so
the button can't work there. The page recognizes that browser by the
`Claude/` token in its user agent and offers a copy button instead. It copies
`https://go.solstone.app/j#<token>`, without any query, for the owner to paste
into their usual browser.

Both handoff scripts refresh their destination at load, `hashchange`,
`pageshow`, and activation, so a reused browser pane cannot keep a previous
link's destination. Missing or malformed journal tokens remove the destination.

## development

```sh
# install deps
npm install

# run locally on Miniflare
npm run dev
# → http://localhost:8787/

# typecheck, lint, test
npm run typecheck
npm run lint
npm test

# full local CI shim
make ci
```

## deploy

Manual `wrangler deploy` from an authenticated operator workstation. There is
no GH Actions deploy job, by design. This matches the
[spl-relay](https://github.com/solpbc/spl) precedent. Source of truth: this
repo's `main` branch. Readers can inspect the source and compare its expected
responses with the live host.

```sh
# one-time: log in to the sol pbc CF account
wrangler login

# deploy current main to the configured custom domains
wrangler deploy
```

The Worker is bound to `go.solstone.app` and `link.solpbc.org` via two
`[[routes]]` blocks in `wrangler.toml`. DNS is auto-managed by Cloudflare; HTTPS
certs are auto-provisioned by Cloudflare.

## editing content

| file | what it controls |
|---|---|
| `src/assetlinks.ts` | the Android package claim and the direct-release and Play App Signing certificate fingerprints |
| `src/aasa.ts` | Apple Universal Links claims for `go.solstone.app` and `link.solpbc.org` |
| `i18n/catalog/source/en-US.ftl` | all rendered English copy across `/p`, `/j`, `/garmin`, `/x/sync`, and `/` (regenerated per [`i18n/README.md`](i18n/README.md)) |
| `src/landing.ts`, `src/journal.ts`, `src/landing-extro.ts`, `src/index-page.ts` | HTML structure, styles, store URLs, and same-origin handoff scripts |

All edits flow PR → manual deploy.

## adding a new sol pbc app

Day-1 claims are split by host: solstone on `go.solstone.app`, extro on
`link.solpbc.org`. Future sol pbc apps (such as vit) add their own entries to
the relevant host's AASA payload:

1. Add a new bundle + path block to `src/aasa.ts` under the relevant host
   payload.
2. Add a new target block to `src/assetlinks.ts` if the host needs Android App
   Links.
3. Optional: add a new HTML route in `src/index.ts` if the path needs a
   different fallback page (most won't).
4. PR + manual deploy.

## verifying

After deploy, check:

1. **solstone AASA shape:** paste `https://go.solstone.app` into the [Branch.io AASA validator](https://branch.io/resources/aasa-validator/) and confirm the file parses. Verify the actual handoff on an iphone with the app installed.
2. **extro AASA shape:** paste `https://link.solpbc.org` and confirm only the extro claim parses.
3. **assetlinks shape:** validate `https://go.solstone.app` with [Google's Digital Asset Links tool](https://developers.google.com/digital-asset-links/tools/generator). Then install an APK signed by the certificate being checked and inspect Android's App Links state. The installed app must also declare the matching `autoVerify` intent filter.
4. **CSP:** open `https://go.solstone.app/p`, `https://go.solstone.app/j`, and `https://link.solpbc.org/x/sync` in a browser, open devtools, and confirm no third-party network requests (network tab should show only the page itself, plus `/p.js` on desktop `/p` pages except ChromeOS, and `/j.js` and vendored `/j-assets/*` on `/j`).

## see also

- [private network](https://github.com/solpbc/spl), the first consumer
  of `go.solstone.app`, carrying pair-flow QR codes for the solstone app.
- [sol pbc](https://solpbc.org), public benefit corporation operating these
  systems.
