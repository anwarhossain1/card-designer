# CardCraft — Business Card Designer

A Canva-style editor focused on one product: the 3.5 × 2 inch business card.
Design both sides in the browser, autosave locally, export print-ready
PNG / JPEG / PDF.

```
card-designer/
├─ web/      Next.js 15 (App Router) · TypeScript · Tailwind v4 · Fabric.js · Zustand · React Query
└─ server/   NestJS 11 · TypeScript · Mongoose
```

## Running locally

```bash
cd web && npm run dev
```

```bash
cd server && npm run dev
```

The web app is fully usable without the API: templates ship in the bundle and
projects autosave to LocalStorage. The server is optional in the MVP and starts
even when `MONGODB_URI` is unset.

## Frontend layout

```
web/src/
├─ app/                  routes: / · /editor · /designs · /sign-in · /sign-up
│                        /forgot-password · /reset-password · /generate
│                        /admin · /admin/users · /admin/templates
│  ├─ layout.tsx         fonts, metadata, providers
│  └─ providers.tsx      React Query
├─ components/
│  ├─ ui/                design-system primitives (Button, IconButton, …)
│  ├─ landing/           marketing sections
│  ├─ auth/              sign-in and sign-up forms, account menu
│  ├─ designs/           the saved-cards grid
│  └─ editor/            toolbar · left sidebar · canvas · right sidebar
├─ config/               print geometry, zoom/snap tuning, font registry
├─ hooks/                canvas, selection, sides, history, shortcuts,
│                        autosave, design sync, designs list, session
├─ lib/
│  ├─ api/               fetch client for the API
│  ├─ canvas/            all Fabric.js interaction lives here
│  ├─ document/          card side helpers and invariants
│  ├─ export/            PNG · JPEG · PDF renderers, bleed and crop marks
│  ├─ storage/           LocalStorage persistence
│  ├─ templates/         bundled template definitions
│  └─ utils/             cn, ids, unit conversion
├─ store/                Zustand stores (editor + UI state)
└─ types/                document, element and template models
```

### Architectural rules

- **Fabric stays behind `lib/canvas`.** React components never import `fabric`
  directly; they call typed helpers and hooks. Swapping the render engine, or
  rendering server-side for print, touches one folder.
- **The document is the contract.** `CardDocument` (`types/document.ts`) is what
  gets autosaved, exported and — later — stored per user. `schemaVersion` gates
  migrations; v2 gave every document a back. `kind` leaves room for other print
  products.
- **One canvas, two sides.** Fabric holds only the side being edited; the other
  lives in `useCardSides` as serialized JSON — the same format autosave and
  export already speak. Switching is a save-then-load round trip through that
  format, so a side survives a swap exactly as well as it survives a reload.
  Undo history is per side, because a snapshot is the whole canvas.
- **Elements carry metadata.** Every canvas object holds an `ElementMeta`
  envelope (`id`, `kind`, `name`, `role`, `locked`) so layers, properties and
  templates never inspect Fabric internals.
- **Bleed is generated, not designed.** The canvas stops at the trim line, so
  export extends the card's outermost pixels outward to fill the bleed rather
  than asking anyone to draw into it. That is exact at the trim line for a flat
  colour, a bar or a photograph alike, and the stretched pixels only ever live
  in the part that gets cut away. Scaling the design up instead would push an
  edge-anchored element off the card, and enlarging only the background would
  leave a white sliver wherever a shape met the edge.
- **Persistence is offline-first.** LocalStorage is the real autosave: it is
  synchronous, so it still lands when a tab closes, and a network that comes
  and goes never costs anyone the twenty minutes they just spent on a card.
  The server sits on top as a copy that follows them to the next device.
  Conflicts resolve last-write-wins on the document's own `updatedAt` — right
  for one person editing one card, and not enough the day two people share
  one, which is why the timestamps belong to the document rather than the row.
  Only the open card lives locally, so `/editor?design=<id>` uploads the
  outgoing one before replacing it; the browser is about to forget it.
- **Files stay small.** ~300 lines max, one responsibility per module.

## Backend layout

```
server/src/
├─ main.ts               bootstrap: helmet, CORS, /api prefix, shutdown hooks
├─ app.module.ts         API surface — feature modules register here
├─ common/               response envelope, exception filter, zod pipe,
│                        session and guest guards, decorators
├─ config/               env validation (zod), Mongo connection
└─ modules/<feature>/    module · controller · service · schema
```

