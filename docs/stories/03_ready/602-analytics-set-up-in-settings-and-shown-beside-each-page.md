# 602 — Analytics set up in Settings, and shown beside each page

**Epic:** E — Cross-cutting · **Priority:** should · **Size:** L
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

**What the tools answer.** Plausible's Stats API filters by page path. Its version 2 is marked
beta, and one source gives 600 requests an hour. Matomo has `Actions.getPageUrl` for one page.
Google's Data API has daily and hourly quotas. Which Plausible plans include the API was not
found.

**A line already drawn.** `docs/seo.md` leaves out a script manager on purpose: a template slot
does the job without letting editors inject script. This keeps to that. A person chooses a tool
and gives its ID, and Crombolo writes a script it knows; nobody pastes one.

**Not this story:** counting visits ourselves. It means telling bots from people, privacy rules,
storage that grows with traffic, and pages served by a CDN that never reach the server.

## Decisions

Taken 2026-12-15, each asked on its own:

1. **Plausible, Google Analytics and Matomo,** all three in this story.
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
2. **The packages:** `@crombolo/plausible`, `@crombolo/google-analytics` and `@crombolo/matomo`,
   with no dependency but the contracts. Google's signs its own token from the service account's
   key with `jose`, which the repository has, rather than bringing in Google's client.
3. **Config:** `analytics: { tools: [plausible()], consent: 'always' }`. `consent` left out waits
   for the banner. With no tool named, only Settings, Analytics shows, saying how to add one.
4. **Setup** is per environment, in `key_value`, its key sealed (`secrets.ts`), so it needs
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
8. **Top pages:** the tool's list is matched to pages by address. Those outside the person's
   start nodes are dropped, so more are asked for than shown. Addresses that match no page, such
   as a product's, are listed by address to whoever starts at the root.
   Whichever of `602` and `603` is built first makes the section, and the migration that gives it
   to groups with Content. It shows only what there is: Top pages where a tool is set up, Site
   searches where they are counted, and no section where neither is.
9. **A separate front end:** the Delivery API answers the tool, its public ID and whether to wait
   for consent. `@crombolo/next-integration` gets a component that places the same script.
10. **Commands** through the same operations and a new `analytics` capability in the remote
    protocol.

**Order.** The provider and Plausible, with Settings and the script; consent; figures and the tab;
top pages; Google; Matomo; the front ends; the commands; docs.

**To check first, with a real account of each:**
- Which Plausible plans include its Stats API. One unofficial source says Business; not confirmed
  on Plausible's own pages. Its limit is 600 requests an hour for a key.
- Google's names for page address, host, views and visitors, its access scope, and what each
  report costs. A standard property has 40,000 tokens an hour, and 14,000 for one project.
- Whether Matomo takes its token in the body of a request and not only in the address, where logs
  would keep it. It has `requireConsent` of its own; waiting to load makes it unnecessary.

**Risks.**
- **New packages** have to be published for the first time, which a release does not do alone.
  Check how `@crombolo/shopify` was before the release that carries these.
- **A single-page front end** changes page without loading one, so it has to say so to each tool.
- **Ad blockers** stop these tools' scripts, so figures run low. The docs say so.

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
- **A separate front end** (Next.js, a single-page app) is given the tool and ID by the Delivery
  API, and places the script itself.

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
- [ ] The Delivery API gives a separate front end the tool and ID, and the Next.js integration
      places the script.
- [ ] The key is never in a page, a log, a change, an export or the audit log.
- [ ] With no tool set up, the back office shows nothing of this but its settings: no Analytics tab
      and no Top pages.
- [ ] Every operation is a `crombolo` command too, here and with `--profile`, with `-o json`:
      `analytics show`, `set`, `clear` and `check` for the setup, the key read from a prompt or
      standard input and never printed; `analytics page <page>` and `analytics top` for figures.
- [ ] Each command is in the CLI reference (`bun run cli:spec`), and a test runs each one
      against a running site, its refusals and exit codes included.
- [ ] Unit tests against a stand-in of each tool, and a conformance check for a provider of a
      site's own. Each tool is tried once against a real account.
- [ ] `docs/analytics.md` says how to set up each tool and what is sent to it; `docs/seo.md`
      points at it beside the script manager it leaves out.
