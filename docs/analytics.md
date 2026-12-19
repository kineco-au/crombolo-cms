# Analytics

A site's analytics tool, set up in Settings and loaded on every published page, and the figures
it keeps shown beside each page and in Insights (story `602`). Crombolo counts nothing itself: the
tool does, and the back office asks it.

Plausible is the first tool, in `@crombolo/plausible`. Google Analytics is story `625` and Matomo
story `631`.

## Setting up Plausible

1. Add the site in Plausible. Its name there is usually the domain, `example.com`.
2. Install the package and name it in `crombolo.config.ts`:

   ```ts
   import { defineConfig } from '@crombolo/crombolo'
   import { plausible } from '@crombolo/plausible'

   export default defineConfig({
     analytics: { tools: [plausible({ key: process.env.PLAUSIBLE_API_KEY })] },
   })
   ```

   A Plausible somebody hosts themselves is named by its address:
   `plausible({ address: 'https://stats.example.com' })`. The server asks it for figures, so an
   address on a private network is refused unless `CROMBOLO_ALLOW_PRIVATE_ADDRESSES` is set.
3. In Settings, Analytics, choose Plausible and give the site. Every published page counts visits
   from then on.
4. For figures in the back office, make a Stats API key in Plausible (Account settings, API keys)
   and set it as `PLAUSIBLE_API_KEY` in the site's environment, or its `.env` with
   `crombolo analytics set --key`. Plausible's Stats API is part of its
   [Business plan](https://plausible.io/docs/subscription-plans); without it the script still
   counts, and the back office says figures need a key.

The key comes from the environment only, as `deepl()`'s `DEEPL_API_KEY` does: it is never typed
into Settings or kept in the database. One key serves every website. Settings shows the variable,
and whether it is set; the Analytics card on Settings is marked while a tool is named and its key is
not. The key is never sent to a browser, written to a log, an export, a change or the audit log.

Each environment keeps its own setup, in its own database, so a staging site does not count into
the live one's figures.

### Set in the config or the environment

A setup can be given rather than made in Settings, which then shows it as set there and does not
change it:

- in the config: `plausible({ key: process.env.PLAUSIBLE_API_KEY, setup: { site: 'example.com' } })`;
- in the environment: `CROMBOLO_ANALYTICS_TOOL=plausible`, and a variable for each field,
  `CROMBOLO_ANALYTICS_SITE`.

The key is not part of a setup either way: it is the tool's own option.

The config wins over the environment, and both over Settings.

### Several websites

The setup covers every website the site serves. A website, a top-level page with a domain of its
own, can name a Plausible site of its own instead, or be set to count nothing; its pages then take
that one, and the rest keep the setup for everything. The key stays the one key. With more than one
website, Settings, Analytics lists them under Websites, each Same as every website, Its own (with
its Site) or Count nothing, saved together; and Insights, Top pages can show one website or all.
From the command line or the API, a website is named by its key, host or name:
`crombolo analytics set --website shop.example --value site=shop.example`, `--off` to count
nothing, and `crombolo analytics clear --website shop.example` to go back to the one for
everything.

## What a page loads

The server adds one script to the head of every published page:
`<script defer src="/crombolo/analytics/<hash>.js">`, from the site's own address, its name
changing with what it holds. Nothing is added in a preview, on a workspace's site, or to a page the
back office renders, and a site with no setup is served exactly as before.

The script loads the tool's own only once the site's cookie banner agrees:

```js
// When the visitor agrees, and on each page after that while they still do:
window.crombolo.analytics.allow()
```

Before that nothing is fetched from the tool or sent to it. `crombolo.analytics.refuse()` is there
for a banner to call, and does nothing. A site that needs no consent sets
`analytics: { tools: [plausible()], consent: 'always' }`, and the tool loads at once; Settings says
which it is under On the site.

The script is the same for every visitor, so cached pages stay shared.

### Content security policy

The tool's script comes from its own address, `https://plausible.io` or the address given, and
reports visits to it. A site with a content security policy allows that address in `script-src`
and `connect-src`. Settings shows it as the address to allow. Crombolo's own script is from the
site's address and is not inline.

### What is sent to Plausible

From the visitor's browser, by Plausible's script: the page's address, the referrer, the screen
width and the visitor's browser and address, which Plausible uses to count unique visitors without
cookies (see [Plausible's data policy](https://plausible.io/data-policy)).

From the server, with the key: the site's name in Plausible, the addresses of the page asked about
and the period. Nothing about who is signed in to the back office.

### Ad blockers

Many ad blockers stop analytics scripts, Plausible's among them, so figures run lower than the real
number of visits. A Plausible hosted at the site's own domain, or behind its proxy, is blocked less
often; see Plausible's guide to proxying its script.

## The figures

**A page's Analytics tab** shows views and visitors for the last 7, 30 or 90 days, each against the
period before, a chart of views by day, where visitors came from and their devices. Periods end
yesterday. A page in several languages is shown for all of them together or one at a time. The
figures cover every address the page has: in each language, on each domain, and the earlier ones
from redirects Crombolo keeps for a renamed page, listed under the figures. Anyone who may open a
page sees its tab.

**Insights, Top pages** lists the most viewed pages for a period, each linking to its tab, against
the period before. Pages a person may not open are left out, and addresses that match no page, such
as a product's, are listed apart to someone whose pages start at the root. It needs Insights.

Answers are kept in the database for 15 minutes for each page and period, so servers and people
share one, and removed after 30 days. When the tool says it has had too many requests the last
figures are shown with their time, and it is left alone for a minute; Plausible allows 600 requests
an hour for a whole account. A tool that does not answer within ten seconds is said not to be
answering. Opening a page never waits for it: the tab asks once it is shown.

## Commands

| Command | What it does |
| --- | --- |
| `crombolo analytics show [--website]` | the setup, and where it is set |
| `crombolo analytics set [--tool] [--value name=value]… [--key] [--website] [--off]` | gives the setup; `--key` reads the key from a prompt or standard input, writes it into the site's `.env` as `PLAUSIBLE_API_KEY` and never prints it. A hosted site's key is set in its host's environment, so `--key` with `--profile` is refused |
| `crombolo analytics clear [--website] [--yes]` | removes it, after asking |
| `crombolo analytics check` | asks the tool, and says whether it counts and reads |
| `crombolo analytics page <page> [--days 7\|30\|90] [--culture]` | a page's figures, by key or address |
| `crombolo analytics top [--days] [--take] [--website]` | the most viewed pages |

Each takes `--profile` for a hosted site and `-o json`.

## A tool of a site's own

A tool is an `AnalyticsProvider` (from `@crombolo/crombolo`): its fields, the script for a setup,
the addresses to allow, and `page`, `top` and `check`. A tool that reads with a secret names it as
`secret` (its label, its variable and whether it is set) and says what it lacks from `missing()`,
which marks the Analytics card on Settings; see [the back office](backoffice-hosting.md#settings). `analyticsConformance()` checks one against
a real setup. Calls are bounded to ten seconds, and an `AnalyticsError` says why one failed:
`key`, `site`, `busy`, `down` or `failed`.

## What Google Analytics and Matomo would answer

Written down before the provider settled, so it fits the next two tools (stories `625`, `631`); to
be confirmed when each is built.

| The provider asks | Plausible | Google Analytics 4 | Matomo |
| --- | --- | --- | --- |
| The setup | site name, Stats API key | measurement ID for the script; property ID and a service account for figures | site ID and address for the script; a `token_auth` for figures |
| `script` | `/js/script.js` with `data-domain` | `gtag.js?id=G-…`, with Consent Mode | `matomo.js` and `_paq` with the site ID; `requireConsent` |
| `page`: views, visitors | `pageviews`, `visitors`, filtered by `event:page` and `event:hostname` | Data API `runReport`: `screenPageViews`, `totalUsers`, filtered by `pagePath` and `hostName` | `Actions.getPageUrl`: `nb_hits`, `nb_visits`; unique visitors only for whole days, weeks or months |
| By day | dimension `time:day` | dimension `date` | `period=day` over a range |
| Where from | `visit:source` | `sessionSource` or `sessionDefaultChannelGroup` | `Referrers.getReferrerType`, segmented by page |
| Devices | `visit:device` | `deviceCategory` | `DevicesDetection.getType`, segmented by page |
| `top` | `event:hostname`, `event:page`, ordered by views | `hostName`, `pagePath`, ordered by `screenPageViews` | `Actions.getPageUrls` with `flat=1` |
| `check` | a query for one day | `getMetadata` or a one-day report | `SitesManager.getSiteFromId` |
| Limits | 600 requests an hour for the account | tokens per property per day and hour | the server's own |
