# Running a site

What a deployed site needs beyond the code: where uploads live, how a URL that
moved keeps working, how schema travels, and what the security model is.

## The container image

Story 087. Each release publishes `ghcr.io/kineco-au/crombolo:<version>`, with
`:<major>.<minor>` and `:latest`, for `linux/amd64` and `linux/arm64`, built from that
release's npm packages (`docker/image/Dockerfile`). It runs as a user other than root, and
keeps everything it writes under the volume `/data`:

| Path | What |
| --- | --- |
| `/data/site` | the site, made on the first start finding `/data` empty |
| `/data/crombolo.sqlite` | the database, unless `CROMBOLO_DB=postgres` |
| `/data/media` | uploads |
| `/data/logs` | the server's logs |

The image prints its log to the console as one JSON line per event
(`CROMBOLO_LOG_CONSOLE_FORMAT=json`), for the platform's log collector; set it to `text` to
read `docker logs` by eye. See [`logging.md`](logging.md).

**From a cloud console:** mount a volume at `/data`, publish port `8080`, and set
`CROMBOLO_SETUP_CODE` (below, "First boot"); the first visit opens **Set up your new site**.
`CROMBOLO_TEMPLATE` chooses what the first start makes: `empty` by default, or any template
`crombolo init --template list` names. For Postgres, set `CROMBOLO_DB=postgres` and
`CROMBOLO_POSTGRES_URL`. Its files stay writable, so types and templates made in the back
office survive restarts and new images. `/health` is the image's health check.

**From a pipeline,** build the site into an image of your own:

```dockerfile
FROM ghcr.io/kineco-au/crombolo:0.99.2
COPY --chown=crombolo . /site
RUN crombolo install --production
```

A site at `/site` is run in place of one in `/data`, its files changed only by building
another image (`CROMBOLO_SCHEMA_WRITABLE=false`); the database, media and logs stay in
`/data`. `crombolo install` refuses a site whose `@crombolo/crombolo` is not the image's own
version, naming the tag that is, and refuses an extension the site would not run, so a
site that would not start fails the build.

**`crombolo install [--production]`** works outside the image too: it installs the site's
packages with Bun's installer, checks its crombolo version and its extensions, and builds
its views and back-office screens once, as `crombolo start` would.

**Building it here:** `bun run image:build` packs this checkout's packages into
`docker/image/local` (`scripts/image-context.ts`) and builds `crombolo:local` from them;
`bun run image:check` starts it with a setup code, then on Postgres. CI does both on `main`.

## The memory a site needs

Story `698`. **512 MB, with no swap, is the smallest instance** a site runs in: the server, a SQLite
database and every process the site starts. Every release is held to it, on a site of 1,000 pages
and 200 media items with one extension; the figures for each step are in
[`testing.md`](testing.md), "A site within 512 MB". With Postgres the database is elsewhere, so
there is a little more room.

What it held at its most there, not counting file cache, which the system takes back when it is
short:

| Doing | MB |
| --- | --- |
| quiet | 155 |
| serving pages | 240 |
| starting, on a site already set up | 235 |
| someone at work in the back office, 100 thumbnails made at once | 371 |
| importing the whole site again | 351 |
| the first start, writing all its content | 308 |
| showing a workspace with a changed template, which runs in a process of its own | 335 |

- **What fits in 512 MB** (story `819`). A site of 3,000 pages was measured there too, on SQLite with the same media and
  extension: its first start held up to 387 MB. Importing the whole of it into a workspace and publishing that held 423 to
  457 MB, which is about as far as an import that way goes on 512 MB; written straight to Main it held 348 MB. For a larger
  site, or to import a large one while people are working in it, choose 1 GB.
- **Media files hardly count.** They are hashed and copied a piece or a file at a time, so how large the library is matters
  little: a first start with 300 MB more media held no more, and reading an import takes about as much memory with
  900 MB of media as with none. A single very large file is still held whole as it is placed.
- **Three parts are loaded when first used** (story `821`), and stay loaded: the assistant's tools, about 11 MB, at the
  first request from someone's agent; Tailwind, about 12 MB with the stylesheet it builds, as the site starts unless
  `styles.tailwind` is off; and the checks of a signature made in CI. If Crombolo's packages are upgraded while the
  server runs, one not loaded yet says the server needs a restart: restart it as part of the upgrade.
- **Each extension** with a server half is a process of about 40 MB.
- **Each workspace with a changed template** that someone looks at is a process of about 95 MB,
  up to `CROMBOLO_WORKSPACE_PROCESSES` at once: where the site knows its memory limit, as many as
  half of it has room for at 192 MB each (1 on 512 MB, 2 on 1 GB, up to 10), else 10. The setting
  wins over either.