Responses use a single envelope: `{ data }` on success, `{ message, details }`
on error. Both are global — an interceptor wraps every return value and one
exception filter shapes every failure — so a controller just returns its value
and a service just throws.

Validation is zod everywhere, including request input: `ZodValidationPipe`
takes a schema, and a `ZodError` lands in the same `{ message, details }` shape
as any other failure. Nest's own convention is class-validator DTOs; one schema
library was judged better than two.

Mongo is required — users and sessions need somewhere to live.

### Sessions

`JwtAuthGuard` is registered globally, so a route added from now on is
authenticated unless it carries `@Public()`. Forgetting the decorator breaks
the endpoint loudly; forgetting to add a guard would have published it quietly.

Both tokens travel as httpOnly cookies, so no token is reachable from page
JavaScript and an XSS bug cannot walk away with a session. The trade is that
requests carry ambient authority, which `sameSite: strict` is there to contain
— split the app and API across unrelated domains and that has to become `none`,
at which point a CSRF token stops being optional.

A short-lived access token pairs with a 7-day refresh token that **rotates on
every use**: the presented token is swapped for its replacement in one update,
so a token that is not found was already used and buys nothing. Refresh tokens
are stored as SHA-256 hashes, capped at five concurrent sessions per account,
and `tokenVersion` invalidates every session at once.

Pages learn who is signed in with one `POST /auth/session`: it returns the
user, renews an expired access cookie from the refresh cookie, or returns
`null` for a guest — always a 200, because being signed out is not an error.
It is the one auth route outside the rate limit, since it takes no password
and runs on every page load.

Password reset emails a single-use token that lasts 15 minutes; only its
SHA-256 is stored, so the database never holds a working link. Completing a
reset spends the token, drops every stored session and moves `tokenVersion` —
whoever forced the reset is signed out by it rather than left holding a
session. Asking for a reset always answers the same way, whether or not the
address has an account; a reset form is exactly where someone would go to find
out who uses CardCraft.

Only `/auth/*` is rate limited. Those are the endpoints worth guessing at or
firing in bulk, and a limit loose enough for an autosave every few seconds
would not slow anyone down on a login form.

Without `SMTP_USER`/`SMTP_PASS` the mailer writes to the server log instead of
sending, which is convenient in development. Production refuses to start
without them: a reset link that cannot be delivered is a locked-out user.

### Admins

Admin routes live under `/api/admin` and carry `@AdminOnly()` on the
controller, so anything added there is admin-only by default. `AdminGuard`
reads the role from the database on every admin request rather than trusting
the access token's claim, which can be up to `ACCESS_TOKEN_TTL` old — a
demoted or deactivated admin loses access on their next request, not 15
minutes later.

The first admin is made from the command line, after that account has signed
up:

```bash
cd server && npm run make-admin -- someone@example.com
cd server && npm run make-admin -- --revoke someone@example.com
```

The script refuses to remove the last active admin. Every admin change, from
the API or the script, is written to the append-only `adminActions`
collection.

| Route | What it does |
| --- | --- |
| `GET /admin/session` | The signed-in admin; 403 for anyone else |
| `GET /admin/users` | Search by name or email, filter by role or status, paged |
| `GET /admin/users/:id` | One account, with design count and active sessions |
| `PATCH /admin/users/:id/status` | `{ active }` — deactivating also signs the account out everywhere |
| `PATCH /admin/users/:id/role` | `{ role }` — `user` or `admin` |
| `POST /admin/users/:id/password-reset` | Sends the normal reset email; the admin never sees the link |
| `GET /admin/templates` | All templates, drafts included, without scenes |
| `GET /admin/templates/:slug` | One template with its sides |
| `POST /admin/templates` | Create; starts as a draft unless `published` is set |
| `PATCH /admin/templates/:slug` | Partial update; `{ published: true }` makes it live. The slug cannot change |
| `DELETE /admin/templates/:slug` | Hard delete; saved designs only remember the slug |
| `GET /admin/stats` | User, design and template counts, and 30 days of sign-ups (UTC) |

Admins cannot change their own role or status. A template's `sides` use the
same `{ id, scene }` shape as a saved design, front first, so a template is
authored by designing a card in the editor; the slugs of the five bundled
templates are reserved. Browsing other people's designs is deliberately not
part of the admin API.

