# 602 — Analytics set up in Settings, and shown beside each page, Plausible first

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** L · **Release:** 0.106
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
10. **One tool counts for every website** (revised 2026-12-20). Every tool a site has can be
    connected at the same time, each with its own ID (the site in Plausible; a measurement and
    property ID in Google, `625`), but one of them, chosen from those connected, counts for every
    website this Crombolo serves. Each website, a top-level page with a domain of its own, has a
    checkbox to leave it out. With one website there are no checkboxes. Figures for one website
    come from the tool filtered by its domain.
11. **A tool's section** shows its connection and the environment variable its key comes from,
    with a green mark when it is set and a red one when the tool refuses it. Settings does not
    list the addresses a content security policy must allow; `docs/analytics.md` does.
    Settings, Analytics has two tabs: **Connections** first, a section for each tool, and
    **Counting**, the tool that counts, when it starts and the websites' checkboxes.
    Approved on the board 2026-12-20: *Analytics settings: Connections* and *Counting*, and *Other
    states*: no tool in the site's code, and a refused key (the variable's name with a red mark,
    and Check).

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
4. **Setup** is per environment, in `key_value`: the tool that counts, each connected tool's ID,
   and the websites left out, by top-level page key. **Secrets come only from environment variables** (decided
   2026-12-20): a tool's key (`PLAUSIBLE_API_KEY`, `GOOGLE_ANALYTICS_KEY`) is never stored in the
   database nor typed in the back office, which shows *Set in the environment*, or *Not set* with
   the variable's name. What is not secret (the site in Plausible, a measurement ID) is kept in
   `key_value` as above, and no environment variable sets it. None of it is in
   changes, workspaces or exports.
5. **The script:** one small file from the site's own address, its name changing with its
   contents, added where the renderer adds its stylesheet (`renderer.ts:690`, as
   `withPageStylesheet`). No inline script, so a site's content security policy needs only the
   tool's own address, which `docs/analytics.md` names. It gives the page `crombolo.analytics.allow()` and
   `refuse()`. The banner remembers the answer and calls it on each page. `workspace-processes.ts`
   renders a workspace's site apart, and adds nothing.
6. **Figures:** asked by the server, kept in the database for 15 minutes for each page and
   period, so several servers and people share one answer. A tool's "too many requests" is said
   plainly, with the last figures kept and their time. The tab loads them after the page opens.
7. **Addresses:** a page's published address in each language with its domain, and its earlier
   ones from the redirects Crombolo keeps. The tab says when earlier addresses are included.
8. **Top pages:** the tool that counts is asked once; with more than one website the list can
   keep to one, filtered by its domain. The tool's list is matched to pages by address. Those outside the person's
   start nodes are dropped, so more are asked for than shown. Addresses that match no page, such
   as a product's, are listed by address to whoever starts at the root.
   Whichever of `602` and `603` is built first makes the section, and the migration that gives it
   to groups with Content, as migration 098 gave Workspaces' places. The section is also listed
   where a group's access is edited (`group-editor-words.js`, `permission-names.ts`). It shows only what there is: Top pages where a tool is set up, Site
   searches where they are counted, and no section where neither is.
9. **Commands** through the same operations and a new `analytics` capability in the remote
    protocol. Leaving a website out, or putting it back, takes the website.

**Order.** The provider and Plausible, with Settings and the script; consent; leaving a website out;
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
- **The key that reads figures is a secret.** It comes from the server's environment alone,
  never stored, typed in the back office, in a file, a change or the page. The site's ID is not one.
- **Each environment has its own** tool and ID, so a staging site does not count into the live
  one's figures.
- **A page's addresses:** one for each language and domain, and those it had before it was
  renamed. Say which the figures cover.
- **The tool being slow or down** never slows opening a page in the back office. Answers are
  kept for a while, within the tool's limits.
- **A website left out** has no script, and no figures in its pages' tabs.

## Acceptance criteria

- [ ] With a tool's package named in the config, a person gives its ID in Settings and every
      published page carries its script, with no template changed; cleared, none does. A tool set in the config or environment shows as set
      there and is not changed on the screen.
- [ ] No script is in a preview, a workspace's site or a site with none set, and the output of a
      site with none set is unchanged.
- [ ] Nothing is fetched from or sent to the tool until the site's banner says yes, checked in a
      browser; with `consent: 'always'` in the config it loads at once, and Settings says so.
- [ ] A published page's Analytics tab shows its views and visitors for a chosen period against
      the period before, a chart by day, where visitors came from and their devices. One never published says so, and a tool that does not answer says that.
- [ ] Insights lists the top pages for a period, each linking to its page's Analytics tab, leaving
      out pages the person may not open.
- [ ] Insights is in the top menu between Inbox and Members, for groups given it. Groups with
      Content have it after an upgrade. Someone without it is refused its lists by the server too,
      and still sees the Analytics tab of a page they may open.
- [ ] Figures for each language of a page are shown apart and together.
- [ ] With two tools connected, only the one chosen counts and gives figures; changing it moves
      every website at once. A website left out has no script. With one website, no checkboxes show.
- [ ] With an ID and no key the script counts, and Settings says figures need a key.
- [ ] The key is never in a page, a log, a change, an export or the audit log.
- [ ] With no tool set up, the back office shows nothing of this but its settings: no Analytics tab
      and no Top pages.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with `-o json`:
      `analytics show`, `set`, `clear` and `check` for the setup, the key read from a prompt or
      standard input and never printed; `analytics page <page>` and `analytics top` for figures.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests against a stand-in of Plausible, and a conformance check for a provider of a
      site's own. It is tried once against a real account.
- [ ] `docs/analytics.md` says how to set up Plausible, which plan figures need, and what is sent to it; `docs/seo.md`
      points at it beside the script manager it leaves out.
