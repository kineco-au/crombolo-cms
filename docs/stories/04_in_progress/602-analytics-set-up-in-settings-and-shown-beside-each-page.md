# 602 — Analytics set up in Settings, and shown beside each page, Plausible first

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** L · **Release:** 1.0
**Depends on:** —

## Story

As whoever runs a site, I want to connect the analytics tool we already use without editing a
template, and as an editor, I want to see how the page I am working on is doing, so that I can
decide what to improve without leaving the back office.

## Context

Found 2026-12-15, reading the code and searching other systems' documentation.

**What we have.** Nothing: a developer puts a script in a template. Nothing in the back office
shows how a page is read.

**What others offer.**
- Contentful's Google Analytics app shows views beside a published entry, over a date range;
  Contentstack's does the same, with a dashboard widget.
- Umbraco sells Engage, which counts visits itself on the server and shows them on each page; a
  community package shows Google Analytics.
- WordPress has Google's Site Kit as a plugin. HubSpot has analytics built in.

**What Plausible answers.** Its Stats API filters by page path. It is part of Plausible's
[Business plan](https://plausible.io/docs/subscription-plans), with 600 requests in each clock hour
shared by everything the customer's team runs (read 2026-12-16). Google is in `625`
and Matomo in `631`.

**A line already drawn.** `docs/seo.md` leaves out a script manager on purpose: a template slot
does the job without letting editors inject script. This keeps to that. A person chooses a tool
and gives its ID, and Crombolo writes a script it knows; nobody pastes one.

**Not this story:** counting visits ourselves. It means telling bots from people, privacy rules,
storage that grows with traffic, and pages served by a CDN that never reach the server.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **Plausible, Google Analytics and Matomo.** Plausible here, Google in `625` and Matomo in `631`
   (decision 9).
2. **A package for each,** as Shopify is, named in `crombolo.config.ts`. So a developer adds a
   tool once; after that its ID and key are given, changed and cleared in Settings.
3. **The script waits for the site's own banner,** which calls a function Crombolo provides.
   Nothing is fetched or sent before. The config can say to load it always, for a site that needs
   no consent.
4. **The server adds the script** to the head of every published page. No template changes.
5. **An Analytics tab on each page, and a list of top pages** in Insights (decision 7).
6. **Anyone who may open a page sees its figures;** the list leaves out pages they may not open.

Taken 2026-12-16, with the [design board](https://claude.ai/artifact/Fx2sJw7fTZuzNActr8Zr7K):

7. **Insights, a section of its own in the top menu,** between Inbox and Members. Top pages and
   story `603`'s Site searches are its list on the left, as Inbox has.
8. **Its own permission,** given to each user group as the other sections are. A group with Content
   when the site is upgraded is given it. The Analytics tab on a page does not need it (decision 6).
9. **A story for each tool.** This one is Plausible from end to end. `625` adds Google Analytics,
   `631` Matomo, and `626` a front end built apart. 1.0 waits for `625` and `626`; Matomo was split
   from `625` on 2026-12-17 and can follow.
10. **One setup, with exceptions.** The setup covers every website this Crombolo serves, and any of
    them, a top-level page with a domain of its own, can be given its own instead. With one website
    only the one setup shows.

## Plan

Read from the code 2026-12-15.

1. **The provider** (`packages/core/src/analytics.ts`), small, as `CommerceConnector` is:
   - its name, and the fields its setup asks for: which are secret, and how to tell each is right;
   - `script(setup)`: what to load, and how to tell the tool about a page view;
   - `page(setup, { addresses, from, to })`: views, visitors, a figure for each day, where
     visitors came from and their devices, each left out where a tool has no answer;
   - `top(setup, { hosts, from, to, take })` and `check(setup)`.

   `analyticsProviderProblems` refuses at boot what is not one, and a conformance check is
   exported for a site's own. Calls are bounded and recorded as `boundedCommerce` does.
2. **The package:** `@crombolo/plausible`, with no dependency but the contracts. Its fields are the
   site's name in Plausible, the address of a Plausible somebody hosts themselves, and the key. The
   key is optional: without one the script counts and the back office shows no figures. The server
   asks the address given, so one on a private network is refused unless
   `CROMBOLO_ALLOW_PRIVATE_ADDRESSES` is set.
3. **Config:** `analytics: { tools: [plausible()], consent: 'always' }`. `consent` left out waits
   for the banner. With no tool named, only Settings, Analytics shows, saying how to add one.
4. **Setup** is per environment, in `key_value`: one for everything, and one under a top-level
   page's key for each exception. A page takes its website's, else the one for everything. A website
   can also be set to count nothing. Its key is sealed (`secrets.ts`), so it needs
   `CROMBOLO_SECRET_KEY` and says so without it. A value from an environment variable wins and
   is shown as set there. It is left out of changes, workspaces and exports.
5. **The script:** one small file from the site's own address, its name changing with its
   contents, added where the renderer adds its stylesheet (`renderer.ts:690`, as
   `withPageStylesheet`). No inline script, so a site's content security policy needs only the
   tool's own address, which Settings names. It gives the page `crombolo.analytics.allow()` and
   `refuse()`. The banner remembers the answer and calls it on each page. `workspace-processes.ts`
   renders a workspace's site apart, and adds nothing.
6. **Figures:** asked by the server, kept in the database for 15 minutes for each page and
   period, so several servers and people share one answer. A tool's "too many requests" is said
   plainly, with the last figures kept and their time. The tab loads them after the page opens.
7. **Addresses:** a page's published address in each language with its domain, and its earlier
   ones from the redirects Crombolo keeps. The tab says when earlier addresses are included.
8. **Top pages:** each setup in use is asked once, and the answers are put in one order; with more
   than one website the list can keep to one. The tool's list is matched to pages by address. Those outside the person's
   start nodes are dropped, so more are asked for than shown. Addresses that match no page, such
   as a product's, are listed by address to whoever starts at the root.
   Whichever of `602` and `603` is built first makes the section, and the migration that gives it
   to groups with Content, as migration 098 gave Workspaces' places. The section is also listed
   where a group's access is edited (`group-editor-words.js`, `permission-names.ts`). It shows only what there is: Top pages where a tool is set up, Site
   searches where they are counted, and no section where neither is.
9. **Commands** through the same operations and a new `analytics` capability in the remote
    protocol. One that reads or changes a setup takes the website it is for, left out for the one
   that covers everything.

**Order.** The provider and Plausible, with Settings and the script; consent; a website's own setup;
figures and the tab; Insights and top pages; the commands; docs.

**To check first:** a real Plausible Business account, or its trial, for what one page's tab costs in
requests.

**The provider has to fit Google and Matomo too,** though only Google is
in 1.0. Before it settles, write down what each gives for every answer it asks for (`625`, `631`).

**Risks.**
- **A new package** has to be published for the first time, which a release does not do alone.
  Check how `@crombolo/shopify` was before the release that carries it.
- **Ad blockers** stop such a tool's script, so figures run low. The docs say so.

## What it has to get right

- **No tracking** in a preview, on a workspace's site, or in a render the back office asks for.
- **Cached pages stay shared.** The script is the same for every visitor; anything that differs
  by visitor is decided in the browser.
- **The key that reads figures is a secret.** It stays on the server, sealed as other secrets
  are, and is never in a file, a change or the page. The site's ID is not one.
- **Each environment has its own** tool and ID, so a staging site does not count into the live
  one's figures.
- **A page's addresses:** one for each language and domain, and those it had before it was
  renamed. Say which the figures cover.
- **The tool being slow or down** never slows opening a page in the back office. Answers are
  kept for a while, within the tool's limits.
- **The right website's setup,** for the script and the figures both: one website's visits never
  count in another's tool.

**Changed 2026-12-18: secrets come from the environment.** No secret is typed into the back office
or kept in the database. Plausible's key is `PLAUSIBLE_API_KEY`, read in the config
(`plausible({ key: process.env.PLAUSIBLE_API_KEY })`), as `DEEPL_API_KEY` is; one key serves every
website, whose own setup only names another Plausible site. `crombolo analytics set --key` writes it
into `.env` without printing it, as `translation set` does; for a hosted site it says the key is set
in the host's environment. Settings shows it as "Set in the environment" or "Not set" with the
variable's name. This replaces the sealed key in decisions 2 and 4; the site's name and the websites'
setup stay in Settings. Google Analytics (`625`) and Matomo (`631`) do the same.

**Every Settings card whose feature needs a secret that is not set carries the warning,** as E-mail's
does: one pattern for all of them, Analytics, Commerce and Search with a tool that needs a key among
them. The board's "Cards needing a secret", "Several websites" and "Top pages, one website" draw it. The board as updated, with its words and those written while building ("Figures need an API key.", "Set in the site's crombolo.config.ts", "Set in the environment", "At once", "Remove the analytics setup?" / "Pages stop counting visits."), was approved 2026-12-18.

**Decided 2026-12-18.** The Trusted signers card carries the warning too, "Signing needs a secret
key", wherever `CROMBOLO_SECRET_KEY` is not set, local sites included. And 602 is not merged until it
has been tried against a real Plausible account: `PLAUSIBLE_SITE` and `PLAUSIBLE_API_KEY` in `.env`,
then `tests/live/analytics-plausible.live.ts`. `623`, `625` and `626` wait for it. It is left out of 0.104.0 (2026-12-18), to go in the release after.

## Acceptance criteria

- [x] With a tool's package named in the config, a person gives its ID in Settings and every
      published page carries its script, with no template changed; cleared, none does. A tool set in the config or environment shows as set
      there and is not changed on the screen.
- [x] No script is in a preview, a workspace's site or a site with none set, and the output of a
      site with none set is unchanged.
- [x] Nothing is fetched from or sent to the tool until the site's banner says yes, checked in a
      browser; with `consent: 'always'` in the config it loads at once, and Settings says so.
- [x] A published page's Analytics tab shows its views and visitors for a chosen period against
      the period before, a chart by day, where visitors came from and their devices. One never published says so, and a tool that does not answer says that.
- [x] Insights lists the top pages for a period, each linking to its page's Analytics tab, leaving
      out pages the person may not open.
- [x] Insights is in the top menu between Inbox and Members, for groups given it. Groups with
      Content have it after an upgrade. Someone without it is refused its lists by the server too,
      and still sees the Analytics tab of a page they may open.
- [x] Figures for each language of a page are shown apart and together.
- [x] A website given its own setup has that one's script and figures, and the rest keep the one for
      everything. With one website, nothing about websites shows.
- [x] With an ID and no key the script counts, and Settings says figures need a key.
- [x] The key is never in a page, a log, a change, an export or the audit log.
- [x] With no tool set up, the back office shows nothing of this but its settings: no Analytics tab
      and no Top pages.
- [x] Every operation is a `crombolo` command too, here and with `--profile`, with `-o json`:
      `analytics show`, `set`, `clear` and `check` for the setup, the key read from a prompt or
      standard input and never printed; `analytics page <page>` and `analytics top` for figures.
- [x] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests against a stand-in of Plausible, and a conformance check for a provider of a
      site's own. It is tried once against a real account.
- [x] `docs/analytics.md` says how to set up Plausible, which plan figures need, and what is sent to it; `docs/seo.md`
      points at it beside the script manager it leaves out.

## Where it is

Built 2026-12-18 on `story-602`, not yet merged, and reworked the same day for the key from the
environment, the one warning pattern on Settings' cards, and the two screens the board added. One
criterion stays open: Plausible has not been tried with a real account.

**Built.**
- The provider contract in `packages/core/src/analytics.ts`: `AnalyticsProvider`, `AnalyticsError`,
  `boundedAnalytics` (ten seconds a call) and `analyticsPeriods`, which end yesterday in UTC. There is
  also a conformance check, `analytics-conformance.ts`. The contract is exported from
  `@crombolo/crombolo` for a site's own tool.
- `@crombolo/plausible`: the Stats API v2 (`/api/v2/query`), and the script `/js/script.js` with
  `data-domain`. A Plausible somebody hosts themselves is named by `plausible({ address })`, an option of
  the package rather than a Settings field, since the board shows only Site. Its key is
  `plausible({ key: process.env.PLAUSIBLE_API_KEY })`; the provider names it as
  `secret: { label, variable, set }` and says what it lacks from `missing()`. A setup can also be given
  in the config, `plausible({ setup })`.
- Config: `analytics: { tools, consent: 'banner' | 'always' }`. A tool named twice is refused at boot,
  and so is more than one tool with a setup. There are environment variables too: `CROMBOLO_ANALYTICS_TOOL`
  and `CROMBOLO_ANALYTICS_<FIELD>` (`CROMBOLO_ANALYTICS_SITE`), kept because a host can then set the
  whole setup without a file changed; `CROMBOLO_ANALYTICS_KEY` is gone. The config wins over the
  environment, and both win over Settings.
- The setup is kept in `key_value` (`Crombolo.Analytics.Setup`, and `.<website key>` for a website's own,
  or `{ off: true }`). It holds the fields only: a value the tool does not ask for, a key among them, is
  dropped. No key is sealed or kept; migration 139 never held one, so it is unchanged.
- The loader is `/crombolo/analytics/<hash>.js`, added `defer` before `</head>` by
  `withHeadScript`. It is not added in a preview, on a workspace's site, or with nothing set up. It loads the
  tool on `crombolo.analytics.allow()`; `refuse()` does nothing.
- Figures are kept in a new table, `analytics_figure` (migration 139 `AddAnalyticsFigures`), fresh for
  15 minutes. The hourly job removes them after 30 days. After a "too many requests" the tool is left
  alone for 60 seconds, and the last figures are shown with their time.
- A page's addresses are its published one in each language with its domain, and its earlier ones from
  tracked redirects, each with an "until" date. Top pages matches the tool's addresses to current
  page addresses only, so an earlier address falls under Other addresses.
- Screens:
  - Settings, Analytics (`analytics-settings.js`), whose Remove asks with `ask()`. The key is a
    read-only row, "Set in the environment" or the warning icon and "Not set", with the variable.
    With more than one website, a Websites box lists each with Same as every website, Its own (and
    its Site) or Count nothing, and one Save;
  - the page's Analytics tab (`analytics-tab.js`);
  - Insights, Top pages (`top-pages-view.js`), with a Website filter, All websites or one, when there
    is more than one.
- Settings' cards on one warning pattern: `settings-attention.ts` lists each card whose feature needs a
  secret that is not set, from each connector's `missing()`, at
  `<backoffice>/crombolo/api/settings-attention` (Settings section), and `settings-section.js` marks
  whichever card it names. `crombolo status` lists the same as `attention`. The cards: E-mail ("E-mail
  is not set up", moved onto the pattern), Search ("Search needs an API key", Typesense with no key),
  Commerce ("Commerce needs an access token", Shopify missing a token), Analytics ("Figures need an
  API key") and Trusted signers ("Signing needs a secret key", no `CROMBOLO_SECRET_KEY`; its words
  are proposed, not yet approved). Shopify with a token missing now starts, every call refused,
  rather than stopping the site; a missing `store` still stops it.

  `Crombolo.Condition.Analytics` hides Top pages and the tab with no tool set up, and Site searches when
  searches are not counted. Insights shows when either is in use.
- Routes, at `<backoffice>/crombolo/api/analytics/` and in the remote protocol as the `analytics`
  capability:
  - `status`;
  - `setup` (GET, PUT, DELETE) and `check`, which need Settings;
  - `page`, which needs a page the person may open;
  - `top`, which needs Insights.
- `crombolo analytics show | set | clear | check | page | top`, here and with `--profile`.
  `set --key` reads the key without echo, or from stdin, and writes it into the site's `.env` as the
  tool's variable without printing it; with `--profile` it is refused, the key being the host's.

**Decisions taken while building.**
- Consent follows decision 3: the script waits for the banner unless the config says `always`.
  The plan's later note that Plausible loads at once was not followed.
- Periods end yesterday, so a day is never half counted.
- Texts the criteria need but the board does not draw:
  - "Figures need an API key." in Settings, the tab and Top pages;
  - "Set in the site's crombolo.config.ts" and "Set in the environment";
  - "At once" under Starts;
  - the Remove confirmation, "Remove the analytics setup?" / "Pages stop counting visits.".

- "Connected" and "Saved." are in the normal text colour, with only the tick green. The board's
  green text failed contrast in High contrast.

**Not done.**
- **Plausible has not been tried with a real account.** There is no Business account or key yet.
  `tests/live/analytics-plausible.live.ts` runs it on demand, with `PLAUSIBLE_SITE` and
  `PLAUSIBLE_API_KEY` in `.env`. That run would also confirm two things: the cost in requests of one tab
  (5 queries), and whether the newer per-site script should replace `/js/script.js`.

**Tests.**
- `tests/analytics.test.ts` runs against a stand-in Plausible. It covers:
  - the provider, its conformance and its errors;
  - the config's refusals;
  - the script present or absent: preview, workspace's site, cleared;
  - the key from the config, shown as set or not, a key given as a value dropped, and the key absent
    from every answer, the page, the database, the audit log and the log files;
  - Settings' Websites view and Top pages for one website;
  - a setup set in the config or the environment, refused with 409;
  - figures kept, and the last kept while the tool is busy;
  - two languages and two websites;
  - permissions, and Insights shown with searches off;
  - every command, here and hosted, `set --key` writing `.env` and refused hosted.
- `tests/settings-attention.test.ts` covers the card list, and `tests/status.test.ts` the same in
  `crombolo status`; the Shopify and Typesense tests their `missing()`.
- `tests/browser/analytics.browser.ts` sets up Plausible in Settings and checks that a visitor's page
  fetches nothing from the tool until `allow()`. It also covers the tab, Top pages, and Remove through
  `ask()`.
- `tests/browser/settings-landing.browser.ts` checks two cards marked from the server's list.
- The four screens are in the accessibility sweep.

