# Analytics

A site's analytics tools, connected in Settings, the one chosen counting visits on every published
page, and the figures it keeps shown beside each page and in Insights (story `602`). Crombolo counts
nothing itself: the tool does, and the back office asks it.

The tools are Plausible, in `@crombolo/plausible`, and Google Analytics, in
`@crombolo/google-analytics` (story `625`). Matomo is story `631`. A front end built apart, in Next.js or a single-page app, places the same script
(story `626`, "A front end built apart" below).

## Setting up Plausible

1. Add the site in Plausible. Its name there is usually the domain, `example.com`.
2. Install the package and name it in `crombolo.config.ts`, its key read from the environment:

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
3. In Settings, Analytics, Connections, give the site in Plausible's section and Save. The first
   tool connected counts visits, on every published page from then on.
4. For figures in the back office, make a Stats API key in Plausible (Account settings, API keys)
   and set it as `PLAUSIBLE_API_KEY` in the server's environment (or the site's `.env` when it runs
   on your own machine), then restart. Plausible's Stats API is part of its
   [Business plan](https://plausible.io/docs/subscription-plans); without a key the script still
   counts, and the back office says figures need one.

## Setting up Google Analytics

The tag needs only a Google Analytics property. Figures need a service account too: an account for
the server, which reads the property and nothing else.

1. **The property.** In [Google Analytics](https://analytics.google.com), Admin, make a property if
   there is none, and in Data streams a Web stream for the site. Note two IDs: the stream's
   *Measurement ID*, `G-…`, and the property's *Property ID*, a number, in Property details.
2. **Turn off page changes.** In the same stream, Enhanced measurement, Page views, Show advanced
   settings, turn off *Page changes based on browser history events*. Crombolo tells Google each
   page itself, and **its script cannot turn this off**: left on, a front end that moves between
   pages without loading them, in Next.js or as a single-page app, is counted twice for each. A
   site Crombolo renders is right either way.
3. **Name the tool** in `crombolo.config.ts`:

   ```ts
   import { defineConfig } from '@crombolo/crombolo'
   import { googleAnalytics } from '@crombolo/google-analytics'

   export default defineConfig({
     analytics: { tools: [googleAnalytics({ key: process.env.GOOGLE_ANALYTICS_KEY })] },
   })
   ```

4. **Connect it.** In Settings, Analytics, Connections, give both IDs and Save, or
   `crombolo analytics set --tool google-analytics --value measurement=G-ABC123DEF4 --value property=123456789`.
   Visits are counted from then on, once the visitor agrees.
5. **A Google Cloud project,** for the figures: in the
   [Google Cloud console](https://console.cloud.google.com), make one or choose one, and in APIs &
   Services, Library, enable the **Google Analytics Data API**.
6. **A service account** in that project: IAM & Admin, Service Accounts, Create. It needs no role in
   the project. In its Keys, Add key, Create new key, JSON: a file is downloaded, once.
7. **Let it read the property.** In Google Analytics, Admin, Property access management, add the
   service account's e-mail address (`…@….iam.gserviceaccount.com`) as a *Viewer*.
8. **Give the server the key:** the whole of the JSON file as `GOOGLE_ANALYTICS_KEY` in its
   environment, or the site's `.env` on your own machine, then restart. Where a host's settings page
   or an `.env` file spoils the JSON's quotes and line breaks, give it as base64 instead:
   `base64 -i key.json | tr -d '\n'`. Both are read. Delete the file afterwards.
9. **Check it:** Check in Settings, or `crombolo analytics check`. The figures come as Google works
   them out, a day or two after the first visits.

### When a step is refused

- **Creating a key is blocked** (*Service account key creation is disabled*). New Google Cloud
  organisations block it, by the policy `iam.disableServiceAccountKeyCreation`. An administrator of
  the organisation can lift it for this project alone: they give themselves the role *Organization
  Policy Administrator* on the organisation, then in the project, IAM & Admin, Organization
  Policies, open *Disable service account key creation*, Manage policy, Override parent's policy, and
  set it to not enforced. It can be enforced again once the key is made: the key goes on working.
- **_This email doesn't match a Google Account_,** on adding the service account to the property.
  Google Analytics can take a day or two to know a new service account. Try again later with the
  same address.

What Check says, and what to do:

| It says | Do |
| --- | --- |
| The service account key is not the JSON Google gives. | Give the whole file, or base64 of it |
| The key is not a service account’s. | An API key or an OAuth client's file is not one: step 6 |
| Google refused the service account key. It may be disabled or deleted, or blocked by your organisation. | Look at the account and its Keys in the Google Cloud console; make a new key |
| Google refused the service account key: the server’s clock is wrong. | Set the server's clock |
| The Google Analytics Data API is not turned on in the key’s Google Cloud project. | Step 5; it can take a few minutes |
| The service account can’t read property …, or there is no such property. | Check the number, and step 7. Google does not say which |
| Google Analytics has had too many requests. | Wait: see "What a page's tab costs" |

## Keys and IDs

**The key comes from the environment only**, as `deepl()`'s `DEEPL_API_KEY` does. It is never typed
into Settings, sent from the back office, given to a command or kept in the database. The tool's
section shows the variable's name: with a green mark when it is set, a red one when the tool refused
it the last time it was asked (by Check, or for figures), and *Not set* beside the name when it is
not. The Analytics card on Settings is marked while a tool is named and its key is not. The key is
never sent to a browser, written to a log, an export, a change or the audit log.

What is not secret, the site's name in Plausible or Google's two IDs, is kept in the database (`key_value`) and set only
in Settings or with `crombolo analytics set`; no environment variable sets it. Each environment keeps
its own, so a staging site does not count into the live one's figures.

### Connections and Counting

Settings, Analytics has two tabs:

- **Connections**, a section for each tool the config names: Connected or Not connected, its IDs,
  the variable its key comes from, with Save and Check. Saving with no ID disconnects it, after
  asking. A tool is connected when its IDs are given and it has not refused them.
- **Counting**, a section, Visits: *Counts visits with*, one of the tools connected (Google Analytics
  and Plausible can both be connected); *Starts*, from the config's `consent`; and with more than one
  website, a checkbox for each.

One tool counts for every website this Crombolo serves. A website is a top-level page with a domain
of its own; one unticked is left out: its pages carry no script, and their Analytics tabs show no
figures. With one website there are no checkboxes. Figures for one website come from the counting
tool filtered by its domain. Changing the tool moves every website at once.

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
which it is under Counting, Starts.

**Pages are counted by Crombolo's script, one way for every front end** (story `626`). It loads the
tool with the tool's own page counting off (Plausible's `script.manual.js`, which also stops it
following the browser's history; Google's tag with `send_page_view: false`, which does not, so a
setting of the stream has to: "Setting up Google Analytics", step 2), counts the page once when the tool loads, and counts another on
each `crombolo.analytics.page()`. A page Crombolo renders is a page loaded, so it is counted once and
calls nothing. `page()` before the visitor agrees does nothing. A tool of a site's own says how to
count a page in its script's `pages`; one without it counts pages itself, and `page()` leaves it
alone.

The script is the same for every visitor, so cached pages stay shared.

### Content security policy

The tool's script comes from its own address and reports visits to it. A site with a content
security policy allows that address in `script-src` and `connect-src`:

| Tool | Allow |
| --- | --- |
| Plausible | `https://plausible.io`, or the address given to `plausible({ address })` |
| Google Analytics | `script-src`: `https://www.googletagmanager.com`. `connect-src`: `https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com`. `img-src`: `https://www.googletagmanager.com https://*.google-analytics.com` |

Google's are what [its own guide](https://developers.google.com/tag-platform/security/guides/csp)
lists for Analytics without advertising features (read 2026-12-25), its regional addresses and
`analytics.google.com` among them. A property linked to Google Ads needs more, listed there.

Settings does not list these. Crombolo's own script is from the site's address and is not inline.
A front end built apart allows the CMS's address in `script-src` too, as below.

## A front end built apart

Crombolo adds its script only to pages it renders, so a front end that draws the site itself, in
Next.js or as a single-page app, places it (story `626`). The tool, its ID and consent stay in
Settings; the front end asks the Delivery API for them, so nothing is set twice.

**What it asks.** `GET /crombolo/delivery/api/v2/analytics` answers the tool that counts, its public
ID, the script's address on the CMS and whether it waits for the banner:

```json
{
  "tool": "plausible",
  "name": "Plausible",
  "id": "example.com",
  "script": "https://cms.example.com/crombolo/analytics/3f9c0a1b2d4e5f60.js",
  "consent": "banner"
}
```

Every field is `null` where nothing counts, and in a preview. The website is the one the request's
`Start-Item` names, as the Delivery API's other answers are; without it, the site's tool counting
for every website not left out. A website left out answers `null`s. It never holds a key, nor
whether there is one. Who may read it, and how it is kept, are the Delivery API's own rules
([`delivery-api.md`](delivery-api.md#analytics)).

**The script is Crombolo's**, the same file its own pages load, from the CMS. So a banner written
for the rendered site works here too: it calls `crombolo.analytics.allow()` once the visitor
agrees, on each page load while they still do, after the script has loaded.

**Next.js.** `<Analytics>` from `@crombolo/next-integration/components`, in the root layout:

```tsx
import { Analytics } from '@crombolo/next-integration/components'
import { crombolo } from '@/lib/crombolo'

// app/layout.tsx, inside <body>
<Analytics crombolo={crombolo} />
```

It places the script, and calls `page()` each time the app moves to another path. In Draft Mode it
places nothing. The answer is kept as the app's other reads are: with `cache16` a new tool or ID
shows once the app is next built or its cache is cleared ([`next-integration.md`](next-integration.md)).

**A single-page app** places the script once, then counts each change of route from its router.
`@crombolo/delivery-client` has both:

```ts
import { countPage, placeAnalytics } from '@crombolo/delivery-client'

placeAnalytics(cms)   // once, when the app starts; never while an editor previews
countPage()           // after each change of route; the first page is counted by the script
```

`countPage()` is `window.crombolo?.analytics?.page()`. `sites/harbourstone-spa/web/lib/analytics.ts`
does both from the app's path.

**Content security policy.** The front end's policy allows the CMS's address in `script-src`, for
Crombolo's script, and the tool's address in `script-src` and `connect-src`, as above.

**Figures.** The Analytics tab and Top pages need nothing more: the tool is asked by address, and a
page's address is the same whichever front end draws it. Where the site's top-level page has a
domain, give it the address visitors see, the front end's, since figures are filtered by it.

### What is sent to Plausible

From the visitor's browser, by Plausible's script: the page's address, the referrer, the screen
width and the visitor's browser and address, which Plausible uses to count unique visitors without
cookies (see [Plausible's data policy](https://plausible.io/data-policy)).

From the server, with the key: the site's name in Plausible, the addresses of the page asked about
and the period. Nothing about who is signed in to the back office.

### What is sent to Google

From the visitor's browser, by Google's tag, and only once the banner allows it: the page's address
and title, the referrer, the browser, screen and language, the IP address any request comes from, and an ID kept
in Google's own cookies (`_ga` and `_ga_…`), which is how Google knows a visitor again. The
stream's enhanced measurement adds scrolls, outbound links and the like where it is on. Before the
banner allows it nothing is fetched from Google, nothing is sent and no cookie of Google's is set.
`refuse()` does nothing, so a visitor who changes their mind keeps the cookies they have: the
banner has to remove them, and not call `allow()` on the next page. See
[Google's page on the data it collects](https://support.google.com/analytics/answer/11593727).

From the server, with the key: a signed request for an access token, for reading Analytics and
nothing else, kept in memory until five minutes before it runs out; then the property's number, the
addresses of the page asked about and the period. Nothing about who is signed in to the back office.

### Ad blockers

Many ad blockers stop analytics scripts, Plausible's and Google's among them, so figures run lower than the real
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

### Google Analytics' figures

- **Views** are Google's *Views* (`screenPageViews`) and **visitors** its *Active users*
  (`activeUsers`), which is what Analytics' own reports call users. *Total users* counts more: anyone
  who set off any event.
- **Days are the property's own time zone,** set in Google Analytics, Admin, Property details. The
  periods asked for end yesterday by UTC, so a property far from it can have a last day not yet over
  when it is asked, or a day behind.
- **The last day or two can still rise.** Google takes 24 to 48 hours to finish a day's figures.
- **Small numbers can be left out,** to protect visitors, by
  [thresholds Google sets](https://support.google.com/analytics/answer/9383630) and nobody can change. The page's tab and `crombolo analytics page` say so where Google does; *Top pages*
  has no place for it and does not.
- **Where visitors came from** is the source of their visit. Google's *(direct)* is shown as
  *Direct*, *(not set)* as *Unknown*, and the *(other)* it adds a long list up in as *Other*.
- **An address is matched exactly,** capitals and a last slash included, as Plausible's are, and
  without what follows a `?`. A domain is matched as it is given in Culture and Hostnames.

## Commands

| Command | What it does |
| --- | --- |
| `crombolo analytics show` | each tool's IDs and connection, its key's variable and whether it is set, the tool that counts, and the websites |
| `crombolo analytics set [--tool] --value name=value…` | connects a tool by its IDs; the first connected counts |
| `crombolo analytics clear [--tool] [--yes]` | disconnects a tool, after asking |
| `crombolo analytics check [--tool]` | asks a tool whether its connection works; the one counting when `--tool` is left out |
| `crombolo analytics count <tool>` | chooses the connected tool that counts for every website |
| `crombolo analytics leave-out <website>` | leaves a website out, by its domain, name or key |
| `crombolo analytics put-back <website>` | counts a website left out again |
| `crombolo analytics page <page> [--days 7\|30\|90] [--culture]` | a page's figures, by key or address |
| `crombolo analytics top [--days] [--take] [--website]` | the most viewed pages |

Each takes `--profile` for a hosted site and `-o json`. None takes a key.

**What a page's tab costs.** Plausible answers a page's figures in five requests (the period, the
period before, by day, sources, devices) and the top pages in two; each answer is then kept 15
minutes. Tried against a real account on 2026-12-20.

Google Analytics counts in tokens: a standard property has
[200,000 a day, 40,000 an hour, and 14,000 an hour for one Google Cloud project](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas)
(read 2026-12-25). A page's figures are one request holding four reports (the period and the one
before together, by day, sources, devices), the top pages two requests of one report each, and
Check one small report. Google says most reports cost 10 tokens or fewer, more with more visits, so
at most about 40 for a page's tab and 20 for the top pages on most sites, by that figure (tried against a real
property with one visit on 2026-12-25: 4 and 2): an hour holds some 350 tabs not asked for in the
last 15 minutes. Each answer says what is left. With fewer than 200 left, or twice the dearest
answer so far, Google is not asked again: for an hour, or until midnight Pacific Standard Time when
it is the day's that are nearly gone. The last figures kept are shown meanwhile, with their time.

## A tool of a site's own

A tool is an `AnalyticsProvider` (from `@crombolo/crombolo`): its fields (the first the public ID a front end built apart is given), the script for a setup
(with, in `pages`, the JavaScript that counts a page when its own counting is off), the addresses
to allow, and `page`, `top` and `check`. A tool that reads with a secret names it as
`secret` (its label, its variable and whether it is set) and says what it lacks from `missing()`,
which marks the Analytics card on Settings and stands where the figures would; see [the back office](backoffice-hosting.md#settings). `analyticsConformance()` checks one against
a real setup. A page's figures can carry a `note`, a sentence shown with them, such as small numbers
left out. Calls are bounded to ten seconds, and an `AnalyticsError` says why one failed:
`key`, `site`, `busy`, `down` or `failed`.

## What each tool answers

Plausible and Google Analytics as built; Matomo (story `631`) to be confirmed when it is.

| The provider asks | Plausible | Google Analytics 4 | Matomo |
| --- | --- | --- | --- |
| The setup | site name, Stats API key | measurement ID for the script; property ID and a service account's key for figures | site ID and address for the script; a `token_auth` for figures |
| `script` | `/js/script.manual.js` with `data-domain`, each page told with `plausible('pageview')` | `gtag/js?id=G-…` with `send_page_view: false`, each page told with a `page_view` event; no Consent Mode, as nothing loads before the banner allows it | `matomo.js` and `_paq` with the site ID; `requireConsent` |
| `page`: views, visitors | `pageviews`, `visitors`, filtered by `event:page` and `event:hostname` | Data API `batchRunReports`: `screenPageViews`, `activeUsers`, filtered by `pagePath` and `hostName` | `Actions.getPageUrl`: `nb_hits`, `nb_visits`; unique visitors only for whole days, weeks or months |
| By day | dimension `time:day` | dimension `date` | `period=day` over a range |
| Where from | `visit:source` | `sessionSource` | `Referrers.getReferrerType`, segmented by page |
| Devices | `visit:device` | `deviceCategory` | `DevicesDetection.getType`, segmented by page |
| `top` | `event:hostname`, `event:page`, ordered by views | `hostName`, `pagePath`, ordered by `screenPageViews` | `Actions.getPageUrls` with `flat=1` |
| `check` | a query for one day | a report for yesterday | `SitesManager.getSiteFromId` |
| Limits | 600 requests an hour for the account | tokens for the property each day and hour, and for the project each hour | the server's own |