In the web app, `/admin` (overview, users, templates) is reached from the
account menu and asks `/admin/session` before rendering anything — a
convenience, since the API is what refuses non-admins. Admins get "Save as
template" at the foot of the editor's Templates panel, which saves both sides
as a draft. Published templates appear under the five bundled ones and load
through the same JSON path as a saved design; `/editor?template=<slug>` checks
the bundled set first, then the server. Applying one replaces the front as a
single undoable step, and the back too when the template has one.

### Designs and guests

A design belongs to an account **or** to a browser — exactly one of `owner` and
`guestId` is set, never both. Guests are not a lesser path bolted on beside the
real one; the two cases differ only in which column the query filters on, and
signing in moves a row from the second to the first.

Browsers without a session get a `guestId` cookie on first contact, issued by a
guard rather than middleware because middleware runs before guards and would
see every signed-in request as anonymous. The cookie is httpOnly like the
session ones, and responses are mapped to the document shape rather than
returned as stored — handing a browser back its own guest id would undo the
point of hiding it.

Signing in claims whatever that browser made, and the guest cookie is dropped
either way so there is only ever one identity. A failed claim never fails the
sign-in: the design is still in the browser, and refusing entry over it helps
nobody. Guests are capped at 10 designs against an account's 50, since a guest
id is self-issued by anyone who can set a cookie.

## Deployment

Production runs on a single VPS under PM2, next to other projects, and is
reached at `http://<server-ip>:8090` until there is a domain.

```
browser ──► :8090  cardcraft-edge  (deploy/edge.cjs)
                     ├─ /api/* ──► 127.0.0.1:4100  cardcraft-api  (Nest) ──► MongoDB (local)
                     └─ rest   ──► 127.0.0.1:8091  cardcraft-web  (next start)
```

One origin serves both, so there is no CORS and the session cookies are
first-party (`NEXT_PUBLIC_API_URL=/api`). The edge is a small dependency-free
proxy whose real job is `X-Forwarded-For`: it replaces the header with the
connection's address, and the API trusts only loopback proxies, so rate
limiting sees real, unspoofable client addresses. (Next's own rewrites pass a
client's header through untouched, which is why they are not used.) nginx can
take this role once there is a domain.

Without TLS the server sets `COOKIE_SECURE=false`, since browsers drop Secure
cookies over plain HTTP. Put the site behind HTTPS and remove that line.

**Pipeline.** Every push to `main` that touches `web/`, `server/` or `deploy/`
runs `.github/workflows/deploy.yml`: typecheck and lint, then SSH to the server
with a key that is only allowed to run `deploy/entry.sh`, passing the commit
that was checked. The server rebuilds only the side whose folder changed. Each
build lands in its own release folder, `current` is switched once the build
succeeds, and the switch is undone if the health check fails.

**On the server** (`~/apps/card-designer`):

| Path | What |
| --- | --- |
| `shared/server.env` | API environment: secrets, `MONGODB_URI`, SMTP, `HOST=127.0.0.1` |
| `shared/web.env` | Web build environment: `NEXT_PUBLIC_API_URL=/api` |
| `{server,web}/current` | The live release |
| `deploy.log` | Output of every deploy |

Deploy by hand: `~/apps/card-designer/bin/deploy` (add `FORCE=1` to rebuild
both sides). Processes: `pm2 ls`, logs: `pm2 logs cardcraft-api`.

**GitHub secrets:** `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_HOST`,
`DEPLOY_USER`.

## Deliberately not built yet

A vector PDF — text is still rendered at 300 DPI and rasterised, which softens
slightly in print. Several cards per print sheet; the bulk PDF puts one card
on each page. Renaming from the designs grid; the editor's name field is the
only way, and it is the natural place for it. Account settings — changing a
password while signed in, changing email, deleting an account — and email
verification. Collaboration, print ordering, payments, and a template
marketplace. Editing an admin template's design after it is saved — today it
is re-saved under a new slug and the old one deleted. Automated tests. The
document model, module boundaries and API envelope are shaped to absorb these
without a rewrite.

Google sign-in is built but needs a real domain: Google does not accept a
bare IP address as a sign-in origin, so the IP deployment leaves it off.