- **Building a workspace's islands** (story `755`) takes a further 30 MB for about a tenth of a
  second, each time its components are saved and someone looks: a process for the one build, and
  never two builds at once. Measured 2026-12-22 on one CPU of an Apple silicon machine (arm64) in a
  512 MB container, with 4 islands (the Harbourstone demo's) and with 21:

  | Where it is built | Held, one build | Held after 40 builds | Time |
  | --- | --- | --- | --- |
  | a process for each build, as it is | 27 MB more, 31 MB with 21 | as before the first | 85 ms |
  | the workspace's own process | 14 MB more, 19 MB with 21 | 46 MB more, 50 MB with 21, most of it given back once idle | 20 ms |

  In the 512 MB site above, a workspace's page with its islands built held 335 MB at its most.
- **A restart is a short outage on 1 GB or less.** There is no room for two servers there, so the
  old one stops before the new one starts, and the site is down for about two seconds
  ("Restarting", below).
- **On an instance of 1 GB or less** `crombolo start` sizes the server's heap for half of the memory
  there is, since the runtime sizes it by the machine's memory rather than the container's. It
  collects more often for it. Set `BUN_JSC_forceRAMSize`, in bytes, to choose another.
- **A larger site** needs more: [`performance.md`](performance.md), "Supported workloads and
  resources".

## When a site is short of memory

Story `699`. A site that knows its memory limit gives up what can wait before the system kills it.
The limit is the container's own, else `CROMBOLO_MEMORY_LIMIT_MB`. With neither, nothing here runs.

Every five seconds it looks at the memory it holds (`memory-watch.ts`):

| At | It |
| --- | --- |
| 80% of the limit (`CROMBOLO_MEMORY_WARN_PERCENT`) | says it is close to it, and changes nothing |
| 90% (`CROMBOLO_MEMORY_SHED_PERCENT`) | pauses previews and the background jobs that can wait, and gives up memory in the order below until it is back under |
| under 80% for a minute | turns everything back on, and runs the clean-up that fell due |

**What counts is what is held**, not a container's raw count: `memory.current` less file cache and
reclaimable slab, which the system takes back when it needs them. The raw count reaches 100% on a
site that fits, so do not alert on it; `/health` has the figure the site goes by. Where there is no
container count, it is the server's resident memory and that of the processes it started.

**What is given up, in order:**
1. every workspace's preview process, at once. None is started until it recovers: such a preview
   answers 503, "Previews are off for now", and a check counts its page as not checked rather than
   broken. A workspace that changed no template is still shown;
2. what the server remembers to answer faster (its media, pages' answers and drafts), dropped and
   collected, at most twice a minute;
3. an extension's process that nothing has used for ten seconds, started again at its next call.

**The jobs that wait:** search indexing, clean-up (old versions, audit entries, searches,
activity, notifications, uploads and kept analytics figures) and translation services' jobs.

**What never waits:** published pages, which are served from a cache that is kept, and edits.
Neither do scheduled changes, approvals, webhooks and events, the site's and its
extensions' own jobs, or an import, install, backup or export somebody asks for.

**A type check** by a site in development starts only with 700 MB of the limit free (story `1058`,
[`writing-components.md`](writing-components.md#the-development-loop)). No other server starts one.

**Restarting itself.** Still over after five minutes (`CROMBOLO_MEMORY_RESTART_MINUTES`) with
nothing left to give up, a site with `CROMBOLO_SUPERVISED=true` takes no more requests, finishes
those in hand (up to a minute), returns its jobs to the queue and exits with code **75**.
- **Something else must start it again**: a container's restart policy, systemd, or a hosting
  platform. `crombolo start` watches its server but leaves when the server does, so it does not
  count, and there are never two servers at once. Any policy works, one for failures only included.
- **Set `CROMBOLO_SUPERVISED=true` only where that is so.** Without it the site stays up, short, and
  never exits. `crombolo status` says whether it is set.
- **At most once an hour** (`CROMBOLO_MEMORY_RESTART_EVERY_MINUTES`) for the whole site, so several
  servers short together restart one at a time, an hour apart.
- **Never when it became short within those five minutes of starting:** a restart would not help. It
  stays up with everything paused and says it needs a larger instance, as it does within the hour.
- **It waits for a request that has taken over five seconds**, such as an import, for up to half an
  hour.

**Who is told:**
- administrators, by a banner in the back office; nobody else sees it;
- `/health`: `degraded` and `memory: { state, limitMb, usedMb, since, paused }`, `state` one of `ok`,
  `close`, `short` and `held` (short, and a restart held back). It answers 200 throughout: the site
  still serves, and draining it would only move its load;
- `crombolo status`, for every server, and the **Memory** check in Settings, Health Check, Servers;
- webhooks: `Crombolo.MemoryShort`, `Crombolo.MemoryRecovered`, `Crombolo.MemoryRestart` and
  `Crombolo.MemoryRestartHeld` ([`webhooks.md`](webhooks.md)).

A worker does the same for its own jobs, and says so at its own `/health`.

## First boot

A site self-hosted on your own cloud starts one of two ways, and neither uses
Umbraco's install wizard: those endpoints answer 501 on purpose (`roadmap.md`).

- **From a pipeline**, everything is a setting: the database
  (`CROMBOLO_DB`, `CROMBOLO_POSTGRES_URL`) and the first administrator
  (`CROMBOLO_ADMIN_LOGIN`, `CROMBOLO_ADMIN_PASSWORD`). The password seeds only a
  database being created. A later start never resets, re-enables or signs out an
  existing administrator.
- **On Postgres, with tables of the site's or a bundle's own** (story 189), the
  database user also needs `CREATEROLE` and `CREATE` on the database: the
  first boot makes a login-less role and a schema for each owner. Without them
  it stops and prints the few statements to run once as a user that may, and
  the next boot checks what they made ([`data-model.md`](data-model.md#custom-tables)).
- **From a cloud console**, set `CROMBOLO_SETUP_CODE` to a value of at least 16
  characters that only you know, and leave the password unset. The first visit
  to the backoffice opens **Set up your new site** (`<backoffice>/setup`), which
  asks for your name, e-mail, password and that code. `crombolo start` prints
  the address but never the code.

- **From a pipeline, with sign-in only through an identity provider**
  (`allowLocalLogin: false`), seed the API client the pipeline signs in with:
  `CROMBOLO_API_CLIENT_ID` (starting `crombolo-back-office-`) and
  `CROMBOLO_API_CLIENT_SECRET`. The install creates an API user in the
  administrators group holding that client, and **no password administrator**
  unless `CROMBOLO_ADMIN_PASSWORD` is set too. The site counts as set up. The
  pipeline gets a token with the client-credentials grant
  (`POST …/security/back-office/token`, `grant_type=client_credentials`),
  local sign-in or not.
  - An existing site gains the client the next time it starts, and a site
    still waiting for setup stops waiting.
  - A client that exists is never changed from config: rotate its secret
    through the Management API.
  - The secret is never printed or logged.
  - On your own machine, `CROMBOLO_LOCAL_ADMIN=true` still seeds the password
    administrator, so `crombolo start` prints a sign-in. It is honoured only
    in development with no `applicationUrl`, or one on localhost, and the demo
    sites set it. Anywhere else it is ignored, and the log says so (story
    `034`).

Setup is recorded in the database, so a restart cannot reopen it, and neither
can deleting the administrator later. It closes for good when it completes,
inside a lock, so two attempts at once create one account. The code is compared
in constant time. Wrong codes are limited per caller and across all callers.
Once the site is set up, the log warns (by name, never by value) while
`CROMBOLO_SETUP_CODE` is still set. Remove it then.

**When the server cannot start** — the database is unreachable, refuses the
sign-in or does not exist, an upgrade is waiting, or `schema/` has errors —
`crombolo start` keeps listening:

- It serves a page saying what is wrong and which setting or command fixes it.
  The database is named by host and database only, never by its URL.
- `/health` answers 503, so a load balancer keeps traffic away.
- It retries with backoff (2s, doubling, at most 60s), up to
  `CROMBOLO_BOOT_ATTEMPTS` (10). Then it exits non-zero, so the platform's
  restart policy and alerts take over.

A database that comes up after the server is picked up without a restart.

**Upgrading.** `crombolo upgrade check`, then `crombolo upgrade`. Each framework
step commits with its own record in the ledger. A step that fails is rolled back
and named, with what to do. The next run carries on from that step and never
repeats one that landed. The Upgrades and imports dashboard shows the version, when the site
was installed, and its last upgrade.

## Moving to Postgres

A site begun on SQLite moves onto Postgres in its own folder (story 638):

```sh
crombolo database move --to postgres --url postgres://user:password@host:5432/site [--dry-run] [--yes]
```

- **What it copies:** every table, crombolo's and the site's and wired bundles' own
  ([custom tables](data-model.md#custom-tables)), so pages, media, history, workspaces, users
  and members all come along. `--url` is the target, else `CROMBOLO_POSTGRES_URL`.
- **Refused, changing nothing,** while the site runs (its `crombolo start` is found by
  `.crombolo/supervisor.json`), when it has upgrade steps pending, when an installed extension
  keeps tables a move cannot make, and when the target holds crombolo's tables or an owner's.
- **How:** the target gets the migrations a new Postgres site runs, then each place is copied in
  one transaction through the query builder, a thousand rows at a time: foreign keys set aside and
  put back, so they check every row, and sequences moved past the rows copied
  (`copyTables`, `packages/data/src/table-copy.ts`; the statements are the dialect's
  `bulkLoad`). Values are converted by the target column's type: SQLite's 0 and 1 to booleans,
  its zoneless times to UTC. SQLite's full-text tables are left: Postgres keeps those terms in a
  generated column.
- **Checked:** each table's rows are counted on both sides. On a mismatch or any failure, the
  tables and owner schemas it made are dropped again, so the same command can run once the cause
  is fixed, and the site stays on SQLite. Owner roles are kept: the next attempt takes them up.
- **Then** `CROMBOLO_DB=postgres` and `CROMBOLO_POSTGRES_URL` are set in `.env`, every other line
  kept, and the SQLite files, the owners' beside them, are renamed `*.moved`. Moving back is
  renaming them and resetting `.env`.

## Media storage

Where uploaded bytes live is one interface — `MediaStore` in
`packages/server/src/media-store.ts` — so a site can move its media library off
the local disk without anything above it changing. It has four verbs (`get`,
`put`, `delete`, `list`) plus an optional `publicUrl`, and that is all the media
library, the image processor and the temporary-upload flow use.

Three stores ship:

| Store                     | Helper                                       | Notes                                                                                                            |
| ------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **File system** (default) | `fileSystemMediaStore(dir)`                  | files under `mediaDir`, exactly where Umbraco puts them                                                          |
| **S3**                    | `s3MediaStore({ bucket, … })`                | via Bun's own S3 client — no dependency; works with AWS, Cloudflare R2, DigitalOcean Spaces, MinIO, Backblaze B2 |
| **Azure Blob Storage**    | `azureMediaStore({ account, container, … })` | the REST API with Main Key or SAS auth — no SDK dependency                                                     |

A site picks one in `crombolo.config.ts`:

```ts
import { defineConfig, s3MediaStore } from "@crombolo/crombolo";

export default defineConfig({
    mediaStore: s3MediaStore({
        bucket: "my-site-media",
        region: "ap-southeast-2",
    }),
});
```

…or leaves it to the environment, which is what a container deployment wants:

```sh
CROMBOLO_MEDIA_STORE=s3
CROMBOLO_MEDIA_S3_BUCKET=my-site-media
CROMBOLO_MEDIA_S3_REGION=ap-southeast-2
# CROMBOLO_MEDIA_S3_ENDPOINT=…  for R2, Spaces or MinIO
# CROMBOLO_MEDIA_S3_PREFIX=uploads
# CROMBOLO_MEDIA_S3_PUBLIC_URL=https://cdn.example.com   redirect browsers to a CDN
# CROMBOLO_MEDIA_S3_PRESIGN_SECONDS=300                  or to a signed bucket URL
```

```sh
CROMBOLO_MEDIA_STORE=azure
CROMBOLO_MEDIA_AZURE_ACCOUNT=mysite
CROMBOLO_MEDIA_AZURE_CONTAINER=media
CROMBOLO_MEDIA_AZURE_KEY=…          # or CROMBOLO_MEDIA_AZURE_SAS=?sv=…
```

Credentials left unset fall back to whatever the underlying client would find
anyway, so a machine with an instance role needs none configured. An
unrecognised `CROMBOLO_MEDIA_STORE` degrades to the file system rather than
losing the media library.

Three things follow from the interface rather than from any one store:

- **Serving.** By default this server streams the bytes, which keeps a bucket
  private; it streams from the local file when the store has one, so a
  disk-backed site still gets `sendfile`. A store that returns a `publicUrl`
  gets browsers redirected to it instead — except for a protected file, which
  is always streamed by this server, `private, no-store` (story 196). Anything
  the public address serves is open to whoever has the link, so keep protected
  files in a store nothing public fronts ([`rendering.md`](rendering.md),
  "Protected media").
- **Image variants.** Crops and resizes are cached _in the store_, under
  `.cache/`, keyed by the source's etag — so a replaced original invalidates its
  crops with nothing tracking that, and one node's work serves every node.
- **Temporary uploads.** These go to the store too, under `.temp/`, so a
  load-balanced set can place an upload a different node received. One is kept
  for a day. A save copies it to its place and uses it up only once it has
  committed, so a save that is refused can be sent again with the same upload
  (story 963).
- **Files' uploads.** The body of a File in the content tree is kept under
  `files/`, each version its own, at an address with a random number for each
  upload ([`rendering.md`](rendering.md), "Where the bytes live"). The hourly
  clean-up, where version clean-up is on, removes one no version names once it
  has gone unnamed for an hour, so never one that is being saved.
- **No file is waited for inside a transaction.** A save copies its uploads
  before its transaction, with no lock held, so the site goes on however long
  the store takes (story 1314). It then runs from its start: what the person may
  do, where the item goes and what its fields ask are read again. A save that
  isn't made takes its copies out again. One a server stopped in leaves them to
  the next start or the hourly clean-up.

Writing another store is implementing those four verbs;
`tests/media-store.test.ts` drives the whole media library against one backed by
a `Map`, which is the check that the seam is real.

---

## Redirects

A URL that has worked keeps working. Three things feed one table, `redirect_url`,
and one matching pass: the URL tracker, the site's own code, and — with the
redirects bundle installed — an administrator.

**The URL tracker.** Renaming or moving a published page records a 301 from the
URL it answered on, for the page and every published descendant, per culture —
Umbraco's behaviour, including the parts that are easy to get wrong: a recycle-bin
move records nothing (there is no new URL to point at), a rename that is reverted
removes the rule that would otherwise redirect the live URL to itself, and the 301
is sent uncacheable on purpose, because browsers cache them hard enough that a
rename-and-rename-back would otherwise stick for anyone who saw the first answer.
A tracked rule names the _document_, so two successive renames leave the oldest
URL pointing at where the page is now rather than chaining redirects. Set
`trackRedirects: false` to turn it off, as Umbraco's `DisableRedirectUrlTracking`
does.

One case goes further than Umbraco: **re-ordering root pages**. Under
`HideTopLevelNodeFromPath` the first root is `/` and the others are `/<segment>`,
so sorting the roots moves them — and Umbraco's tracker listens only to publish
and move, which leaves that one silent. Sorting is tracked here for the same reason
renaming is.

**Redirects in code.** A site declares its own with `redirect()`, which Umbraco
has no equivalent for — its answer is a rewrite rule in front of the site:

```ts
import { defineConfig, redirect } from '@crombolo/crombolo'

export default defineConfig({
  redirects: [
    redirect('/contact-us', '/contact'),
    redirect('/old-blog/*', '/news/$1'), //     a subtree; $1 is the tail
    redirect('/*', 'https://new.example.com/$1'), // the whole site
    redirect(/^\/product\/(\d+)$/, '/products/$1'), // captures substitute
    redirect('/docs/*', 'https://docs.example.com/$1', { status: 302 }),
    redirect('/legacy', { document: 'a3f1…' }), // follows the page's renames
  ],
})
```

A target may be a path, an absolute URL, or `{ document }` — a document key,
resolved when the request arrives, so the redirect follows the page when someone
later renames or moves it, and stops matching if the page is unpublished rather
than sending visitors to a dead URL.

**Redirects in the backoffice.** `@crombolo/simple-redirects` adds a Redirects
screen under Settings → Advanced, which is what the third-party Umbraco redirect
packages add over Umbraco's own dashboard: creating and editing a rule, not only
listing and deleting the ones a rename recorded. It offers everything the matcher
supports, and the rules it writes sit between the two above in precedence —
configured rules first, then these, then tracked ones.

It is opt-in twice over. `bun add @crombolo/simple-redirects` puts the screen in
the backoffice, and the endpoints behind it answer only once the site imports the
bundle's server half:

```ts
import { redirects } from '@crombolo/simple-redirects'

export default defineConfig({
  bundles: [redirects()],
})
```

Only a rule added there can be changed there. A configured rule belongs to the
file — the next boot would put a deletion back — and a tracked one belongs to the
page that was renamed, so both are listed and both refuse to be edited.
[`bundles.md`](bundles.md) covers why that split exists.

Three consequences of how these are wired:

- **Page routing wins.** Redirects are matched only once route resolution has
  found nothing, so a rule can sit in config for years without ever hiding a live
  page. Declaring one for a URL that a page occupies is allowed and simply inert
  until the page goes.
- **The database follows the file.** Configured rules are synced into
  `redirect_url` at boot, so the backoffice lists everything in force in one
  place. They are marked as owned by the configuration and the API refuses to
  delete one (409) — the next boot would put it back.
- **Hostnames scope a tracked rule by document, not by name.** A rule recorded
  under a hostname stores the key of the document that hostname roots, so
  changing the hostname leaves every redirect below it working.

In the backoffice this is Umbraco's own **Redirect URL Management** dashboard, the
**Redirects** card in Settings (it was in the Content section until story 237),
plus the redirects listed on each page's Info tab. The
tracker's on/off switch there is read-only, matching Umbraco, which deprecated
the endpoint in v17 and made it a no-op in favour of configuration.

## Source control from the backoffice

Optional, like everything else here. Configured, an editor can see what the
repository is missing and send it, without ever meeting git:

```ts
export default defineConfig({
  git: { provider: gitHub({ repository: 'kineco-au/site', token: process.env.GITHUB_TOKEN }) },
})
```

```
GET  <backoffice>/crombolo/api/git/status    where it would send
GET  <backoffice>/crombolo/api/git/diff      what the repository is missing
POST <backoffice>/crombolo/api/git/commit    send it
```

A pull request by default — a schema change arriving as a PR is reviewable, one
arriving on `main` is not; `pullRequest: false` commits straight to the branch.

Over GitHub's REST API rather than a `git` binary, because the CMS image has no
git and should not grow one, and a shallow clone per diff to compare a handful of
definition files would be absurd. The commit is built the long way — blobs, a tree, a
commit, then moving a ref — so the whole change lands as one commit, which is what
a reviewer wants, and a partly-applied change is not a state that can happen.
`GitProvider` is the seam; GitHub is the implementation that ships.

## Members and public access

The site's own code reads and changes members with `site().members` (story 207), within
what `members` in `crombolo.config.ts` allows: [`rendering.md`](rendering.md#members).

Members are content nodes with a sign-in facet: `node` + `content` +
`content_version` + a `member` row, so member types, properties and versioning
are machinery that already exists. The backoffice manages them through the
contract; the front end signs them in through four endpoints of ours, since
Umbraco has no fixed URLs for this (a site writes a surface controller):

|                                  |                                                     |
| -------------------------------- | --------------------------------------------------- |
| `POST /umbraco/members/login`    | `username`, `password`, `rememberMe?`, `returnUrl?` |
| `POST /umbraco/members/logout`   |                                                     |
| `POST /umbraco/members/register` | off unless `allowMemberRegistration`                |
| `GET /umbraco/members/current`   | the signed-in member, or `401`                      |
| `POST /umbraco/members/forgot-password` | `email`, `returnUrl?`: a link to set a password (story 282) |
| `POST /umbraco/members/reset-password`  | `token`, `password`, `returnUrl?`                    |

A form post is answered with a redirect, a JSON post with JSON, so the same
endpoint serves a plain `<form>` in a template and a `fetch` from the page. A
`returnUrl` must be a local path, which closes the open redirect a login form
would otherwise be.

### A member resets their password

Story 282. A member asks with their e-mail address and is sent a link to the site's own
page for setting a password, named in the config:

```ts
members: {
  resetPasswordPage: '/account/reset-password',
  // Optional: the site's own words in place of crombolo's.
  resetPasswordEmail: (member, link) => ({ subject: 'Set your password', text: `…${link}` }),
  // Optional: each limit alone; these are the defaults.
  rateLimits: { forgotPerAddressPerHour: 3, forgotPerIpPerHour: 100, signInPerIpPerMinute: 60 },
}
```

- **The answer is the same for any address,** known or not; the e-mail goes after it.
  The page the form returns to carries `memberResetSent=1`.
- **The link works once, for 24 hours.** Setting the password unlocks the account, ends
  every session and spends every other link sent to the member. Two-factor stays on, and
  they sign in afterwards with the new password. Each reset is audited.
- **A member with no password yet** sets one the same way. **One linked to an identity
  provider** is sent no link: their e-mail says they sign in with that provider.
- **Without a reset page, or with no way to send mail,** both endpoints answer `503` (a
  form comes back with `memberResetUnavailable=1`). Development's log counts as a way.
- **Limits** are counted in the database (`rate_limit_hit`), so every server shares them:
  past an address's limit the answer is the same and nothing more is sent; past an IP's,
  `429` with `Retry-After` (a form comes back with `memberTooMany=1`). Signing in and
  resetting share the per-minute limit, high enough for an office behind one address.
- **The command line:** `crombolo members reset-password <member>` sends the link, or prints
  it where the site cannot send mail; `--password` sets one directly.

On a workspace's site and in a preview, a member a tester's visit made signs in and resets their
password through the same endpoints, for that visit alone, and is sent no e-mail
([actions](actions.md#following-a-journey), story 733).

A session is a signed ticket in a cookie — no server-side session table, so a
load-balanced set needs only the shared signing key (generated once into
`key_value`). The ticket carries the member's security stamp and it is checked on
every request, so changing a password or locking an account ends every session it
had, immediately.

Public access protects a branch by member group or by named member. As Umbraco
does, a protected page is **rewritten** to its login or error page rather than
redirected, so the visitor keeps the URL they asked for; the nearest protected
ancestor governs, and a login page inside the branch it protects still renders.
A rule is part of its page (story 460): set in a workspace it is the workspace's until
the publish, served on the workspace's address, and it moves to another site with the
page's change ([`workspaces.md`](workspaces.md), [`changes.md`](changes.md)).
A template receives the member as a prop:

```tsx
export default function Page({ model, member }) {
    return member ? (
        <Article model={model} />
    ) : (
        <SignInForm />
    );
}
```

`SignInForm`, from `@crombolo/crombolo`, posts to `/umbraco/members/login` and comes
back to the address asked for, which is the protected page's, so a member lands where
they meant to go. It says when a sign-in is refused (`memberLoginFailed=1`) and asks
for the code next when two-factor sign-in is on.

## Signing in through an identity provider

Members and backoffice users can sign in through an OpenID Connect provider
instead of a password (story 031). The two audiences have separate lists, so a
site can sign staff in with Entra and members with AWS:

```ts
import { awsIdentityCenter, defineConfig, entra } from '@crombolo/crombolo'

export default defineConfig({
  backofficeIdentityProviders: [
    entra({
      tenantId: process.env.ENTRA_TENANT_ID!,
      clientId: process.env.ENTRA_CLIENT_ID!,
      clientSecret: process.env.ENTRA_CLIENT_SECRET!,
      emailsVerified: true,
      groups: { map: { '<entra group object id>': 'editor' } },
    }),
  ],
  memberIdentityProviders: [
    awsIdentityCenter({
      issuer: process.env.IDC_ISSUER!,
      clientId: process.env.IDC_CLIENT_ID!,
      clientSecret: process.env.IDC_CLIENT_SECRET!,
      defaultGroups: ['Members'],
    }),
  ],
  allowLocalLogin: false, // staff sign in through Entra only
})
```

**The presets.** `entra({ tenantId, clientId, clientSecret })` knows Entra's
issuer for the tenant, `awsIdentityCenter({ issuer, clientId, clientSecret })`
takes the instance's issuer, and `oidc({ id, name, issuer, clientId, … })`
covers any other provider (Google, Okta, Auth0, Keycloak). They all ask for the
`openid profile email` scopes and read `email`, `name` and, for group mapping,
`groups`. Each one also takes:

| Option | Default | What it does |
| --- | --- | --- |
| `id`, `name` | the preset's | the id in its URLs and in `external_login`; the button text |
| `autoCreate` | `true` | create a member or user for an account nobody has yet |
| `linkByEmail` | `false` | link a first sign-in to an existing account with the same email, if the provider says the email is verified |
| `emailsVerified` | `false` | treat every email from this provider as verified. Entra sends no `email_verified` claim, so set this for a tenant whose emails are your organisation's own |
| `groups` | none | `{ claim?, map }`: claim values mapped to member groups (members) or user group aliases (users), made to match on every sign-in; groups outside the map are left alone |
| `defaultGroups` | none | groups a new account joins |
| `memberType` | `memberRegistrationType` | members only: the type a new member is created as |

| `pictures` | `true` | back-office users only: show the picture the provider has of someone until they set their own (below) |

A group map can name any user group, administrators included.

**Pictures from a sign-in service** (story 868). Someone who has set no picture of their own is
shown with the one their provider has. It is read again at each sign-in, so a change there follows; a
person who sets or removes theirs keeps that, and *Your profile* offers the provider's again. A
provider says where it is with the `picture` claim. Entra has no such claim: with `entra()` it is
read from Microsoft Graph, for which the back office's sign-in asks for `User.Read` as well. Most
tenants let a person agree to that themselves, or have an administrator's consent to it already; where yours asks for
an administrator's approval, give it in Entra under API permissions, or set `pictures: false`,
which asks for nothing more and shows initials.

Sign-in never waits for a picture. The server fetches it afterwards, only over https, never from a
private address, within ten seconds and 5 MB; what can't be had is tried again next time.

**Registering the app.** Give the provider these redirect URLs, with your
site's address (`CROMBOLO_APPLICATION_URL` when it is behind a proxy):

| Audience | Redirect URL |
| --- | --- |
| Members | `https://<site>/umbraco/members/external/<id>/callback` |
| Backoffice | `https://<site>/umbraco/management/api/v1/security/back-office/external/<id>/callback` |

In Entra: an app registration of the web platform, with a client secret. For
group mapping, add the `groups` claim under Token configuration. Its values are
group object ids, which is what the `map` keys are.

**What a sign-in does.**
- The browser leaves with `state`, a `nonce` and a PKCE challenge, carried in a
  short-lived signed cookie. The ID token that comes back is verified with
  `jose` against the provider's published keys: signature, issuer, audience,
  expiry and nonce.
- The account is found by the `external_login` row (provider and subject), so
  a changed email doesn't break it.
- A first sign-in is linked or created as the options say, and a taken email
  is refused rather than published.
- It ends exactly as a password sign-in does. A member gets the member cookie,
  so protected pages and the Delivery API's app sign-in work unchanged; an app
  can send `identity_provider=UmbracoMembers.<id>` to go straight to the
  provider. A user gets the backoffice session, and the login page shows a
  button per provider. `allowLocalLogin: false` makes those the only way in:
  the password form is hidden, and the password and two-factor sign-in
  endpoints answer 403.
- A member with no password shows as External only in the backoffice. A
  provisioning job creates one through `POST /member` by leaving `password` out
  (story `035`). Such a member cannot use the login form — it refuses them as it
  refuses a wrong password, without counting the attempt, so guesses never lock
  out their provider sign-in — until `PUT /member/{id}` sets a `newPassword`.

For a site's own login form, `externalSignInUrl('<id>', returnUrl)` from
`@crombolo/crombolo` is the link.

**Flows, properties and signing out** (story 191). A member provider also takes:

| Option | Default | What it does |
| --- | --- | --- |
| `properties` | none | member property aliases and the claim each takes its value from, at creation and at every sign-in. A claim the token leaves out leaves its property as it is; a list's first value is used; a property the member type lacks stops the boot. The member's name and e-mail are not changed |
| `subjectClaim` | `sub` | the claim the member is linked by. It must never change for a person |
| `cancelUrl`, `failedUrl` | where they came from | pages on this site for a cancelled sign-in (`access_denied`) and any other failure |
| `signOut` | `false`; `true` for `b2c()` | signing out of the site then goes to the provider's `end_session_endpoint` and back. A JSON caller is given the address as `signOutUrl` |
| `flows` (`oidc()`) | none | other flows by name, each an issuer on the same address |

`externalSignInUrl('<id>', returnUrl, { flow: 'signUp' })` starts a flow by name;
an unknown one is a 404. Properties and `signOut` are refused on a back-office
provider. A provider with flows takes no change of issuer from the back office;
a changed client id or secret reaches all of its flows.

### The shop's customer accounts

`shopCustomers()` signs members in with their accounts at the site's shop (story 573):
its issuer and client come from the connector named in `commerce`, so it takes no
settings of its own beyond the ones every provider takes. A connector offering no
customer sign-in, or a site without `CROMBOLO_SECRET_KEY` (the shop's tokens are kept
sealed with it), is refused at start. Its callback is
`/umbraco/members/external/shop/callback`, registered with the shop as any provider's
is. See [`commerce.md`](commerce.md#customers).

### Azure AD B2C

```ts
memberIdentityProviders: [
  b2c({
    tenant: 'contoso', // contoso.onmicrosoft.com; or the tenant's id, with `domain`
    clientId: process.env.B2C_CLIENT_ID!,
    clientSecret: process.env.B2C_CLIENT_SECRET!,
    flows: {
      signIn: 'B2C_1_signupsignin',
      signUp: 'B2C_1_signup',
      resetPassword: 'B2C_1_reset',
      editProfile: 'B2C_1_edit',
    },
    properties: { title: 'extension_Title' },
    cancelUrl: '/',
    failedUrl: '/sign-in-problem',
  }),
],
```

- **In B2C:** a web app registration with a client secret, the redirect URL above
  (`…/external/b2c/callback`), and as redirect URLs too the pages members come
  back to after signing out, which B2C checks. Each user flow returns Email
  Addresses, Display Name, User's Object ID and the attributes `properties` maps.
- **Linked by** `sub`, which is the object id in a user flow; set
  `subjectClaim: 'oid'` for a policy that sends it there. Never by e-mail unless
  `linkByEmail` is set and B2C's addresses are trusted (`emailsVerified`).
- **Forgotten passwords** (`AADB2C90118`) start `resetPassword` and end signed in
  where the member was going.
- **Signing out** sends no ID token, so leave "Require ID Token in logout
  requests" off in the sign-in flow.
- **Moving to Entra External ID** is a change of provider: keep `id: 'b2c'` so
  existing links are found, if its subject is the same object id; otherwise its
  accounts are linked anew.

**Members brought from another site keep their sign-in** (story 432). A member signs in
through a provider by the link between them, the provider's id for them, and never by an
e-mail that matches, so an imported member must arrive linked:

- **Between Crombolo sites:** a members file (`members export`, story 477) carries each
  member's links, sealed, and `members import` makes them. A member the file carries ends
  with exactly its links; a file from before carries none and removes none. A link another
  member here holds is left out, naming both; one to a provider this site does not declare
  is kept, said in the report, and used once the provider is declared.
- **From a property they hold,** such as the B2C object id an Umbraco site kept in
  `aDObjectID`, after any import:

  ```bash
  crombolo members link --provider b2c --property aDObjectID --dry-run
  crombolo members link --provider b2c --property aDObjectID
  ```

  It links each member whose property holds an id and who has no link to that provider,
  a page of members at a time, and may be run again: a member linked already is left, an
  id another member holds is refused, naming both. Run it where the site's database is,
  before members sign in.
- **Seen in the back office:** a member's Info says which providers they sign in with,
  and their id there to the Sensitive data group; `crombolo members show` says the same.
- **Audited:** each link made or removed, naming the member and the provider, never the
  provider's id for them.

**Changing an Entra sign-in without a deploy.** Install `@crombolo/entra` and
add `entraSettings()` to `bundles`. Settings → Advanced → Microsoft Entra then
edits each Entra provider the config declares: tenant, client id and secret,
the sign-in options, group mappings and default groups. A change applies at the
next sign-in on every node, and "Use the code's settings" puts it back. Keeping
a client secret there needs `CROMBOLO_SECRET_KEY` ([`bundles.md`](bundles.md)).

**Locking a provider** (story 305). A provider the back office must not change,
such as one a hosting platform relies on to decide who signs in, is locked:
`locked: true` on `oidc({...})` or `entra({...})`, or, without touching the
site's code, `CROMBOLO_LOCKED_IDENTITY_PROVIDERS` on the server, its ids
separated by commas, or `all`. Either one locks it. A locked provider signs in by
the config alone, ignoring anything stored before it was locked; every change is
refused, naming who locked it; Entra's screen shows it read-only, and "Clear the
changes it ignores" removes what was stored. The boot warns of a locked id the
config does not declare.

**Where a secret goes** (story 305). A client secret kept here is sent only to
the issuer and client id it was set for, and the config's own only to the
config's issuer and client id. Changing the issuer, an Entra tenant or the
client id needs the new secret in the same save ("A new issuer needs its own
secret"); changing them back to the config's drops the kept secret. A provider
that sends somewhere the config did not name with no secret of its own, as an
override from before 0.62 may, signs nobody in until one is set: the sign-in
says it is not available, the boot and the log say why, and the screen asks for
the secret. Every change and reset is audited, with the fields changed and
never a secret.

**Letting a host's tools reach the remote as a person** (story 364). A host
that signs people in through a back-office provider can let its own console or
tooling act on the remote as whoever it has signed in, for 15 minutes at a
time, by exchanging a token the provider issued
([`remote-protocol.md`](remote-protocol.md), "Signing in as a person through a
provider"). It is off until the provider opts in:

```ts
entra({
  tenantId, clientId, clientSecret,
  remoteExchange: {
    audience: '<the API app\'s client id>',
    actors: { '<the console app\'s client id>': 'Acme console' },
  },
  locked: true,
})
```

or, without the site's code, `CROMBOLO_REMOTE_EXCHANGE_PROVIDERS=entra` on the
server, which takes the site's origin as the audience. The boot says which
providers exchange.

- **The audience** is the `aud` the provider puts in the token, and never the
  client id the back office signs in with: the site refuses to start if it is.
  Entra puts an API's client id there, so register a second app, used only for
  the remote and never for sign-in, expose a scope on it, let the host's tool
  request that scope, and name that app's client id as the audience. In that
  app's manifest set `requestedAccessTokenVersion` to `2`: Entra issues v1
  tokens otherwise, which the exchange refuses, and the audit log says so.
  Keycloak, Okta and Auth0 can put the site's origin there with an audience
  setting.
- **Who acted for them** (story 366). The history says which of the host's
  tools it was: the token's `act` (RFC 8693, `{ sub, name? }`) where the
  provider can add it, and otherwise the app the token was issued to, its
  `azp` (Entra's v1 `appid`). Entra can't add `act`, so with Entra it names the
  app. `actors` gives a client id the name the history shows; without one it
  shows the client id.
- **Who it is.** The person is found by `oid` for Entra, whose `sub` differs for
  each app, and by `sub` for other providers (`claims: { identity }` on
  `oidc({...})` names another claim). Each back-office sign-in records it, so
  someone linked before 0.67 signs in to the back office once before their
  first exchange; until then it is refused, and the audit log says why. An
  exchange never creates a user.
- **Lock the provider** the host relies on. On an unlocked one, an
  administrator's change to its issuer, tenant or groups applies to the
  exchange as it does to sign-in.
- **Tokens last** up to 90 minutes at the provider and are accepted once; have
  the tool exchange one as soon as it has it, and never log it.
- **For applying a change** (story 394), `applyAudience` names a second
  audience. A token issued for it exchanges for a sign-in marked as for applying a
  change, which is the only kind `CROMBOLO_APPLY_CHANGES_BY=exchange` lets stage or
  apply one ([`changes.md`](changes.md), "Moving a change without the remote"). It
  is never the ordinary audience or a sign-in client id: the site refuses to start
  if it is, and a token naming both audiences is refused. With Entra, it is a third
  app's client id.
- **Knowing the person on the host's side** (story 372). A host whose back-office
  tools work for people on its own service sets `host.provider` to this provider,
  locked, and each host token then carries `host_sub` and `host_iss`, the person's
  subject and issuer there. The host trusts them only from an installation that
  person may use ([`bundles.md`](bundles.md), "Tools a host provides").
- **The remote can stay off** (story 365). With `CROMBOLO_REMOTE_ACCESS=off`
  the token endpoint, `/crombolo/remote/v1/token`, still answers the exchange
  for a provider that opts in, and the token works on the back office's API;
  nothing of the remote's answers, discovery included, and the boot log says
  so. A host whose tools find the site through their own discovery names
  `REMOTE_API_PATH` from `@crombolo/crombolo`.

## A secret key that was changed

`CROMBOLO_SECRET_KEY` seals what a site keeps secret in its database. What was sealed with one
key can't be opened with another. A site comes to that when its key is changed, or when a command
was run on it with another site's key, as one given a site's folder did before 0.118.0.

`crombolo status`, `health` and `upgrade check` name each thing that can't be opened with the
site's key, and what to do about it (story 1267, `server/src/sealed-here.ts`). `health` also
counts each as an error, so it ends with 20.

| What | What happens until it is put right | What to do |
| --- | --- | --- |
| The signing key | `site key`, `site export` and the rest that sign are refused | `crombolo site key --reseal` or `--new`, below |
| A webhook's typed-in headers | Its deliveries fail, saying why | Type every such header again |
| An extension's secret setting | The extension runs without it | Type it again |
| The e-mail key | No e-mail is sent, and each send says why | Enter it again in Settings → E-mail |
| A sign-in provider's client secret | The provider can't be used, or uses the config's | Enter it again |
| Two-factor sign-in | The app's codes are refused; recovery codes still work | `crombolo users reset-2fa` or `members reset-2fa`, then they set it up again |
| A customer's sign-in to the shop | They are signed out of the shop at their next visit | They need to sign in again |

What is short-lived is left out: a waiting job, a send, a half-filled form. A site with no
`CROMBOLO_SECRET_KEY` at all has nothing to try, so nothing is listed.

**The signing key** has two ways out:

- **`crombolo site key --reseal`**, where you know the secret it was sealed with. That secret is
  typed without echo, piped in, or read from the variable that `--from-env <NAME>` names; it is
  never an argument. The key is sealed again with the site's own secret. It is the same key, so
  the sites that trust it still do. A secret that doesn't open it changes nothing.
- **`crombolo site key --new`**, where you don't. It asks first, or takes `--yes`. Sites that
  trusted the old key refuse this site's files until each is given the new one. The command names
  the sites it knows, from your profiles and from linked workspaces, with what to run on each. A
  site isn't told who trusts it, so there may be others. Files signed before are still taken.

Both are for administrators, and are in the audit log.

## Two-factor sign-in

Backoffice users and members can turn on a second factor: an authenticator app
(RFC 6238 — six digits, 30-second steps, which every app reads), with ten
one-time recovery codes for a lost phone. It needs `CROMBOLO_SECRET_KEY`, since
each secret is kept sealed with it; without the key the option is not offered.

**Users** turn it on from *Your profile*, under *Signing in*:
scan the QR code, enter the first code, and keep the recovery codes shown once.
Signing in then asks for a code after the password; a recovery code works in its
place, once. An administrator turns it off for someone from that user's
two-factor settings in Users.

**Members** have no screen of ours; a site builds its own from these endpoints,
which answer JSON:

|                                         |                                                         |
| --------------------------------------- | ------------------------------------------------------- |
| `GET /umbraco/members/2fa`              | `available`, `enabled`, `recoveryCodesLeft`             |
| `POST /umbraco/members/2fa/setup`       | a new `secret`, its `qrCodeSetupImageUrl` and `otpauthUri` |
| `POST /umbraco/members/2fa/enable`      | `secret`, `code` → the `recoveryCodes`, shown once      |
| `POST /umbraco/members/2fa/disable`     | `code`, from the app or a recovery code                 |
| `POST /umbraco/members/login/2fa`       | `code`, `returnUrl?` — the second step of signing in    |

With it on, `POST /umbraco/members/login` does not sign in: a JSON post answers
`{ "twoFactorRequired": true }`, a form post goes back to `returnUrl` with
`memberTwoFactorRequired=1`, and the code goes to `login/2fa` within five
minutes. A wrong code there adds `memberLoginFailed=1`. An administrator turns
it off with the two-factor toggle in the member's workspace.

A code is accepted a step either side of now, for clock drift, and never twice:
the last step used is recorded. A wrong code counts towards lockout as a wrong
password does. Recovery codes are kept as SHA-256 hashes. Turning it on while
it is already on is refused (`ProviderAlreadySetup` for users, `400` for
members), so a signed-in session alone cannot swap in its own app. Moving to
another app means turning it off with a code from the current one or a recovery
code, then on again, which issues new recovery codes.

## A site as a remote

With `CROMBOLO_REMOTE_ACCESS` set, the site answers the remote protocol
([`remote-protocol.md`](remote-protocol.md), story `107`). It is `off` by
default, and each level takes everything the one before it does (story 167):

| `CROMBOLO_REMOTE_ACCESS` | The site takes |
| --- | --- |
| `off` | nothing |
| `read` | pulls |
| `content` | also bundles of content and media, applied and reverted |
| `all` | also whole-site pushes, and bundles that change content types, views, styles or code |

`CROMBOLO_REMOTE_ENABLED`, the switch this replaced, now stops the site
starting and names the new setting. A developer's `crombolo` can then:
- sign in with a code they approve in the back office;
- pull a sealed, anonymised copy of the site;
- apply a bundle there: `crombolo site apply --profile <name>`, with
  `site runs --profile <name>` and `site revert <run> --profile <name>`;
- push the whole site back. A push to a protected environment needs its own
  permission, and with `CROMBOLO_REMOTE_APPROVALS` it waits for someone else
  to approve it.

**A large change can take minutes to answer.** Publishing, reverting, staging, importing, deleting and
what each of them would do send nothing until they are done. The server doesn't close such a connection
first: a request from somebody signed in, to the back office's, the remote's or the content API, is waited
for up to an hour (story 1237). A visitor's request, and one from nobody signed in, keeps the server's usual 10
seconds without a word. A proxy or load balancer in front of the site has a limit of its own, often 60
seconds: raise it where changes are large.

**Making, publishing and reverting a change don't depend on that limit** (story 1257). The back office and
`crombolo` ask for a job and then how it went, every two seconds, so no connection is silent for long.

- In the back office a line says that it goes on, and the page may be left. The command shows what it is doing,
  asks on through a restart of the site, and stops waiting after 30 minutes (`--timeout`). The work goes on.
- `crombolo jobs list --profile <name>` lists yours of the last day, and `crombolo jobs show <id> --profile <name>` how one went.
- One whose server stopped is called failed within a minute, and then nothing was changed. One that was
  committed is done, whatever became of its server.
- A last approval, and a send past every approval, is approved first and published next (story 1262). Where the server
  stopped between the two, the next one publishes the workspace within minutes, or sends it back saying why.
- A server that is stopped finishes the changes it has in hand first. Give it time before it is killed.
- On SQLite, a site still serves the pages it has drawn already while a publish that is a job runs. What needs the
  database, a save among it, waits until the publish is done.
- A proxy that filters headers has to let `Prefer` and `Crombolo-Job` through. Without them the request is answered on
  its own connection, as before.

Importing and deleting, a site before 0.118.0 and a client that doesn't ask for a job still wait on the connection. When
that closes first, the work goes on at the site, whatever the screen or the command says of it: look at *Changes*,
`crombolo workspace list` or `crombolo changes` before trying again.

The permissions are under "Moving whole sites" in a user group. A bundle of
content needs Push, and Push protected as well on a protected environment. A
whole-site push, or a bundle that changes content types, views, styles or code,
also needs "Change a site's structure and code"
(`Crombolo.Remote.ApplyTypes`). Installing a bundle, or a bundle whose code
changes the site's files, needs "Install code on this site"
(`Crombolo.Remote.InstallCode`) too, which administrators hold only when a
group gives it to them (story 241): give it to a group of its own. The health
check "Installing code" names who holds it. People
see the terminals signed in as them under **Signed in as you** in their
profile, and sign them out there. Each pull and push is a job, so a
load-balanced set needs no stickiness: the job's state is in the database and
its file in the media store. Run `bunx crombolo-remote-conformance <url>
--token <token>` to check a remote against the specification.

From the developer's side (stories `108`, `352`):

```bash
crombolo profile add default https://example.com --env production   # in ~/.crombolo/profiles
crombolo profile add copy --path ~/dev/example-copy                  # a site folder
crombolo login --profile default                                     # a code to approve in the back office
crombolo pull [--from <profile>] [--to <profile>] [--anonymised] [--media-info-only | --lazy-media]
crombolo push [--from <profile>] [--to <profile>] [--force [--auto-approve]] [--media-info-only]
```

- **Profiles** are the person's own, in `~/.crombolo/profiles` (or
  `CROMBOLO_PROFILES_FILE`), one `[name]` section each, with a hosted site's `url`
  and optional `environment`, or a site folder's `path`. Nothing in a site's
  folder names them, so nothing there is committed. `crombolo profile list`
  shows them, and where each sign-in is kept.
- **Which site:** `--profile`, then `CROMBOLO_PROFILE`, then `CROMBOLO_PROFILE_URL` with
  `CROMBOLO_PROFILE_ENVIRONMENT`, then the `default` profile. The default is used only
  by `site deploy`, `remote trust` and `remote job`, which always act on a
  hosted site, and for the side of `push` or `pull` it fills. A command that can
  act on this folder's site, such as `site apply` or `audit list`, acts on it
  unless `--profile`, `CROMBOLO_PROFILE` or `CROMBOLO_PROFILE_URL` says otherwise.
- **`push` and `pull`** copy one site over another. `push` goes from this
  folder's site to the default, `pull` from the default to this folder's site,
  and `--from` and `--to` name either side, a folder or hosted, so
  `crombolo push --from copy --to staging` works from any folder. Between two
  folders the copy is checked and backed up as `site apply` is, each side with
  the settings in its own `.env` (story 1264); between two
  hosted sites it passes through this machine, media included.
- **`pull`:**
  - In an empty folder it starts the site, as `start --from` does. In a
    folder that holds a site it replaces it, after saying what will be
    recycled; it asks first unless `--yes` is given.
  - The copy is sealed, with the content as the site has it, or anonymised with
    `--anonymised` (story 478); either needs only the Pull permission. It never carries
    members or users: `members export --profile` and `users export --profile` take them.
    The passphrase is made for that one pull and never shown.
- **`push`:**
  - It shows what it would recycle and remove on the remote first.
  - A protected environment needs `--force` and its name typed back
    (`--auto-approve` skips the typing), and the remote may still hold the
    push for someone else's approval.
- **Media by reference:** `--media-info-only` moves media one file at a time,
  only what changed, and `--lazy-media` fetches each file the first time the
  local site is asked for it.
- **Sign-ins** live in the operating system's keychain, never in the folder.
  On a machine with no keychain, such as a container, they go in
  `~/.crombolo/credentials`, which only its owner can read, and `crombolo
  login` says so. `CROMBOLO_CREDENTIALS=keychain|file` chooses one.
- **Exit codes:** as every command's ([Exit codes](#exit-codes)). The ones a
  pull or push meets most: 3 gave up waiting (the job carries on at the remote;
  `crombolo remote job <id>` watches it again), 4 not signed in or the sign-in
  has lapsed, 7 it would have asked and there is no terminal, 8 the remote
  refused (a permission, a protected environment, an approval declined), 9 the
  remote could not be reached.

### Deploying from CI

A CI job pulls and pushes as a **trust rule** on the site (story 160), proved
by its provider's signed identity token, so there is no password or key to
store in the pipeline.

1. **Add the rule.** An administrator adds it once per site, in **Settings →
   CI access**, or from their own signed-in machine:

   ```bash
   crombolo remote trust add --profile production --name "Deploys" --provider github \
     --repository acme/site --branch main --may push --may push-protected \
     --may apply-types
   ```

   `push-protected` lets the job change a protected site, such as production,
   with nobody approving it. Leave it out to keep that for people.
   `apply-types` is what a whole-site push needs on top; a job that only
   applies bundles of content can do without it.
   A job that runs `site deploy` needs `apply-types` and `install-code`
   too: the deploy makes a change and publishes it. It needs
   `apply-changes` only to publish any other change.
2. **GitHub Actions:** give the job `permissions: id-token: write`, name the
   site with `CROMBOLO_PROFILE_URL`, then run the CLI as usual:

   ```yaml
   permissions:
     id-token: write
     contents: read
   env:
     CROMBOLO_PROFILE_URL: https://example.com
     CROMBOLO_PROFILE_ENVIRONMENT: production
   steps:
     - uses: actions/checkout@v4
     - run: bunx crombolo push --force --auto-approve
   ```

3. **GitLab CI:** declare an identity token named `CROMBOLO_ID_TOKEN` for the
   site's address:

   ```yaml
   deploy:
     variables:
       CROMBOLO_PROFILE_URL: https://example.com
       CROMBOLO_PROFILE_ENVIRONMENT: production
     id_tokens:
       CROMBOLO_ID_TOKEN:
         aud: https://example.com
     script:
       - bunx crombolo push --force --auto-approve
   ```

   A self-managed GitLab is trusted once the site names it:
   `CROMBOLO_REMOTE_OIDC_ISSUERS=https://gitlab.example.com`.

**How it behaves:**
- **Choosing the sign-in:** the CLI uses the job's identity when it has one,
  and a person's `crombolo login` otherwise. It keeps the token in memory
  only.
- **What it may do:** a job's token acts as its rule, which can never approve
  pushes or manage CI access.
- **Revoking:** disabling the rule stops the job at once.
- **One token per GitLab job:** a GitLab job's identity token is exchanged
  once and lasts 15 minutes. A longer GitLab job needs a second job, while
  GitHub asks for a fresh one each time.

## Scripting the command line

Every command takes `-o json` (or the older `--json`): its result is one JSON
document on stdout, and everything else — progress, warnings, questions — goes
to stderr in either mode. That includes the site's own log, which some commands
write to as they work, `crombolo workspace` among them; `CROMBOLO_LOG_TO_CONSOLE=false`
leaves it out. `crombolo start` is the exception: it serves the site, and logs as
[`logging.md`](logging.md#the-console) says. Text stays the default when the output is piped, so
nothing that reads it today changes. `crombolo schema` describes every command
for a machine as a [clispec](https://clispec.dev) v0.3 document: its arguments,
whether it changes anything, what it prints, how it fails. `crombolo schema
site apply` narrows it to one. It reads no site, no network and no sign-in.

A command that would ask first refuses at once when there is no terminal, with
`confirmation_required` and the flag that answers it (`--yes`, or `--auto-approve`
for a protected push); it never waits on stdin. `--dry-run` on `extension purge` and
`push` says what would go and changes nothing. `admin reset-password --stdin`
reads the new password from a pipe, so it never sits in shell history.

### Signing in from the command line

Story 350. `cliAccess` in `crombolo.config.ts`, or `CROMBOLO_CLI_ACCESS`, says whether a
command may change the site with nobody signed in:

| Level | Default | What it does |
| --- | --- | --- |
| `open` | in development | Commands run without a sign-in, recorded as the command line (`CROMBOLO_ACTOR`, else the account); someone signed in acts as themselves |
| `sign-in` | when `NODE_ENV` is `production` | Every command that reads or changes the site needs someone signed in, and acts as them |

A production server left at `open` logs a warning when it starts.

**Signing in.** `crombolo login` with no `--profile` signs in to this folder's site through
its running server: it finds the port in `.crombolo/supervisor.json`, which `crombolo
start` writes, then tries the configured port. The person approves a code on the back
office's device page, signed in there however the site signs people in, two-factor
included. The sign-in is a back-office session of its own, listed under "Signed-in
devices", and kept where a hosted site's is (the keychain, else
`~/.crombolo/credentials`), under the site's database: its SQLite file, or its Postgres
host and database, so two folders on one database share it. With no server running,
`login` is refused, saying to start the site: there is no second place that takes
passwords. Once signed in, commands need no server: each checks the session against the
database and renews it while it lasts, which is as long as a back-office session lasts.
One that has ended, been signed out or been revoked is refused, at either level, and never
falls back to the command line. `crombolo logout` ends it in the database; `crombolo
whoami` names the person, the site and its level. A hosted site is always named, with
`--profile`.

**What a person may do.** A signed-in command acts as the person. Pages and media are
checked as the back office checks them: start nodes, per-page permissions, languages and
approvals. `--without-approval --reason <text>` is an administrator's (story 672);
`--skip-approval` is retired. Every other command needs the section
its screen is in, and some are for administrators, as their screens are. The table is
the commands' own `section` and `adminOnly`, from what the Management API and the back
office's own routes ask for (`packages/api-management/src/authorization.ts`); a command
named for a hosted site is checked there instead:

| Commands | Section | Administrators only |
| --- | --- | --- |
| `content *` | Content; `content find` and `content show` need Pages too, or Library for a Library item | |
| `domains *` | Pages | |
| `media *` | Media | |
| `recycle-bin empty\|list\|restore` | Content or Media | |
| `dictionary *` | Translation | |
| `forms *` | Forms | |
| `workflows *` | Content or Workflows | |
| `users *` (not `users sessions`), `users groups list\|show\|export\|sections\|permissions` | Users | |
| `users groups new\|update\|remove` | Users | yes |
| `users sessions [end]` (your own; someone else's is an administrator's) | any | |
| `members *`, `members groups *` | Members | |
| `api-client rotate` | Users | yes |
| `types *`, `webhooks *`, `audit *`, `events *`, `index *`, `seo *`, `cache rebuild`, `health`, `status`, `maintenance status`, `languages add\|update\|remove` | Settings | |
| `site apply\|export\|show\|urls\|key\|runs\|revert`, `extension list\|enable\|disable` | Settings | |
| `site import`, `push`, `pull`, `maintenance pause\|resume`, `keys trust\|trusted\|untrust`, `extension install\|uninstall\|grant\|settings\|purge` | Settings | yes |
| `languages list`, `site deploy`, `remote job`, `remote trust *` | any | |
| `tokens new\|list\|revoke` (always signed in, as a person; `--user` is for administrators) | any | |

**Never signed in.** Starting and recovery (`init`, `start`, `restart`, `upgrade`,
`upgrade check|ledger`, `admin reset-password`), signing in and choosing a site (`login`,
`logout`, `whoami`, `profile *`), and the commands that only work with files: `generate`,
`schema`, `components *`, `assets *`, `site build|check|check-code`,
`bundle digest|sign|verify`, `keys create|list`, `extension build|check|migrate`. Each
command declares `access` (`none`, `site` or `person`), and `tests/cli-access.test.ts`
fails one that declares nothing and pins the `none` list.

**What it does not protect.** Whoever holds the database's credentials can go around the
command line. The level makes every change through it attributed and checked against a
person's permissions; it does not stop someone with the database. Keeping production's
credentials private, and changing a hosted site through `--profile`, is what protects it.

### Command-line tokens

Story 351. A token lets a script or a CI job run commands as the person who made it, for
a site at `sign-in` that nothing unattended can sign in to through a browser. It is not
an identity of its own: everything done through it is that person's, with their
permissions as they are each time it is used, and every audit entry it makes says
"through the token *name*".

| Setting | Default | What it does |
| --- | --- | --- |
| `cliTokens` / `CROMBOLO_CLI_TOKENS` | off | Turns tokens on. Off, none is made and every existing one is refused, but kept |
| `cliTokenMaxDays` / `CROMBOLO_CLI_TOKEN_MAX_DAYS` | 90 | The most days a token may last |
| `CROMBOLO_TOKEN` | — | The token a command acts through, read by the command line |

**Who may make one.** A person in a group that gives "Command-line tokens"
(`Crombolo.Tokens.Create`, `tokens:create` in `crombolo users groups permissions`).
Only the built-in Administrators group has it at first. It is explicit, as "Install code"
is: an administrator holds it only while one of their groups names it. It is checked each
time a token is made **and each time one is used**, so a person whose groups lose it has
their tokens refused, without them being deleted, and giving it back restores them.

**Making and revoking.** `crombolo tokens new --name <name> [--expires <days>]` prints the
token once; `-o json` gives it as `token`. It lasts 30 days unless asked, and never longer
than the site allows. `crombolo tokens list` and `crombolo tokens revoke <name>` act on
your own; an administrator adds `--user <who>` for someone else's. Each takes `--profile`
for a hosted site. The back office has the same: "Command-line tokens" in your profile,
beside signed-in devices, and a Tokens view on a user's screen for an administrator. Only
the token's hash is kept (`cli_token`), and a token starts `crombolo_pat_`, so secret
scanners recognise one. Making, first using and revoking one are audited, under the
person, in the `user` category. Endpoints: `<backoffice>/crombolo/api/cli-tokens` (GET,
POST `{ name, days }`, DELETE `/{key}`), which take a token too.

**Using one.** With `CROMBOLO_TOKEN` set, a command uses it before any stored sign-in: in a
site folder it is checked against the site's database, and with `--profile` it is sent to
the hosted site as the bearer, before the keychain or a CI identity. A token is only ever
taken as a bearer, never from a cookie, so it cannot become a back-office sign-in. It is
refused, each with its own message, when it is unknown, expired or revoked, when its
person is disabled, locked out or removed, when their groups no longer give tokens, and
while tokens are off.

**What a token never does.** It never decides an approval: a workspace's approval in the
approvals engine, or a held push to a protected site. Neither does CI (story 160).

### Running unattended at `sign-in`

A CI job, or a person's own script, that runs commands against a site at `sign-in`:

1. The person it should act as makes a token, for as long as the job needs and no longer:
   `crombolo tokens new --name nightly --expires 30 --profile production`.
2. The token goes into the CI system's secrets, never into the repository.
3. The job sets `CROMBOLO_TOKEN` from the secret, and names the site with
   `CROMBOLO_PROFILE_URL` (and `CROMBOLO_PROFILE_ENVIRONMENT` when it has more than one):

```yaml
# .github/workflows/nightly.yml
jobs:
  nightly:
    runs-on: ubuntu-latest
    env:
      CROMBOLO_TOKEN: ${{ secrets.CROMBOLO_TOKEN }}
      CROMBOLO_PROFILE_URL: https://cms.example.com
    steps:
      - uses: actions/checkout@v4
      - uses: oven-sh/setup-bun@v2
      - run: bun install
      - run: bunx crombolo audit list --category sign-in --since 2026-11-01 -o json
```

The same token works in a site folder of the site's own database, such as a job on the
server: set `CROMBOLO_TOKEN` and run the command there.

A token expires: renew it before it does with `tokens new` and replace the secret, then
revoke the old one. A job that only pulls or pushes whole sites can use a trust rule
instead ("Deploying from CI"), which needs no secret at all.

### A site built from the command line

An empty directory reaches a published, working site without the back office
or an editor (story 180). `tests/integration/hello-world.integration.ts` is the
worked example. CI runs it, one step per test, in this order:

| Step | Command |
| --- | --- |
| Scaffold | `crombolo init --name "Hello"` |
| A page type and its view | `crombolo types new content-type contentPage --at-root --workspace Start --new` |
| Another property | `crombolo types property add contentPage body --type textarea --workspace Start` |
| Put them in the site | `crombolo workspace publish Start --yes` |
| Check | `crombolo types check` |
| The home page | `content/pages/home.ts`, then `crombolo site build --check` and `site apply` |
| Publish | `crombolo changes publish <id> --yes`, with the id `site apply` gave |
| An image in a folder | `crombolo media import <dir> --workspace Pictures --new`, `media move` with `--workspace Pictures`, then `workspace publish Pictures --yes` |
| An administrator | `crombolo admin reset-password -o json` |
| Health | `crombolo health` |
| Serve | `crombolo start`, then `GET /` and the back-office sign-in |

A site no server has ever run is a full site. Opening the database (every
command does) and every schema sync link the built-in Folder media type to the
built-in media types the site has, as a server's start does
(`linkMediaFolders`, `packages/server/src/media-folders.ts`, and the end of
`syncSchema`'s transaction). So images go into
folders by `media move` or by a site's content files from the first command. A schema file that
defines Folder is left to say what Folder allows.

### Running a site from the command line

These open the site's database directly rather than going through the server,
so they work when the site will not boot; in a container, run them with `docker
exec`. Each writes an audit entry, and each takes `-o json`.

**People** (stories 151 and 356) go through the same rules as the Users section, as the
person signed in, or as the command line when nobody is (story 356, D1): someone who is
no administrator sees no administrators and changes none, hands out only the groups they
own, and is refused `users groups new|update|remove`, which are an administrator's:

| Command | What it does |
|---|---|
| `crombolo users list` | everyone the person may see, the built-in administrator too with nobody signed in: groups, state, last sign-in |
| `crombolo users update <who> [--name] [--email] [--group <alias>]… [--remove-group <alias>]… [--ui-language <iso>] [--handle <letters>] [--picture <file> \| --no-picture]` | changes what it names and keeps the rest; a username that was the old e-mail follows a new one where usernames are e-mail addresses. A picture is kept as the square in its middle, without what the file says of the photo. Says what changed, or "no change" |
| `crombolo users remove <who>` | removes someone who has never signed in. Someone who has is disabled instead; yourself, the built-in administrator and the last administrator are refused |
| `crombolo users sessions [<who>]` | the browsers and terminals signed in as you, or as someone else for an administrator: an id, when it signed in, when it was last used and the address. The sign-in this command line uses is marked "this terminal". With nobody signed in, name whose |
| `crombolo users sessions end <id>` | ends one, by the eight characters listed or more; ending this terminal's own is allowed, and `crombolo logout` is the way next time |
| `crombolo users unlock <who>` | clears a lockout and the failed sign-ins |
| `crombolo users disable <who>` / `enable <who>` | stops someone signing in, ending their sessions, and lets them again |
| `crombolo users reset-password <who> [--stdin]` | a generated password, printed, or one piped in; their sessions end |
| `crombolo users reset-2fa <who>` | removes their second factors, for a lost authenticator |
| `crombolo users new <email> --group <alias>… [--name] [--handle <letters>] [--password \| --stdin]` | a user who can sign in at once: `--password` makes a password and prints it once, alone on stdout, `--stdin` reads one. With neither, only on a site with an identity provider to sign in with (story 166) |
| `crombolo users invite <email> --group <alias>… [--handle <letters>]` | creates the user and prints the link they set a password with, for a site with no e-mail |
| `crombolo users groups access show\|set\|clear <group> <page>` | what a group may do on a page and those below, in place of what it may do elsewhere (story 166); see below |
| `crombolo api-client list` | the API clients: the account and groups of each, when it was last used, and what the site's settings use it for (story 166) |
| `crombolo api-client new <id> --group <alias>…` | a client with an account of its own; its secret is printed once, alone on stdout |
| `crombolo api-client rotate [--client <id>] [--old-stops now\|day\|week]` | a new secret for a client, the seeded one when none is named, printed once, alone on stdout; the seeded one's goes in `CROMBOLO_API_CLIENT_SECRET`. With `day` or `week` the old one works until then (story 433) |
| `crombolo api-client remove <id>` | removes a client, ending its sign-ins. Its account is disabled when it has no other, and stays for the audit log. One the settings use is refused |

`<who>` is an e-mail address, a username or a key, in any case.

`reset-password`, `reset-2fa`, `invite`, `new` with a password, and `update` with a new e-mail address are refused to someone without
everything that person has (story 857, `docs/permissions.md`, "Changing how someone signs in").

**Nobody leaves the site without an administrator** (story 356). The user ports refuse a
change, a group change or a removal that would leave the admin group empty, so the back
office refuses it too, as it already refused taking the last person out of the group from
the group's own screen. The site's built-in administrator is never removed.

**A sign-in** is open while its session has not ended and it still has a refresh token to
renew: a browser's (`user_login_session`), or a terminal's, which is a device sign-in
(story 107) and named by the device. Ending one is `AuthStore.endSession`, as a revoked
device's is. The audit entry is `EndSession`, keyed by whose it was, with no address.

**A group's start nodes and owners** (story 356) are kept with each environment's
database, as story 228 settled, so `users groups new|update` set them through the group
screen's own save (`placeGroup`, `packages/server/src/user-admin.ts`):

- `--start-at <page|root|none>`, `--media-start-at <folder|root|none>` and
  `--library-start-at <folder|root|none>`: a place by path or key, `root` for the whole tree,
  `none` for none of it;
- `--owner <alias>`… and `--remove-owner <alias>`…: owners are the group's file's when the
  file names them, and changed there; otherwise the database's (D3);
- the file is changed and applied first, then the database's part. `--no-apply` refuses
  those flags, since the group is not there yet, and `--dry-run` says what both would do;
- `users groups update` with only these flags works on a group made in the back office too;
- `users groups show` shows each, and where each is kept.

**A group on one page** (story 166, `packages/server/src/group-page-access.ts`) is what the group
screen sets there, saved through the same save, for administrators alone:

- `set <group> <page> --permission <name>`… takes the whole list, and `--permission none` allows
  nothing. It takes the permissions of a page, `pages:read` to `pages:public-access`; those on
  single fields stay in the back office.
- It holds for the page and those below, up to one with permissions of its own, which keeps them.
  `show` and `set` name those pages, and `show` says which page above sets what holds.
- `clear` takes it off the page, which then goes by the nearest page above, or by the group's own.

**API clients** (story 166, `packages/server/src/api-clients.ts`) are the service accounts of
[`backoffice-hosting.md`](backoffice-hosting.md#service-accounts), for administrators alone. An id
begins `crombolo-back-office-`, put before it when it is left out. The client
`CROMBOLO_API_CLIENT_ID` names is not removed, as the next start would make it again.

With `--profile`, `users new|invite|update|remove|sessions|sessions end`, `users groups update`,
`users groups access` and `api-client` act
on a hosted site through the remote protocol's `users` routes, as the person signed in to
it; CI is refused. On a hosted site `users groups update` takes only the start node and
owner flags, since a group's name, sections, permissions and languages are in the site's
files. `users groups new` takes no `--profile`: a group is made in the site's files.

**The running site** (story 152):

- `crombolo index list` shows what each search index holds, what answers it and whether it
  responds, what is waiting for it, and whether site search is ready, reloading, setting up or
  not responding. With `--profile` both act on a hosted site, where a rebuild is queued. `crombolo index rebuild [InternalIndex|MembersIndex]` indexes
  everything again. The index is in the database, so one rebuild serves every
  node, and search keeps answering meanwhile; `--queue-only` leaves the
  indexing to the running site.
- `crombolo cache rebuild` asks every node to rebuild its published cache. It
  writes a cache instruction, as an editor's save does, stamped as the command
  line so no node passes it over as its own; each node acts at its next poll.
  Only the database has to be reachable.
- `crombolo health [--group <name>]` runs Settings › Health Check, and exits 20
  when a check fails, for a monitor or a deploy to gate on. A type file that would
  stop the next start is named as a warning, which exits 0 (story 1285,
  [`diagnostics.md`](diagnostics.md)).
- `crombolo recycle-bin empty [--content|--media] [--older-than <days>]`
  deletes what is in the bin for good, media files included, asking first unless
  `--yes`; `--dry-run` lists it. An item's trash date is recorded from 0.16.0
  (migration 042); `--older-than` keeps one trashed before that, and says how
  many it kept. What you may not open stays too, and so does a page with one below it that you may not open or delete (story 1250): both are counted, not named (`hidden`, story 989).

**Moving, copying, sorting and deleting** (story 165), through the same
operations as the backoffice, as the person at the command line, or on a hosted site with
`--profile` (story 831), as the person signed in there:

| Command | Does |
| --- | --- |
| `crombolo content move <page>… --to <page\|/>` | moves pages and their branches; `/` is the top level |
| `crombolo content copy <page> --to <page\|/> [--descendants]` | a draft copy with a free name, and its branch with `--descendants`: refused, saying how many, if you may not read or copy one of its pages |
| `crombolo content sort <parent\|/> <child>…` | the children named first, in that order; the rest keep theirs after them |
| `crombolo content delete <page>…` | to the recycle bin; `recycle-bin empty` deletes for good |
| `crombolo media move <item>… --to <folder\|/>` / `media delete <item>…` | the same for media |

A page is named by its path or its uuid, and a child of `content sort` by its
name under the parent too. Every item is checked before any is written: one
that cannot go where it is asked (a type its new parent does not allow, a page
below itself) stops the lot, and the failure lists each one and why.
`--dry-run` says what would change. Each change is in the audit log under the
operator's name, and a move records the redirects an editor's move would. An
item already where it was asked to go is reported unchanged.

**One language of a page** (story 862): `content update` and `content block add`, `move`, `remove`
and `update` with `--culture` change that language and leave the others as they were.

- **Someone whose groups allow only some languages** can change a page that has others. Another
  language is refused. A value every language shares is refused
  where their groups leave those alone, and another language's words in a shared block always.
- **A mandatory language** not yet published has to be published first, as in the back office.
- **`content publish`, `unpublish` and `bring-back`** without `--culture` act on every
  language too, so someone limited to some has to name one (story 887).
- **`content rollback`** is refused where it would change a field you may not, naming it, `--dry-run` too. The rest goes back alone (story 991).

**What you may read** (stories 831, 863, 894, 905): signed in, these commands name only what you may open, in a site's own
folder as on a hosted site. What is outside your start folders, or that your groups may not read, is *not found*
and isn't counted by `content find`. With nobody signed in, the command line in the folder reaches everything.

- **`--references`** counts what uses an item that you may not open without naming it: *Used by 3 pages and 2 you may
  not open.* `-o json` gives `total`, those among them, and `hidden`, how many they are.
- **`content export --all`** is refused unless you may open all it writes. With `--root`, a page you may not open is left
  out with those below it, and how many is said.
- **A wrong path** suggests only names you may be told, in every command that suggests one, and a path to something you may not
  open is answered as one that isn't there.
- **Host names:** `domains list` names the pages you may open and counts the rest, `hidden` in `-o json`. `domains set` and `clear`
  take a page you may open, and need *Culture and hostnames* there. `domains undo` needs it on every page it changes, and
  `domains apply` on every page there is. `set`, `clear` and `undo` apply the whole file, as a boot does.
- **`users groups access`** names the pages below with permissions of their own that you may open, and counts the rest, `hidden` in
  `-o json`. **`entries show`** says *from a page you may not open*.
- **`media folder new`** outside your start folders is refused the same whatever is there.
- **The recycle bin** is for who starts at the top, pages and media each by their own start folder.
- Someone with the site's folder can read its database anyway: this is one answer everywhere, not a barrier.

**Changing a hosted site's content** (story 831): every command that makes, changes, publishes or
removes content takes `--profile` and `--env`: `content new`, `update`, `publish`, `unpublish`
and `bring-back`, those above, blocks, menus, blueprints, `content check`, the
`dictionary` commands and `recycle-bin empty`. `--workspace` names a workspace there. Each does what
it does in a site's own folder, and says the same.

- **The site has to offer it.** One on an older crombolo is told apart before anything is sent.
- **A lost connection** is asked again once by the command itself where that is safe, saying so.
  Otherwise it says the change may have gone in, and which command shows whether it did.
- **`content check --repair order`** gives items that share a place in the order one each, on a hosted site too (story `1146`,
  [Checking the content](diagnostics.md#checking-the-content)).
- **CI cannot do any of this,** as each acts for a person. `content check`, `dictionary list` and
  the other reads it may.

**Undoing a change** (story 353): a page's history, rolling it back, keeping a
version, and the recycle bin, here or on a hosted site with `--profile`, as the
person signed in to it. Each goes through the operations the back office's Info
view and recycle bin use, so permissions, approvals and the audit log are theirs.

| Command | Does |
| --- | --- |
| `crombolo content history <page> [--workspace <name>]` | its versions, newest first: when, who, saved or published, and which is current, live and kept; with `--workspace`, Main's and the workspace's own, each marked *Main* or *This workspace* (story 691) |
| `crombolo content history show <page> <version> [--diff]` | that version's name, in each language it had, and its values and blocks, as `content show` gives them; `--diff` only what differs from the draft |
| `crombolo content rollback <page> <version> [--dry-run] [--workspace <name>]` | makes the version what the page has in the workspace, saying first what else that changes where the page type has changed since; `--dry-run` stops there. It goes live as the workspace is published (stories 691, 1120) |
| `crombolo content history keep <page> <version> [--off]` | keeps a version from cleanup, or stops keeping it |
| `crombolo recycle-bin list [--content\|--media\|--library] [--older-than <days>]` | what is in the bin: name, when, by whom, where it came from, and what it would come back without: its type, or what it uses that is in the bin too (story 1041) |
| `crombolo recycle-bin restore <item> [--to <parent>]` | puts it back with what was below it. What was deleted with something else is refused, naming what to restore |

- **A version** is named by its key, which `content history` prints, or by
  `previous` (the one before the draft) or `latest-published`. A version is the
  whole page, in every language, so these take no `--culture`.
- **Who** is the person who saved it, or "the command line or the site" for a
  version no person made: a command run at `open` with nobody signed in, a
  schedule, a job. "By whom" in the bin is read from the audit log's `Trash`
  entry, so it is blank once retention has removed that.
- **Each item goes by itself** once it has been in the bin for `CROMBOLO_RECYCLE_BIN_DAYS`, 30 unless
  the site says otherwise (story `1152`). `recycle-bin list` says when, as `goesAt`: null where that is
  off, or on a site before 0.118.0. A day that has passed is of something an open change restores, an
  open workspace has edited (story `1329`) or the site protects. No command starts it: the server does it every hour, not while editing is paused.
  Before an upgrade, `crombolo upgrade check` says how many items are there and from when they go
- **An item in the bin** is named by its key, by the path it was at
  (`/Home/Visit us`, `library:/Offers/Winter`), or by its name alone when only one item has it.
- **The Library's items and folders** are listed and restored too (story 930), a folder with all in it. A hosted site needs the
  `library-recycle-bin` capability for them: asked with `--library`, one without it says it needs a newer crombolo, and
  a plain `list` leaves them out. `recycle-bin empty` empties theirs too (story 944), with `--library` theirs alone. What it
  deletes comes back with the change that put it in the bin reverted, as when the back office empties it. A hosted site needs `recycle-bin-empty-library`: one without it is left as it is unless `--content` or
  `--media` is named. Someone who may empty the others and not the Library’s is told that it stays.
- **Where it goes back to** is where it came from. When that place has been
  deleted, or is in the bin itself, restoring is refused, saying so, unless
  `--to` names another (`/` for the top level). Restoring a large media branch
  happens in the background on a hosted site, and the command follows it to the
  end.
- **On a hosted site** a page, a version's place and `--to` are named by uuid.
  The site needs the `content-history` and `recycle-bin` capabilities
  ([`remote-protocol.md`](remote-protocol.md)); one from before them is refused,
  saying it needs a newer crombolo. CI cannot do any of this, as each acts for a
  person.
- **The audit log** records `Rollback` and `Restore` as it does for the back
  office. Keeping a version is not recorded, in either.

**Members from the command line** (story 354): members, their groups, and who may
see a page, here or on a hosted site with `--profile`, as the person signed in to it.
Members are saved through the member port the Members section uses, and a page's
access through the operations its public access dialog uses, so their rules are the
back office's.

| Command | Does |
| --- | --- |
| `crombolo members list [--group <name>] [--type <alias>] [--find <text>]` | login, e-mail, name and type, and "not approved", "locked" or "signs in through a provider" where they apply; `--limit` and `--offset` page it |
| `crombolo members show <member>` | everything the Members section shows: type, groups, sign-in, second factor, and values as `content show` gives a page's |
| `crombolo members new <email> --type <alias> [--login] [--name] [--group]... [--set]... [--set-file]... [--stdin]` | a member, approved; a password from `--stdin`, or none |
| `crombolo members update <member> [--email] [--login] [--name] [--set]... [--unset]... [--group]... [--remove-group]...` | changes what is named, and keeps the rest |
| `crombolo members approve\|lock\|unlock <member>` | each saying "no change" when it was so already; unlocking clears the failed sign-ins |
| `crombolo members reset-password <member> [--password [--stdin]]` | a link to set a new password, sent, or printed where the site cannot send mail (story 282); with `--password`, a new password made and printed once or read from `--stdin`, their sessions ended |
| `crombolo members reset-2fa <member>` | removes their second factor, for one who lost their device |
| `crombolo members remove <member> [--yes]` | removes them for good, with their groups and sign-ins; asks first |
| `crombolo members groups list\|new <name>\|remove <name> [--yes]` | the groups, with how many members each has and the pages that name it |
| `crombolo members groups add\|leave <member> <group>` | puts a member in a group, or takes them out |
| `crombolo content access show <page>` | the groups or members a page is for, its sign-in and no-access pages, or that an ancestor's rule protects it, or that it is open to everyone |
| `crombolo content access set <page> (--group <name>... \| --member <login>...) [--login-page <page>] [--no-access-page <page>] [--workspace <name>]` | makes the page, and those below it, for them |
| `crombolo content access clear <page> [--workspace <name>]` | removes the page's own rule |

- **In a workspace.** `content access set|clear --workspace <name>` changes the rule in
  that workspace's copy of the page, opening the workspace when no open one is named so; a
  page a workflow covers is changed only this way (story 669). With `--profile`, on a hosted
  site, too (story 683).
- **A member** is named by their e-mail address, their login or their key,
  whatever the casing. Their login is their e-mail address unless `--login` gives
  another. With no password a member signs in only through an identity provider,
  and `members new` says so.
- **Values** are in the shorthand `content new` takes, converted by each property's
  editor. A value marked sensitive is shown and changed only by someone in the
  Sensitive data group. With nobody signed in, at `cliAccess: open`, the command line
  sees and changes every value: whoever runs it holds the database anyway. A save by
  someone outside Sensitive data keeps the values withheld from them, in the back
  office too.
- **A link, or a password.** `members reset-password` sends the member the link to the
  site's reset page (story 282), or prints it where the site cannot send mail, and refuses
  a member who signs in through a provider. `--password` sets one, as the Members section
  does, printed once for you to pass on, or from `--stdin`.
- **Members held by the live site** (`liveSite`, stories 444, 545): every command above
  works on that site's members (story 448), here, on a hosted site
  with `--profile`, and on this site's database with no server running, by the account in
  `liveSite.client`. Each write is in that site's audit log as the person who ran it,
  through the account, where it lists the account in `members.actorsFrom`. A member is
  found there by key, or by e-mail address or login matched exactly through its member
  filter; `members groups list` counts each group's members there; `members show` lists
  the providers they sign in with as that site knows them
  (its remote's `members-held/members/{key}/sign-ins`, story 542). `members reset-password`
  asks that site to send the link, by its mail to its reset page
  (`members-held/members/{key}/reset-link`, for a principal with Members there), and prints the link it hands back where it can't send. `content access` keeps
  its rules here, naming that site's groups and members. While that site isn't answering,
  each command says "Members are kept at <site>, which isn't answering." and changes
  nothing; a refusal there is said in its words. `members link` runs there, against its
  members and the member identity providers it declares
  (`members-held/members/link`, for a principal with Members there), and
  prints the report it answers; each link is in that site's audit as the person.
- **Member groups** change the database: each environment has its own.
  `members groups rename <name> <new name>` renames one, as the back office does (story 166). It keeps
  its members and the pages and media it opens (story 850). Where another site holds the members and would leave its own
  pages naming the old name, it says so and asks first, unless `--yes`. The site's own code and
  settings are not rewritten: `crombolo health --group Content` names what still has a name no
  group has. A group `members.groups` in the config names that doesn't exist is an error there and in the log
  at each start: the site starts, and its code can't add members to that group.
  A page's rule names a group by its name, so removing a group drops it from every
  rule that names it, and a page whose rule named only that group is then open to no
  member: `members groups remove` lists those pages and asks first, unless `--yes`.
- **A page's access** names member groups or members, never both, and at least one,
  with a sign-in page for someone not signed in and a no-access page for a member it
  is not for. A page with a rule of its own keeps the pages a change leaves out. It
  needs the Public access permission on the page, and it is this site's alone: no
  content file carries it, so it is set on each site ([`schema-as-code.md`](schema-as-code.md)).
- **On a hosted site** a page is named by its uuid. The site needs the `members` and
  `public-access` capabilities ([`remote-protocol.md`](remote-protocol.md)); one from
  before them is refused, saying it needs a newer crombolo. CI cannot do any of this,
  as each acts for a person.
- **The audit log** records each change to a member or a group by its key, with the
  person who made it: never the member's name, e-mail address or values. A page's
  access is recorded as the back office's is, `AddPublicAccess`, `SetPublicAccess` or
  `RemovePublicAccess`.

**Content files** (stories 163 and 167): `crombolo site build --check`,
`site apply`, `content export` and `start --bundle .` turn a site's
`content/` directory into content through the import, three-way on every apply
([`bundles.md`](bundles.md#content-files)).

**The audit log** (story 156): `crombolo audit list` pages it newest first,
and `crombolo audit stream [--follow]` ships it as NDJSON to a log store. Both
read without writing, locally or from another site with `--profile`
(`audit-log.md`, "Reading it").

**Media in bulk** (story 153): `crombolo media import <dir> [--under <folder>]`
makes a media folder for each directory and an item for each file, typed by its
extension as an upload is, through the same upload path. Run it again after a
stop: a file already there with the same bytes is skipped, and one whose bytes
differ is reported and left. `--dry-run` says what it would create. `crombolo
media export [<folder>] --out <dir>` writes the files back out as folders, and
run again fetches only what is missing or differs.

Types may be saved while an import runs (story 1074): the files after it go in as the types are by then. Where the media type
that files of one ending were made as is changed or removed, so that the next would be made as another or not at all, the import
stops at that file and names it, with the type. What went in stays: run it again to go on. A script that writes through
`siteDocumentOperations`, `siteElementOperations` and the member operations goes on the same way.

Both take `--profile` for a hosted site (story 845), as the person signed in to it:

- **An import** asks about each file by its hash and sends only those the site has not got, one at a time. A file over
  the site's upload limit is listed as *too large* and the rest go on. With no
  workspace named it is refused before anything is sent: add `--workspace <name>`.
- **An export** holds what the person may open: someone with a media start folder gets that folder.
- **Links** in a folder imported are listed and left. Hidden files are passed over.
- **Names on disk** are plain and lower case (`Lake View.jpg` is `lake-view.jpg`). Two that would be the same have a number,
  `hero-2.jpg`, and one a system keeps for itself starts with `_`.
- **An older site** without the `media-transfer` capability refuses both before anything is sent. CI can do neither.

Where a media type varies by language (story 581), `hero.de-DE.jpg` beside `hero.jpg` is that
item's German file in both, and `--culture de-DE` imports one file as an item's German, or exports
German's files alone. On its own, a file named so is an ordinary item.

**Media already in the library** (story 355): found, shown, changed and given folders,
here or on a hosted site with `--profile`, as the person signed in to it. Changes go
through the media operations the back office uses, so a person's start nodes and
permissions are checked, and each is audited as theirs.

| Command | Does |
| --- | --- |
| `crombolo media list [--under <folder>] [--type <alias>] [--culture <code>] [--workspace <name>]` | the items in a folder, or at the top: type, size, place and the languages each is in, by name; with `--culture`, their names and sizes in that language |
| `crombolo media find --name <text> [--under <folder>] [--type <alias>] [--culture <code>] [--workspace <name>]` | items whose names, in the default language or `--culture`'s, hold the text, anywhere below `--under` |
| `crombolo media show <item> [--references] [--culture <code>]` | its type, folder, file and address, size, dimensions, alternative text, focal point and who can see it; with `--references` the pages, Library items and media that use it, those you may not open counted and not named |
| `crombolo media update <item> [--name] [--alt] [--focal <x,y>] [--file <path>] [--set <property>=<value>] [--culture <code>] [--remove] [--dry-run]` | changes what is named, in `--culture`'s language or the default, a language the item is not in being added; `--culture <code> --remove` takes one away with its file. A new file goes into the same item, so what uses it keeps working; the old file stays with its version |
| `crombolo media history <item> [--culture <code>] [--workspace <name>]` | its versions, newest first: when, who, what each changed, and its file, marked where it is no longer kept |
| `crombolo media history compare <item> <version> [<version>] [--all] [--culture <code>] [--workspace <name>]` | two versions, or one and the current: file, crops, focal point and words |
| `crombolo media rollback <item> <version> [--culture <code>] [--dry-run] [--workspace <name>]` | restores a version, its file with it, in every language or those named |
| `crombolo media history delete <item> <version> [--dry-run] [--yes]` | deletes one earlier version for good, and its file where nothing else has it |
| `crombolo media storage` | how many files are kept for earlier versions alone, and how much they take |
| `crombolo media folder new <path>` | makes the folders along the path that are missing, and nothing when they are all there |
| `crombolo media access show\|set <item>` | who can see and change it, as its Permissions dialog does ([`rendering.md`](rendering.md#protected-media)) |
| `crombolo content show <page> --references` | what uses a page, what you may not open counted and not named |
| `crombolo content inspect <page> [--data] [--activity] [--logs] [--everything] [--timing] [--route] [--problems] [--head] [--workspace <name>] [--culture <code>]` | what drew its draft: components, files, props and times; with `--data`, the values it was given and what else it read; with `--activity`, what the posts of your newest preview of it did; with `--logs`, what it and those posts logged, and with `--everything` Crombolo's information lines too; with `--timing`, what its time went on, by component and lookup; with `--route`, how its address was answered and what a visitor is sent; with `--problems`, what is wrong with its code, exiting 20 for any; with `--head`, what its head says and what is missing from it. Needs Code, and `CROMBOLO_DEVELOPER_TOOLS` on ([`rendering.md`](rendering.md#what-drew-a-page)) |

- **An item** is named by its path (`/Gallery/hero.jpg`) or its key, on a hosted site
  too: the routes resolve the path there.
- **Paging** is `--skip` and `--take`, 25 at a time and at most 100, and says "Showing
  26–50 of 120" when there is more. `-o json` gives `total` and `items`.
- **What uses something** is read from the values as they are, as the back office's
  "Used by" is: a picker, a link, or an image in rich text names it by its key.
- **Alternative text** needs a type whose `altText` is a text box or text area, and a
  focal point an image cropper; a type without them is refused, as `media import`
  refuses it. A file its type does not take is refused, naming the types that would.
- **A replaced file keeps working everywhere**: pickers and links name the item, and an
  image in rich text is shown from its item's file when the page renders
  ([`rendering.md`](rendering.md)).
- **Earlier files take disk space** (story 846). A replaced file stays until its version goes, and
  version clean-up is off unless `CROMBOLO_VERSION_CLEANUP` is `true`, so a library whose files are
  replaced often grows. `media storage` says by how much. To free it, turn clean-up on, which covers
  pages too, or delete versions one at a time ([`data-model.md`](data-model.md#a-media-items-history)).
- **On a hosted site** these need the `media-library`, `media-history`, `media-access` and
  `content-show` capabilities ([`remote-protocol.md`](remote-protocol.md)); one from
  before them is refused, saying it needs a newer crombolo. CI cannot do any of this,
  as each acts for a person.

### Restarting

`crombolo start` supervises the server it starts (story 241). The server runs
as a child process, and a restart is a new child rather than an outage:

1. A new server starts beside the one serving, on the same port (`reusePort`).
   It boots fully before it listens, so it never answers with the page a
   starting site shows.
2. Once it is serving, it takes over. The old one stops listening at once, so
   every new connection reaches the new server, then stops, finishing what it
   was answering first. Both share the port while they overlap, and the kernel
   would otherwise go on handing the old one new connections, so a request made
   just after a restart was reported could be answered by the server it
   replaced.
3. A new server that fails to boot, or is not up within two minutes, is
   stopped. The old one keeps serving, and the failure says why: the last lines
   the new server wrote.

The new server deletes nothing that the old one uses, so the old one answers every page as before until
it is replaced, and goes on doing so when the new one fails (story 1339; [`rendering.md`](rendering.md)).

**What that takes on disk.** `.crombolo/components` holds a copy of `components/` for each version of it
taken in the last hour, and the three newest (`CROMBOLO_COMPONENTS_KEEP`) whatever their age. A restart
with the same components adds none. A copy is 20 MB at the most by default, with its islands' browser code beside it, so ten restarts in an hour,
each with changed components of that size, would hold about 200 MB. What is older goes when a server
starts or takes a new version. If no server starts again, nothing clears it: the folder is safe to delete
by hand with no server of the site running.

**On an instance of 1 GB or less** (story 718) there is no room for two servers. The size is the
container's limit, else `CROMBOLO_MEMORY_LIMIT_MB`. There:
1. The old server takes no more requests, and gets ten seconds to finish those in hand.
2. Once it has gone, the new one starts on the same port. The site is down for about two seconds.
3. A new server that fails to start leaves nothing serving, so `crombolo start` exits with its
   code and whatever runs the site starts it again. `crombolo restart` says that the site is
   stopped, and why.

**What a stop waits for** (story 818). A server that stops, for a restart or for good, also ends the
processes it started: its workspaces', the builds of their islands and its extensions'. Each is asked
to end, killed if it has not within two seconds, and waited for, so nothing finished stays on a
container's list of processes. All of it falls within the ten seconds a server has to stop. A server
that is killed outright, or runs out those ten seconds, can still leave a finished process on the
list. It holds no memory, and `docker run --init` (`init: true` in Compose) clears it.

What starts a restart:
- `crombolo restart`, in the site's directory, or `crombolo restart --profile
  <name>` for another site ([`remote-protocol.md`](remote-protocol.md),
  "Restarting").
- SIGHUP to the `crombolo start` process.

Installing a bundle, or the code a bundle carries, is live after a restart, and
until then `.crombolo/restart-pending.json` says what is waiting. A server that
boots clears it.

The supervisor keeps two files in the site's `.crombolo/`:
- `supervisor.json`: its pid, the serving child's pid, and the port, while it
  runs.
- `restart.json`: when the last restart was, whether it worked, and if not why, with `stopped`
  when that left nothing serving.

It is the same in development, where a restart also keeps the administrator's
password as it is. SIGINT and SIGTERM stop the supervisor and its server
together, with the exit codes a start had before: a second signal leaves at
once. A server that exits by itself takes the supervisor with it, so a
platform's restart policy still sees a crash, and a site leaving because it is short of
memory ("When a site is short of memory", above). `crombolo pull`, which serves the
site it pulled, does not supervise, so nothing restarts it.

### Plugins

One plugin extends the CLI: `@crombolo/cloud`, a hosting plugin for a site on a
hosting platform that offers one (story 158). Add it to the site — `bun add -d @crombolo/cloud` — or
install it globally beside the CLI, and its commands appear as `crombolo cloud
…`, in `crombolo --help`, in `crombolo schema` and on the reference page.
Without it nothing changes; `crombolo cloud` alone says how to add it, and
exits 2 as an unknown command does. The CLI's `package.json` names it under
`oclif.optionalPlugins`, and `packages/cli/src/load.ts` looks for it in the
site's `node_modules`, then beside the CLI; no other plugin is loaded.

A plugin is an oclif package whose commands come from `@crombolo/cli/plugin`,
never from the CLI's internal paths:

```ts
import { BaseCommand, chooseSite, connectSite, hostedFlags } from '@crombolo/cli/plugin'

export default class CloudStatus extends BaseCommand {
  static override summary = 'what the platform says about this site'
  static override flags = hostedFlags
  static override access = 'site' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'single',
    outputFields: [{ name: 'state', type: 'string' }],
  } as const

  async run() {
    const { flags } = await this.parse(CloudStatus)
    const { client } = await connectSite(chooseSite(flags, { mayDefault: true }))
    // …
    return { state }
  }
}
```

Extending `BaseCommand` gives a command the global `-o json`, the failure
envelope and exit codes (`this.fail(kind, message, hint)`), and its entry in
`crombolo schema`, which needs the `spec`. `access` says whether it needs someone signed
in to this folder's site (`none`, `site` or `person`, with a `section` and `adminOnly` as
the CLI's own commands have; "Signing in from the command line" above); left out, it is
`site`. A command on a hosted site is signed in there instead. Its own `package.json` sets
`oclif.commands`, `topicSeparator: " "` and the `cloud` topic. `signIn`,
`discover`, `RemoteClient` and `keychain` are the ones `crombolo login` and
`pull` use, so a sign-in made by either is the other's: a person signs in once.
`chooseSite`, `connectSite`, `hostedOrHere`, `profileFlags` and `hostedFlags`
(story 352, a minor version) choose the site from `--profile` and the
environment as the CLI's own commands do.
`tests/fixtures/cloud-plugin` is a working example, used by
`tests/cli-plugin.test.ts` and never shipped.

### Exit codes

A failure exits with its kind's code, and in JSON mode the last line of stderr is
one envelope: `{"kind", "message", "hint"?, "details"?}`. A check that finds what
it was asked to look for exits with an outcome's code instead, with no envelope:
its findings are its output. `packages/cli/src/errors.ts` is this table.

| Code | Kind or outcome | When |
|---|---|---|
| 0 | | it did what was asked |
| 1 | `internal` | something unexpected |
| 2 | `usage` | an unknown command or flag, a missing argument, a bad value |
| 3 | `timeout` | gave up waiting; a remote job carries on (`crombolo remote job <id>`) |
| 4 | `auth` | not signed in, a lapsed sign-in, or a missing or wrong passphrase |
| 5 | `not_found` | no such remote, environment, page, run, bundle, file or account |
| 6 | `conflict` | someone else is changing it, or it exists with a different value |
| 7 | `confirmation_required` | it would have asked, and there is no terminal |
| 8 | `refused` | findings outstanding, a permission, a protected environment |
| 9 | `unavailable` | the database or the remote could not be reached |
| 10 | `io` | a file could not be read or written |
| 20 | outcome `problems_found` | `status`, `types check`, `components check`, `content inspect --problems` found problems |
| 21 | outcome `blocked` | `site apply --dry-run`, `upgrade check`: a person must resolve something first |
| 130 | `interrupted` | stopped by a signal |

**Changed in 0.15.0.** Before it, nearly every failure exited 1, a refusal before
sending exited 2, and an unknown command exited 0. A script that tested for 1
should test for non-zero, or for the kind it means. Schema-as-code moved from
`crombolo schema …` to `crombolo types …`; the old names still run, with a
deprecation notice, until the next minor release.

## Backing up and restoring

```
crombolo backup --note "before the redesign"     # --keep <n>: how many to keep, ten unless given
crombolo backup list                              # newest first
crombolo restore --last --yes                     # or a name from the list; asks first without --yes
```

Story 637. A backup is one file in `backups/` in the site (`CROMBOLO_BACKUPS_DIR` moves
it), git-ignored and readable by its owner alone, since it holds users' password hashes and
sealed settings. It brings the site back on the same kind of database, history and
workspaces included, which a whole-site file (`site export`) does not.

- **What it holds:** the database, made with `VACUUM INTO` on SQLite, so a write still in the
  write-ahead log is in it, with the site's and bundles' own SQLite files beside it; a
  `pg_dump` in its custom format on Postgres. Then the site's files (`crombolo.config.ts`,
  `package.json`, `domains.ts` and the files beside them; `schema/`, `components/`,
  `content/`, `css/`, `scripts/`, `public/`, `extensions/` and `bundles/`,
  without installs), and the media folder. Media kept in S3 or Azure is not copied: that
  storage keeps its own copies.
- **The secret key stays in `.env`,** which a backup never holds and a restore never changes: a
  file holding both the database and the key would open every sealed setting to whoever
  has it. The backup records a fingerprint of the key, and a restore says when `.env`'s is
  another, as sealed settings would not read.
- **The ten newest are kept,** counting the backups a write takes first: before an upgrade or
  `upgrade check --fix`, an import that writes to Main, a revert, a purge, and a restore, each named by what it
  came before ("before upgrade to 0.105.0", "before site import"). A restore never prunes
  the backup it is putting back.
- **A restore backs up the site as it is first,** so `restore --last` undoes it. It puts the
  database back whole (on Postgres, tables made since are dropped, then `pg_restore
  --clean`), and makes the site's folders and media hold what the backup holds. It is
  refused while `crombolo start` serves the site, and asks first unless `--yes`.
- **Servers still running are named** before it asks (story 1001), wherever they run, by what each
  says of itself in the database every few seconds; looking takes seven seconds where one was seen in
  the last five minutes. `--yes` goes on with them running, and `-o json` lists them as `servers`.
  Each serves what was put back within a minute, whether `crombolo restore` or the host's own
  Postgres tools put it back: a server sees that the last change it read is gone. Visitors get their
  pages meanwhile (story 1073): on Postgres a read that fails as its table was made again is asked again. What is saved
  while the restore runs may be lost, so stop them, or pause editing, where that matters.
  - A `crombolo` command still at work isn't named, as it is no server (story 1111). It loses nothing beneath it either: on SQLite, a
    file that anything has open is put back in place rather than replaced.
  - The files are put back in this folder alone. A server with a disk of its own keeps the types,
    templates and code it has: deploy it again where the backup's are others.
  - On Postgres a save that a running server makes as its tables are made anew may fail. Nothing of it is left: try it again.
  - On SQLite, use `crombolo restore` rather than copying a file over the database while a server
    runs: SQLite may damage a file replaced beneath it. Stop the server first to copy one.
- **A backup is there whole or not at all** (story 952): it is written beside the others under a name that isn't listed, and named once it is done.
- **A restore stopped partway leaves a site that is part one and part the other,** so `crombolo start` refuses to serve it, and says what to run:
  the same restore again, or one of the backup it took first, to have the site as it was. `crombolo health` says so too, under “Work cut short”.
  - **So is every other command** (story 1230), one that only reads too, in the same words and before it does anything. What it read could be of two sites, and what it wrote would be gone once the restore is run again.
    `restore`, `backup`, `backup list`, `health` and `status` go on, change nothing in the site, and say that the restore was cut short. A backup taken then is listed as “partly restored, …”, and never deletes the one the restore took first.
    A command that acts on a hosted site with `--profile` isn't affected.
  - **Where the site asks for a sign-in,** `health` and `status` still ask for one. It is checked without being renewed, so one that ran out is refused, with what to run. `restore` and `backup` need none.
  A server that was running all along goes on, and serves what the database holds by then.
- **No server starts while a restore runs, and no second restore does** (stories 1136 and 1144), from before it takes its backup until it is done. Each is refused with the backup's name and when its restore began, wherever it runs:
  on Postgres the restore holds a lock in the database, and on SQLite a lock file beside it. `crombolo health` says so too, under “Work cut short”. A restore waits up to 15 seconds for a server that is starting.
  - **One that was stopped** has let its lock go. Before it had taken its backup nothing was written, and the site starts. After that a note, `.restoring.json` in its backups folder, keeps servers off until it is run again. On SQLite the
    note is beside the database too, as `<database>-restoring`. One stopped in another container can't be told from one still running for an hour, so the message says that it may be. Run it again at once: that is refused only while it does run.
  - **On Postgres, a server with a backups folder of its own doesn't see the note** of a restore that was stopped, and starts. Run the restore again before you start one.
  - Servers and restores of 0.117 look only for the note in their own backups folder.
- **A change of Main that a server stopped in is finished by the next one** (story 1097), whether of a definition, a workflow, a component or a stylesheet: any server of the site, as it starts or within a minute, puts the
  files in its own folder. `crombolo health` lists it under “Work cut short” until then. One that stays says why the last try failed, such as a full disk
  or a schema store that doesn't answer: put that right, and it is done within a minute. Nothing dismisses it, and until its files are in place no other definition
  or component is saved in Main. A file somebody changed since is left as it is, and named in the log.
- **A server that starts while such files can't be written** goes by the definitions the database has, and says so once in its log, with each file's name. It serves the site, but types can't be changed from it. `/health` stays 200 and counts them, `definitions: { waiting }`, naming none.
  `crombolo types sync` is refused meanwhile, as the files are older than the site. Free the disk, or make the folder writable: they are written within a minute, or by the next start or sync.
- **Run again, it backs up what is there first,** as a server that ran on may have saved work since. That backup is listed as “partly restored, before restore of …” (`partly` with `-o json`), and `before` still names the first,
  the site as it was, which is never pruned for it. Where the stopped restore left a SQLite file that can't be read, it says so and goes on without.
- **A restore that fails before it has written anything changes nothing,** and the site starts as before. On SQLite it first waits for whoever is writing to the
  database, 15 seconds unless `CROMBOLO_LOCK_TIMEOUT_SECONDS` says otherwise, and is refused where they go on, so a busy server never has its file replaced beneath it.
- **Postgres tools:** `pg_dump` and `pg_restore` from the `PATH` when they are as new as the
  server; otherwise, when Docker runs, the same tools in a `postgres:<server major>` image
  (on the host's network on Linux, through `host.docker.internal` elsewhere); otherwise
  refused, naming what to install. `CROMBOLO_PG_DUMP`, when set, takes the backup before a
  write instead, as the operator's own, and `--backup-taken` vouches for one.
- **The site in this folder only:** there is no `--profile`. A backup is the database and the
  files on the machine that has them, so a hosted site is backed up by its host.

## Is every node serving the latest content?

Each node reports the content checkpoint its published cache serves (story
174; `rendering.md`, "Freshness").

- **`/health`** has a `content` block: `checkpoint` is what the node serves,
  `latest` is the latest committed checkpoint, `behind` says whether the node
  lags, and `builtAt` is when its snapshot was built. These are numbers and
  times only, never content.
- **`catchingUp`**, beside it, is true while another server has published types that this one hasn't
  taken up yet, and `content.behind` is then true as well (story 1066). It lasts until the next poll, a few
  seconds. The server still serves, so it isn't drained.
- **The Servers health check** lists what each node serves. It warns when a
  node has served older content than the latest for more than a minute.
- **`crombolo cache rebuild`** waits, 30 seconds by default (`--wait`), until
  every node seen in the last minute serves the new checkpoint, and names the
  ones that do not.

Set `CROMBOLO_NODE_ID` to something stable per node. The default,
`host:process`, changes on every restart, so a restarted node shows up as a new
one and the old row lingers until it ages out.

## Notifications about page changes

An editor chooses, in a page's **Notifications**, which of Umbraco's eleven
actions on it they want to hear about: publish, save, create, move, copy,
sort, move to the recycle bin, restore, roll back, public access and
permissions. A subscription covers the pages under it too, as in Umbraco, so
"create" on a section tells you of every new page in it. Story 045.

- **When.** Every page change records an event in its own transaction, with
  the page's name and place as they were (story 171). That covers the
  backoffice, scheduled publishing, approvals, the command line and a
  user-group save that changes a page's permissions. The dispatcher matches
  each event to its subscribers just after the commit. A crash in between
  loses nothing, because the event waits to be dispatched. The person who
  made the change is never told about it. `crombolo events status` shows what
  is waiting, and `crombolo events retry` sends failed work again
  (`webhooks.md`, "Delivery").
- **The outbox.** Each person's notifications wait a minute in
  `content_notification`, so a save and a publish arrive as one e-mail; a
  branch publish is one line, "and 12 pages under it".
- **Sending.** A job on the nodes that run jobs (`all` and `api`) sends every
  15 seconds. Each person's rows are claimed by one node, so a cluster sends
  each e-mail once. Before sending it checks again that the person is still
  enabled, has an e-mail address and can still see the page; a row that fails
  that is skipped with the reason. A provider that refuses is retried with
  backoff, and after five attempts the rows are marked failed with its error.
  A row a node took and never finished (it died) is retried after 15 minutes.
  Sent and skipped rows are pruned after 30 days.
- **The e-mail** is plain text: who did what to which page and when, a link to
  edit it in the back office when `CROMBOLO_APPLICATION_URL` is set, and why
  the reader gets it.
- **Without e-mail** nothing is queued, the dialog says the site can't send
  e-mail and disables its choices, and the API refuses a new subscription;
  clearing one still works.

## Security

**Hearing of a security release.** On [the repository](https://github.com/kineco-au/crombolo-cms),
choose **Watch → Custom**, then **Releases** and **Security alerts**: GitHub tells you of each. A
release that fixes a flaw opens its [notes](release-notes.md) with a **Security** section, saying what
the flaw let someone do and who has to act. Until 1.0 only the latest release gets fixes, so the
answer is to upgrade to it. [`SECURITY.md`](../SECURITY.md) says how to report a flaw.

The posture is Umbraco's where the contract sets it, and stricter where the
contract says nothing. What is worth knowing as an operator:

| Area                    |                                                                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backoffice sessions     | Reference tokens, stored hashed, in `__Host-` HttpOnly cookies; PKCE is mandatory; a reused refresh token or a replayed code ends the whole session                       |
| `returnUrl`             | Reduced to a local path by `localReturnUrl`, server-side and again in the login page — resolved against an origin, so `/\host` and a tab-smuggled `//host` are caught too |
| Lockout                 | Checked before the password, so a locked account cannot be used to confirm which guess was the real one; a wrong two-factor code counts as a wrong password               |
| Plugin routes           | The endpoints outside the contract answer to the same authority as the operations beside them: Settings for git, schema import and the upgrade findings                    |
| List views              | `collection/document/{id}` and `collection/media` need Read on the parent, so a start node bounds them as it bounds the tree; a child explicitly denied Read is left out of the page and the total |
| Media                   | Content types come from the file name, never from the uploader's header; served with `nosniff` and `Content-Security-Policy: sandbox`, which denies script to SVG and HTML  |
| Member endpoints        | Posts from another origin, a sibling subdomain included, are refused by `isSameOrigin`. These act on a cookie and have no antiforgery token. Registration uses the configured type and a password policy |
| Cookie-signed-in writes | A Management API or plugin-route write signed in by the session cookie must come from this site (`Sec-Fetch-Site`, else `Origin` against the host or `applicationUrl`); a real bearer token is exempt |
| Local login off         | `allowLocalLogin: false` refuses the password and two-factor sign-in endpoints, not only the form                                                                         |
| Preview                 | A draft renders only for an editor who could read the document: the Content section, a start node above it, and Read on it                                                |
| Document patch          | Needs Update on the node, as a save does; paths walk own properties only and refuse `__proto__`, `constructor` and `prototype`                                            |
| Request bodies          | Capped at 32 MiB (`CROMBOLO_MAX_REQUEST_BODY_MB`) rather than Bun's 128 MB default                                                                                        |

Two things follow Umbraco rather than improving on it, deliberately, and are
worth a decision per site:

- **Rich text is not sanitized.** Umbraco's default is `NoopHtmlSanitizer`, and
  `model.html('alias')` renders what an editor stored. A careless or compromised
  editor account is therefore a stored-XSS vector for visitors. Closing this
  properly means choosing a sanitizer, which is a dependency decision rather than
  a default we should pick for a site — link URLs are already scheme-checked, so
  `javascript:` from the link picker does not survive.
- **SVG and HTML may be uploaded** to the media library, as Umbraco's own
  disallow-list allows. The `sandbox` header above is what makes that safe to
  serve; a site wanting them refused outright should narrow the upload settings.

## Behind a CDN

Pages, Delivery API answers and media say how long a browser or a CDN may keep
them, and whether they changed. Story `057`; the policy is
`packages/render/src/cache-policy.ts`.

**Nothing is kept unless the site says so.** Without settings, pages and API
answers carry no lifetime, as before. Three levels, each optional, the narrowest
one set winning:

```ts
// crombolo.config.ts
export default defineConfig({
  cache: {
    maxAge: 60,                 // seconds; 0 keeps nothing
    staleWhileRevalidate: 300,
    types: { newsListing: { maxAge: 10 }, contactPage: { maxAge: 3600 } },
    tagHeader: 'Surrogate-Key', // or Cache-Tag; unset, no tags
  },
})
```

| Level | Where | Applies to |
| --- | --- | --- |
| Site | `cache.maxAge`, `cache.staleWhileRevalidate` — or `CROMBOLO_CACHE_MAX_AGE`, `CROMBOLO_CACHE_STALE_WHILE_REVALIDATE` | pages and API answers |
| Type | `cache.types`, by content or media type alias, in code | that type's pages, API answers and media files |
| Page or media item | "Keep copies for", for a type that composes `cacheFields` (pages) or `mediaCacheFields` (media) | that page or item |

"Keep copies for" offers *Don't keep copies*, *1 minute*, *5 minutes*, *1 hour*
and *1 day*; left empty, the type's or the site's applies. A type opts in as it
does to Search & sharing:

```ts
// components/content-types/article.type.ts
compositions: [seoFields, cacheFields],

// components/media-types/document.type.ts
compositions: [mediaCacheFields],
```

- **A list** — a Delivery API query, `items`, a search — takes the shortest
  lifetime among the pages in it; one that keeps nothing keeps the list from
  being kept.
- **Media files** are `public, max-age=31536000, immutable` unless their item or
  type says otherwise: a replaced file gets a new address, so the bytes at one
  never change. The site's lifetime does not apply to them. *Don't keep copies*
  on an item is for a file that may have to be withdrawn. When the media store
  serves files itself (a bucket or CDN URL), only the redirect carries these
  headers.
- **Nothing personal is kept**, whatever is configured: a page seen by a signed-in
  member, a page in a members-only branch (including the login page a visitor
  sees at its address), a form's answer, a preview, an API answer to a member's
  token or from a non-public API are all `private, no-store`.
- **ETags** on every page and API answer, over the body unless the site
  answers from what was published (below); a matching `If-None-Match` is a
  `304` with no body.
- **Purge tags**, with `tagHeader` set: a page lists its own key and its
  ancestors'; an API answer every page, element and media key in it, and a query
  the page it fetched from; a media file its key; a page that read the shop
  `commerce-product:<id>` and `commerce-collection:<id>` for each item, purged through
  `Crombolo.CommerceProductChanged` ([`commerce.md`](commerce.md), "Freshness").
  Space-separated for `Surrogate-Key`, comma-separated otherwise.

### Keeping and checking: `check`

For a CDN with no purge set up, the recommended setting (story 259):

```ts
// crombolo.config.ts
export default defineConfig({
  cache: { mode: 'check', validator: 'published' }, // or CROMBOLO_CACHE_MODE=check
})
```

Every public page and API answer is then sent
`public, max-age=0, stale-while-revalidate=86400, stale-if-error=604800`:
the CDN serves its copy at once, asks the site in the background whether it
still holds, and keeps serving it for up to a week while the site is down. A
publish is seen at the next check, and a visitor never waits for one.

- **The check costs what the ETag costs.** With `validator: 'published'` it
  is a `304` without rendering (below). With the default, over the body, it
  is a render, so `check` keeps such a copy a minute first
  (`max-age=60`, `cache.checkFloor` or `CROMBOLO_CACHE_CHECK_FLOOR`) and each
  CDN location renders a page at most once a minute. The site says so in
  its log as it starts.
- **Overrides:** `staleWhileRevalidate` (a day) and `staleIfError` (a week),
  at the site or for a type; `maxAge` replaces the `0` or the floor. A
  page's own "Keep copies for" still wins, and *Don't keep copies* still
  sends `no-store`. Private answers stay `private, no-store`.
- **Browsers** get the same header, so a returning visitor's copy is checked
  too, cheaply, and shown while it is. A site that wants the browser to wait
  for the check would add `must-revalidate`; that is not a setting today.
- **When a lifetime is better:** a CDN that purges on publish, through the
  webhook below, can keep copies for long lifetimes and ask the site almost
  never. A page that shows the time is better kept for a short lifetime than
  checked against what was published.
- **Every lifetime** now carries `stale-if-error`, a week unless
  `staleIfError` or `CROMBOLO_CACHE_STALE_IF_ERROR` says otherwise. A site
  that keeps nothing keeps nothing on an error either.

### Checking back instead of purging

A CDN that keeps a copy and checks back with `If-None-Match` is correct with
no purge at all: the site says whether the copy still holds. By default it
finds out by rendering the page and comparing, so a check costs as much as the
page. Story `258` lets a site answer from what was published instead, without
rendering:

```ts
// crombolo.config.ts
export default defineConfig({
  cache: {
    mode: 'check',                  // the CDN checks back each time (above)
    validator: 'published',         // or CROMBOLO_CACHE_VALIDATOR=published
    types: { eventsThisWeek: { validator: 'body' } },
  },
})
```

The ETag is then made from the newest published change, the site's views,
its installed packages, the Crombolo version, and the page and address. Any
publish, unpublish, move, sort, delete, media save, dictionary change, change
to who may see a page, code deploy or upgrade changes every page's ETag, so
menus, listings and breadcrumbs are never left behind. The cost is one render
per page per CDN location after each change, rather than a purge.

- **Only for pages that change with a publish.** A page showing the time, a
  random pick or something fetched from elsewhere would be confirmed until the
  next publish. Give its type `validator: 'body'`, which wins over the site's.
  It is off unless asked for, so nothing changes on upgrade.
- **Delivery API answers** take the same rule, with the query string and the
  headers they vary by in the ETag. An answer holding a form is always over
  its body.
- **Each server remembers** the ETag it last sent for each address and the
  headers that went with it. A check for one it holds is a `304` with the same
  lifetime and purge tags, and a check for one it does not, after a restart or
  on another server, renders once.
- **Who may see a page is still checked**, so a page made members-only is
  never confirmed from the public copy.
- **A check from a signed-in member always renders.** One carrying the
  member cookie (`umbMember<site name>`, `__Host-umbMember<site name>` over
  HTTPS), a preview or a form's answer is rendered as usual.

### Members and a shared cache

A page is the same for a signed-in member as for anyone unless it depends on
them: unless a file it renders mentions `member` (story 263, "Caching,
inferred" in [`rendering.md`](rendering.md)). Such a page carries
`Vary: X-Crombolo-Member`, and every other page carries nothing about members,
so the CDN can share it with everyone. Parts that greet the member are
`'use deferred'` parts, fetched by the browser, private, from
`/crombolo/deferred`.

For that, the CDN sets `X-Crombolo-Member` on each request from whether the
member cookie is present, before it looks for a kept copy:

```vcl
# Fastly / Varnish
set req.http.X-Crombolo-Member = if(req.http.Cookie ~ "umbMember", "1", "0");
```

```js
// a Cloudflare Worker
const member = /umbMember/.test(request.headers.get('cookie') ?? '') ? '1' : '0'
request = new Request(request, { headers: { ...Object.fromEntries(request.headers), 'X-Crombolo-Member': member } })
```

A CDN that cannot set a header should instead pass every request carrying the
member cookie straight through. The answers to members are then always fresh,
and only signed-out visitors share copies. `/crombolo/deferred` is always
`private, no-store`.

### Purging on publish

Not needed when the CDN checks back as above. A purge cuts the time a stale
copy can be served to nothing, at the cost of a hook.

A webhook for `Crombolo.ContentPublish` and `Crombolo.ContentUnpublish` tells the
CDN ([`webhooks.md`](webhooks.md)). Its payload is the page's key; with tags,
purge it and its ancestors, which is every list that could hold it:

```ts
// a bundle's webhook handler, or any receiver
'Crombolo.ContentPublish': async ({ payload, fetch }) => {
  const site = 'https://cms.example.com/crombolo/delivery/api/v2'
  const above = await (await fetch(`${site}/content?fetch=ancestors:${payload.Id}&take=100`)).json()
  await fetch('https://api.cdn.example/purge', {
    method: 'POST',
    body: JSON.stringify({ tags: [payload.Id, ...above.items.map((page) => page.id)] }),
  })
}
```

Without tags, purge everything on publish; with short lifetimes and
`staleWhileRevalidate`, many sites need no purge at all.

## Telemetry

A site can send its traces, metrics and logs to the tool a team already
watches, over OpenTelemetry (story 262). Nothing is sent, and nothing of
OpenTelemetry is loaded, until a collector is named:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.example.com
OTEL_EXPORTER_OTLP_HEADERS=authorization=Bearer%20…   # usually the API key
OTEL_SERVICE_NAME=riverside-bakery                   # the site's name by default
```

or, in code, `telemetry: { endpoint, serviceName }` in `crombolo.config.ts`,
where the variables win. OpenTelemetry's own variables are honoured as its
specification names them, the per-signal endpoints, `OTEL_EXPORTER_OTLP_PROTOCOL`
(`http/protobuf` by default, or `http/json`), `OTEL_RESOURCE_ATTRIBUTES`,
`OTEL_TRACES_SAMPLER` and its argument, and nothing invented beside them. The
Settings section's System information says where it is sent, as which
service, from which role, and never the headers.

- **Traces:** each request (`GET /{page}`, by route template, with its status
  and the page's content type), its render, each database statement under
  it (operation, table, and the text with placeholders, never a value), a
  Delivery API answer, a background job's run, a webhook's delivery and an
  e-mail sent. A webhook receiver is sent `traceparent`, so it can join the
  trace. Every trace is kept, unless `OTEL_TRACES_SAMPLER` says otherwise:
  `parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1` keeps a tenth.
- **An incoming trace** is continued only on a request from one of the
  site's trusted proxies, `CROMBOLO_TRUSTED_PROXIES` or `trustedProxies` in
  code, addresses or ranges such as `10.0.0.0/8`. Any other request starts a
  trace of its own, so a visitor cannot choose trace ids or force sampling.
- **Metrics:** `http.server.request.duration` by route, method and status;
  `crombolo.render.duration` by template; `crombolo.published_cache.lookups`,
  hit or miss; `crombolo.job.runs` and `crombolo.job.duration` by job and
  outcome; `crombolo.webhook.deliveries` and `crombolo.webhook.retries`; and
  `crombolo.job.queue.depth`.
- **Logs:** every line the site logs, with the trace and span it was written
  under, which the log file also records as `TraceId` and `SpanId`. A line
  is sent as its template, `Webhook {webhook} failed: {error}`, never with its
  values.
- **Never sent:** a member, an e-mail address, a form's answer, a query
  string's values or a page's content. Attributes are shapes and ids, and a
  test holds every one to an allow-list.
- **Every role sends**, the worker's included, naming its role as
  `crombolo.node.role` and its node as `service.instance.id`, so a trace that
  crosses a page and a job reads as one.
- **A quiet site sends little:** a statement is a span only under a request
  or a job, and the search index's tick and the queue's upkeep, every few
  seconds, are not traced.

### Datadog

Through the Datadog Agent with its OTLP receiver turned on
(`DD_OTLP_CONFIG_RECEIVER_PROTOCOLS_HTTP_ENDPOINT=0.0.0.0:4318`):

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://datadog-agent:4318
OTEL_SERVICE_NAME=riverside-bakery
OTEL_RESOURCE_ATTRIBUTES=deployment.environment.name=production
```

### Grafana Cloud

The stack's OTLP gateway, from its OpenTelemetry tile, with the instance id
and a token as basic authentication:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-prod-eu-west-2.grafana.net/otlp
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic%20<base64 of instance-id:token>
OTEL_SERVICE_NAME=riverside-bakery
```

### A local collector

OpenTelemetry's own collector, printing what arrives, to see it working:

```yaml
# otel-collector.yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
exporters:
  debug:
    verbosity: detailed
service:
  pipelines:
    traces: { receivers: [otlp], exporters: [debug] }
    metrics: { receivers: [otlp], exporters: [debug] }
    logs: { receivers: [otlp], exporters: [debug] }
```

```sh
docker run --rm -p 4318:4318 -v "$PWD/otel-collector.yaml:/etc/otelcol/config.yaml" \
  otel/opentelemetry-collector:latest
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 bun start
```

## Templates, stylesheets and scripts in the back office

Anyone with Content and its Code place can change templates, stylesheets and
scripts in the back office, in production too. `CROMBOLO_CODE=locked`
stops that (stories 337, 343, 391):
- the server refuses every change to them, through any API;
- the back office shows them read-only, without Create, Rename or Delete.

It is `editable` when unset, whatever `NODE_ENV` says, and Home's System
information box says "Code: Editable" or "Code: Locked". A site can also set it in
`crombolo.config.ts`, as `code: 'locked'`, which wins over the environment, as the file
does for every setting; that fixes it for every environment the site runs in, local
development included, so the environment variable is usually the place for it. Any other
value stops the server, as do the names it replaced, `CROMBOLO_CONTENT_MODE` (and
`contentMode` in the file) and `CROMBOLO_CONTENT_FILES_READONLY`, each naming the value to
set instead, so a site that had locked its files never finds them editable after an
upgrade. The schema has its own switch,
`CROMBOLO_SCHEMA_WRITABLE`.

Reading them, building a bundle and installing one are unaffected. Installing a
bundle's templates has its own rule (story 336): it needs "Install code on this
site".

Set it when the files come from the site's repository, when the site runs in
containers that start afresh, or on several nodes that don't share the folder.
An edit made on one node there reaches only that node, and is lost at the next
deploy. A template is code the server runs, so a site that wants only its
developers to change one should set it.

## A rule that intercepts on the live site

A site's code may replace the rule for where what it wraps in `interceptable` is intercepted
(story 727, [`actions.md`](actions.md#where-to-intercept-a-rule-of-your-own)). The default
never intercepts on the live site; a developer's rule may, by mistake, and the visitor is then
answered as if their email had gone.

- **At a start and each new generation of the views,** the config's rule and each wrapped
  action's are asked what they would answer on the live site, and one that would intercept is
  a warning in the log naming it: `The action account.register would be intercepted on the live
  site by its interceptIn.`
- **`crombolo status`** says the same among its warnings, and `-o json` carries
  `interceptOnLive`: `{ config, actions }`, whether the config's rule would, and each action
  whose rule would, by id. It changes nothing the command exits with. `/health` and the back
  office say nothing of it.
- **Each time one intercepts there,** `crombolo.intercepted` has a warning: `Intercepted "Send
  an email" on the live site, from the action notes.send: a rule for where to intercept
  answered true there`. A rule given to one operation is only found this way.

## Running a cluster

A deployed site is run as well as served: backed up, given content, upgraded.
The commands that do it are the `crombolo` binary's, and the same functions are
exported from `@crombolo/cli` — `backup`, `contentCheck`, `contentImport`,
`contentExport`, `upgradePlan`, `upgradeCheck`, `upgradeFix`, `upgradeRun`,
`pauseEditing`, `resumeEditing`, `editingPaused` — taking a resolved config and
returning results as data, for tooling that drives an environment without a
terminal. The `@crombolo/crombolo` umbrella exports `createServer`, for a host process
that needs the server handle rather than only what `Bun.serve` takes.

### Nodes sharing a folder

Nodes can share `components/`, `css/`, `scripts/` and `public/` on one folder, such
as NFS. A change reaches them through the database, not the folder (story 285): a
file watcher sees nothing another machine writes to a network file system.

- **An import or a revert tells every node,** from whichever process ran it: a
  `site apply` or `import` in a cron job or one-off container, the back office,
  or a push. Nothing restarts. A file section the import did not change is not
  mentioned.
- **What a node does:** it takes a new snapshot of its views, hashes its stylesheets
  and scripts again, and lists `public/` again. It hears within its poll, 5 seconds
  or sooner on Postgres.
- **A slow folder.** NFS clients cache listings and file details, usually for up to
  a minute, so a node can be told before it can see the file. It lists `public/`
  again after 5, 15, 30, 60 and 90 seconds to cover that. A mount that caches for
  longer than that, through `acdirmax` or `actimeo`, needs them lowered, or a new
  file stays unseen until a restart or the next import.
- **Writing a file by hand, or syncing one in,** tells nobody. A new `public/` file
  on a network folder stays unseen until a restart or the next import, and a
  changed stylesheet keeps its old `asset()` address, which answers `404`.
- **A node that lost touch** for longer than instructions are kept, a day, sees that
  it missed some and looks at all of these again.
- **If a node could not be told,** the import still succeeds and logs a warning
  saying to restart the nodes or import again.

### A worker for the jobs

A busy site can run its background jobs on a node of their own (story 223), so a
long import or a nightly export never competes with editors' saves or visitors'
pages. Every job is claimed in the database, so the work moves without moving
any data:

| Node | `CROMBOLO_ROLE` | Serves | Needs |
| --- | --- | --- | --- |
| Editors | `api`, with `CROMBOLO_JOBS=off` | the back office and the Management API | Postgres; the media store; e-mail, for invitations |
| Visitors | `web` | the public site and the Delivery API | Postgres; the media store |
| Jobs | `worker` | `/health` alone | Postgres; the media store; e-mail; the site's components, for e-mails |

- **Starting.** `CROMBOLO_ROLE=worker crombolo start`, or `createWorker(config)`
  from `@crombolo/server/worker` in a host process. A worker never migrates or
  seeds, and refuses a database with migrations pending, as a `web` node does:
  `crombolo upgrade` runs them, once. It needs Postgres.
- **What it runs.** Publishing scheduled changes, the event outbox, webhooks, form
  workflows, notifications, search indexing, the hourly upkeep, and the site's
  and its bundles' own jobs and schedules (story 187). It builds the published
  cache only when a job asks for it, and renders e-mails through the site's
  components. No page, back office or API is mounted; any path but `/health`
  gets a 404 with no body.
- **Leaving jobs to it.** `CROMBOLO_JOBS=off` on the `api` (or `all`) node stops
  that node running them. It still queues them: a save, a route or a named query
  records the work and wakes the worker over Postgres `NOTIFY`, so webhooks and
  search follow a save as quickly as before. The worker also looks every few
  seconds, in case it missed one. `CROMBOLO_JOBS=off` on a `web` or `worker` node
  stops the boot.
- **Its health.** `/health` answers 200 while the worker is current with the
  database. It answers 503 once the database is ahead of it, as an `api` node
  does. It also reports the job it is running and when it last claimed one.
  `crombolo health` gives the troubleshooting report for any node.
- **Stopping and dying.** A worker that is stopped aborts its running job's
  signal and waits ten seconds. If the job hasn't finished by then, the worker
  puts it back in the queue without counting the attempt. A job claimed by a
  worker that stopped answering goes back after two minutes. Either way, the
  next worker to claim it runs it, once.
- **No worker running.** Work queues safely and runs when a worker starts.
  After five minutes with no live worker in `server`, the `api` node:
  - says so in its `/health` (`jobs.waitingSince`), staying 200;
  - shows a warning on Settings → Background jobs, and on `crombolo jobs list
    --profile`;
  - logs one warning.
  Nothing drains, so editors keep working. A node that runs its own jobs, a `web`
  node, and a command run in the site's folder never say it: none of them leaves
  work to a worker.
- **One worker.** The claims make more than one safe, but more than one worker
  is not what this story tested; run one.

A single process (`all`, the default) runs everything as before. `api` plus
`web` without a worker still runs the jobs on the `api` node.

`crombolo start` loads the server package as a whole, so a worker started from
the command line has the back office's code in memory, though nothing of it is
built or mounted. A host that imports `createWorker` from
`@crombolo/server/worker` loads only what the worker uses.

### Background jobs from the command line

Settings → Background jobs (story 187) lists the site's and its bundles' jobs, how
far each got and why one failed, and runs a failed one again. `crombolo jobs` does
the same from the command line (story 359), on this site's database or, with
`--profile`, on a hosted site through the remote protocol's `background-jobs`
routes:

```bash
crombolo jobs list --state failed            # waiting, running, failed or done
crombolo jobs list --owner acme-feeds        # one bundle's, or --owner site
crombolo jobs show 1a2b3c4d                  # what it is, its progress, the whole error
crombolo jobs retry 1a2b3c4d --profile production
crombolo jobs drop 1a2b3c4d                  # takes one that waits out of the queue
```

- **Naming a job.** `jobs list` prints the first eight characters of each id.
  `show` and `retry` take the whole id or a prefix of at least eight that names
  one job; a prefix naming two is refused, listing both.
- **Dropping** (story 751) takes a job that waits out of the queue, so that it never runs; one running, or that
  has run, is refused. It is audited as the person signed in.
- **Who.** The Settings section, as the dashboard needs. On a hosted site, a
  person: a CI token is refused. A retry there needs `CROMBOLO_REMOTE_ACCESS` of
  `content` or more.
- **A retry** is for a failed job only, and starts it again from its first
  attempt. Each node running jobs looks every five seconds, so it runs within
  that on a running site, or when a stopped one next starts. The audit log records
  it as the dashboard's button does, as the person signed in, or the command line. The entry quotes
  what the job failed with, but not of one queued with a form's entry, whose answers that may repeat.
- **One queued with a form's entry** is deleted with it, whatever its state, and an e-mail, a post or a
  call of an extension's function that failed and is no entry's is dropped after a week (story 764).
- **Output.** The states are the dashboard's words. `-o json` gives the stored
  state (`queued`, `running`, `succeeded`, `failed`), full ids and ISO dates, and
  `--fields`, `--limit` and `--offset` work on `jobs list`.
- **Nothing running the jobs.** Only a running node knows, so the warning shows on
  a hosted site only, not on this site's own database.

### Health while the database moves

`/health` is what a load balancer drains on, so what makes it fail is chosen
carefully:

| Node | Behind the database (an upgrade or a schema deploy cut over) | A contract has run past it, or is about to | Editing paused |
| --- | --- | --- | --- |
| `web` | **200**, `readOnly: true` — its reads are still correct as-of its own state | 503, holding | 200 |
| `api`, `all` | 503 — editors must land on a node that can save | 503, holding | 200 |
| `worker` | 503 — it writes, as an `api` node does; its jobs wait for a node that is current | 503, holding | 200 |

The `web` row is what keeps an upgrade invisible to readers. A new node cannot
boot until the upgrade has run, and every old node falls behind the moment it
does; if old renderers drained then, there would be a window with nothing
healthy to serve. An expand-only change — every minor and patch from 1.0,
since a contract may then only ship in a major (`packaging-and-upgrades.md`) — leaves an
old node's reads correct, so it keeps serving until it is replaced. A
contract (a framework contract, or `types purge`) is ledgered as one, and a
`web` node that is behind drains as soon as it sees one ran after it booted.
A node that is behind keeps the pages it has rather than rebuilding them on the
newer schema's say-so (story 636).

**Scheduled times and jobs meanwhile** (story `962`). While editing is paused, and on a server behind the database, no scheduled change is
published. Each is kept and tried again every minute, so it is done within a minute of editing resuming, or by a server that is current. A server
behind the database, whatever its role, takes none of the site's, its bundles' or Crombolo's own background jobs either. It still sends e-mails and webhooks.

### Types published on one of several servers

Story 1066: a type or field published, saved, imported or reverted on one server is taken up by every other within seconds, with no restart. Each shows
the new fields, takes saves, and brings its own copy of the type files to what was published. What a **deployment** brings is not: a server that hasn't
been deployed yet leaves its fields out and takes no saves until it is.

A server that has to be restarted says so (story `1109`). A refused save answers *This server has to be restarted to take the types that were published, so nothing was changed*, `/health` has `restart: true`, and
`crombolo status` and the *Servers* health check name it. A server that is only catching up says to try again shortly. `crombolo types sync`, `crombolo upgrade` and every other command that applies the site's definitions
end with *Restart these servers: …*, and with `servers` in `-o json`. They wait up to seven seconds for each server seen in the last minute to say where it is, as one in development takes the files by itself. In a deploy that
syncs first and then replaces its servers, those are the ones about to be replaced.

- **A template is a file of the site's code.** On servers that share a folder a published one is there for all. A server with a disk of its own gets it with a deploy.
  Until then it draws the older one, and says so once in its log: *These files are older here than the site has published* or *The site has these files and this server hasn’t* (story `1245`). Nothing is taken from the site by it. A workspace opened there has the published files, but changing one of those files in it can't be published from that server without being asked about, as its own copy is older.
- **To take a template away, or put an earlier one back,** make a change of it: delete it in a workspace, `crombolo site import` or `site apply` with `--delete-file`, or `crombolo site deploy` for an earlier text. A server that starts on a folder without the template leaves it on the site’s list, since it can’t tell a file left out from one it never had; so does `crombolo types sync`.
- **The site's config, packages and server code** are not published from the CMS unless the servers share a folder: it is refused, saying why ([`workspaces.md`](workspaces.md), story `1220`). Put them on each server the way you deploy the site. `crombolo site deploy` publishes the rest there, and names what it leaves out.
- **A server that logs *Changed by hand on this server*** has a type file that nobody published. It serves the site and takes content, but types can't be changed from it.
- **Every server has to be on the same release.** One on an earlier release than the server that published stays behind until it is upgraded.

How the two are told apart: `schema-as-code.md`, "Raised by a server".

### Upgrading a site on several servers

Story 636: a release whose steps the last one can follow (expands only) needs
nothing special; the older servers keep serving, read-only, until they are
replaced. A release with a step they cannot follow (a contract) is handled by
`crombolo upgrade` itself, with no restart by hand:

1. Run `crombolo upgrade` from the new release, as for one server. It names
   every server seen in the last minute that runs an older release, and no
   `crombolo` command, which is no server (story 1111). One of 0.117.0 or
   earlier is still named for a minute after it ends.
2. Before the first contract it tells them, and each older server collects its
   holding page (below), stops its background jobs, says so, and from then on
   answers every request with that page: status 503 with `Retry-After`, nothing
   read from the database, `/health` failing with `holding: true`. `upgrade`
   waits until each has said so or stopped being seen (a poll and half a
   minute), then runs the steps. A server too old to know this is named as not
   answering: restart it on the new release. Ctrl-C while it waits changes
   nothing, and the servers serve again.
3. Start servers on the new release; a load balancer sends visitors to them as
   the older ones fail `/health`. Without one, visitors see the holding page
   until the new release runs.
4. Every server on the new release reloads its pages, and the webhook event
   `Crombolo.SiteUpgraded` is raised, for a CDN to drop its copies
   ([`webhooks.md`](webhooks.md)).
5. Stop the older servers. `crombolo status` and the Settings health check name
   any still running.

**Before going back to 0.117.0** (story 1097), run `crombolo health` and wait until “Work cut short” says that
nothing was stopped partway. A 0.118.0 server notes a change of Main in the database until its files are in place, and
0.117.0 doesn't read those notes: what they hold would stay undone until a 0.118.0 server starts again.

**If the upgrade stops before it is finished** (story 966), `crombolo status` and `crombolo health` say so,
and what to do:

- *Stopped part-way:* a step the older servers can't follow has run, so they go on answering the
  holding page. Run `crombolo upgrade` again to finish it.
- *Stopped before it changed anything*, as when its machine went away: the servers on 0.117.0 or later
  serve the site again by themselves within four minutes. Those on an earlier release do once
  `crombolo upgrade` runs again, or a server on 0.117.0 or later has run for as long.

A server answering the holding page runs no jobs, one started meanwhile included. Making its page may take
it a minute; past that it answers the built-in page.

**The holding page** is an ordinary page of the site, chosen in Settings → Content
settings → URLs or with `crombolo seo set holdingPage <page>`; like the not-found
page it may be chosen per hostname or language (`seo.holdingPage` rules in
`crombolo.config.ts`), the most specific winning. Each older server renders it
and fetches through itself what it uses on this site (stylesheets and their
imports, fonts, scripts, icons, public pictures), up to 20 MB a page and 100 MB in
all; files on other sites stay links, and members-only files are left out. With
none chosen, or one that fails to render, a built-in page answers.
`crombolo upgrade holding-page` collects every one as an upgrade would, lists each
with its size and what it left out, and `--to <folder>` writes the copies to open
beforehand.

### `/health` on a site whose members another site holds

With `liveSite` set (stories 444, 545), `/health` has a `members` entry (story 461) saying
whether the live site, which holds them, answers:

```json
"members": { "status": "degraded", "state": "not-answering", "since": "2026-11-29T10:04:12.000Z", "lastAnswered": "2026-11-29T10:03:40.000Z" }
```

- **`status`** is `answering`, `degraded` while that site refuses the connection, fails (a
  5xx) or takes longer than `liveSite.timeoutMs`, or `unknown` before anything has asked it.
  `since` is when it stopped answering, kept until it answers again (null while it does);
  `lastAnswered` is the last time it did.
- **It never fails `/health`:** the node answers 200 throughout, as far as the members go.
  A site whose members another holds runs on its own otherwise, its pages, back office and
  content included; draining it each time the other site sleeps, restarts or is down
  would make that site's outage this one's. Monitoring reads the entry; the Members section
  and the Management API (503) say it to people. A host that wants the stricter rule can
  read the entry and drain on it.
- **It never calls that site** (story 545): the entry is what the last real call heard —
  a member or form entries call, or a check from the back office's live side — through the
  live site's one client, and `unknown` before any. `state` is that call's outcome,
  `answering`, `not-answering` or `refused` (the site answered, refusing this site's
  account). Nothing calls the live site because `/health` is polled, so a live site that
  sleeps when idle stays asleep.

### Pausing editing

```
crombolo maintenance pause --reason "restoring Monday's backup"
crombolo maintenance pause --reason "Deploying" --for 10m     # or --until 2026-11-24T10:00:00Z
crombolo maintenance status
crombolo maintenance resume
```

A flag in `key_value`, read by the write gate inside every editor's write
transaction, so it takes effect on every node at once rather than at the next
poll. Everything an editor does to pages, media, the Library, types, templates, code
and the dictionary is refused, in Main and in a workspace: moving to the recycle bin, deleting and reverting
too (stories 1028 and 1239). Comments, approvals, members, users and settings are not. A command
that changes types, components or settings (`types update`, `components new`, `seo set`) goes ahead too, so that what keeps a site
from starting can be put right; what it saves while a backup is put back may be lost. A refused save is a 409 like any other, naming the reason; a change staged, or
a site pushed, is refused whole with a 503 (story 860). Readers are
unaffected and no node drains; `/health` reports `paused`, with `until`. A content
import writes pages as an editor does, so it is refused too: resume before importing
or pushing. A backup put back replaces the database and is not.

- **A background job that meets a pause waits** until it is over, and it doesn't count as
  a try (story 1028). It then runs from its start, so a site's own job that changes
  content after sending something may send it twice.
- **A pause may end by itself** (story 409): with a time, a pause past it is no pause,
  by each node's own clock, so nothing has to run for it to end, and a caller that
  stalls cannot leave the site refusing saves. Without one, it lasts until resumed.
- **Over HTTP:** `GET <backoffice>/crombolo/api/maintenance` answers
  `{ paused: { reason, until } | null }` (with `by` and `at` for the Settings section);
  `POST` takes `{ action: 'pause' | 'resume', reason?, forSeconds? | until? }`, never
  both, `until` at least a second ahead by the site's clock. It needs **Apply changes**
  (`Crombolo.Remote.ApplyChanges`), as applying a change does, and so follows
  `CROMBOLO_APPLY_CHANGES_BY`; by a token in `Authorization` or the back office's cookie.
- **Repeating is safe:** resuming when nothing is paused changes nothing; pausing again
  for the same reason keeps who paused and when and moves the end; another reason
  replaces the pause.
- **Editors see a banner** across the top of the back office while editing is paused,
  with the reason and when they can save again in their own time; it appears and goes
  within a few seconds, and goes by itself when the time passes.
- **Audited** as `PauseEditing` and `ResumeEditing`, with the caller, the reason and when
  it ends. A pause ended by its time writes nothing: its own entry says when.

### One `api` node

One node serving the back office, `api` or `all`, is what is supported (story 623). Any
number of `web` nodes and one `worker` may run beside it. A second one is not refused, but
it is not tested either: story 185 lists what goes wrong when two run at once.

- **Two at once.** Once two `api` or `all` nodes have been live together for longer than
  ten minutes, they are named in a warning: once in the log, in the Servers health check in
  Settings, and in `crombolo status`, whose JSON carries them as `backOffice`, with since
  when. Nothing is refused, and `/health` stays 200.
- **A deploy.** One that starts the new node before stopping the old runs two for a few
  minutes, and warns nobody. A node that crashed stays listed in `server` until it ages
  out, after a minute, and stops counting then.
- **While the `api` node is down.** The public site goes on answering from the `web`
  nodes, from what was last published. Nobody can edit, sign in to the back office or use
  the Management API until it is back. Jobs left to a worker keep running.

### Reading the cluster back

Every node records itself in `server` — its id, schema state and role — at boot
and on each poll. `liveNodes(db, { seenWithinMs })`, exported from the
umbrella, returns the nodes that have polled within a window: which are
answering the public site, which the editor, and on which schema state.

## Documents

|                                                                     |                                                                                                                                         |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [`overview.md`](overview.md)                             | mission, decisions, non-goals, Umbraco→crombolo glossary                                                                                |
| [`architecture.md`](architecture.md)                     | module boundaries, server composition, cross-cutting infrastructure                                                                     |
| [`data-model.md`](data-model.md)                         | schema, naming map, the versioning model, dialect strategy, migrations                                                                  |
| [`api-contract.md`](api-contract.md)                     | routing, response conventions, the document payload, build order                                                                        |
| [`backoffice-hosting.md`](backoffice-hosting.md)         | serving the SPA, import map, the auth contract, boot sequence                                                                           |
| [`rendering.md`](rendering.md)                           | TSX templates, the published-content model, URL routing                                                                                 |
| [`features.md`](features.md)                             | must-have / could-have / out-of-scope inventory                                                                                         |
| [`roadmap.md`](roadmap.md)                               | direction, risks and deliberate divergences                                                                                        |
| [`stories/`](stories/README.md)                          | every piece of work, built and planned, by epic and state                                                                          |
| [`testing.md`](testing.md)                               | test strategy and what story `001` covers                                                                                                   |
| [`schema-as-code.md`](schema-as-code.md)                 | content types, data types and languages as TypeScript files; sync; the backoffice writes them                                          |
| [`packaging-and-upgrades.md`](packaging-and-upgrades.md) | how a site consumes the framework; migration ledger, `--plan`, expand/contract; the pre-upgrade check and `--fix` that gate the upgrade |
| [`schema-at-runtime.md`](schema-at-runtime.md)           | the shared schema store, importing files at runtime, how the version moves with the change, and getting it back into git                   |
| [`content-transfer.md`](content-transfer.md)             | moving content between environments: the bundle format, what travels and what never does, dependency classification, naming a node         |
| [`remote-protocol.md`](remote-protocol.md)               | the remote protocol: discovery, device sign-in, pulls and pushes as jobs, approvals, media by reference, conformance |
