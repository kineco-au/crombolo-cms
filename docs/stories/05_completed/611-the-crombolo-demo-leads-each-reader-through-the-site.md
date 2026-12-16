# 611 — The Crombolo demo leads each reader through the site

**Epic:** O — Building a site · **Priority:** should · **Size:** L
**Depends on:** 578

## Story

As an editor or a developer looking at Crombolo, I want each page of the demo site to offer the
next one that matters to me, so that I get from the home page to a tour, or to a site of my own,
without working out the menu.

## Context

Written 2026-12-16 from a read of every English page of `demo/crombolo`, and drawn up as a
[design board](https://claude.ai/artifact/2FwiTFLQYDyxSMMjD3Gktx) (private to the maintainer), which
has the menus, both journeys, ten pages and the copy.

- **The menu mixes three kinds of thing** in eight links: who you are (For editors, For
  developers), what it does (Features, Shopify) and where to look (Blog, Getting started,
  Documentation, Contact).
- **For developers leads to a contact form.** Its "Start a site" button opens Contact, and the page
  never links to Getting started or Documentation. The home page's "Start a site in a minute" goes
  to For developers.
- **20 of the 21 feature pages link only back to the list.** Selling with Shopify also links to
  `/shopify`. Blog posts link only back to the blog.
- **No page links to Documentation;** only the menu does. The last step of Getting started has no
  next page.
- **Getting started numbers three choices as steps:** A Fresh Site's next step is Use A Template,
  then Start From Source. A reader needs one of them.
- **Features are sorted as Editing, Structure and Delivery,** which do not say who each is for.
- **Ten feature pages have no screenshot,** and show as bare text among the pictured ones in the
  list.
- **The home page names two licences:** Apache 2.0 at the top and MIT further down, and MIT in both
  places in Spanish. `LICENSE` is Apache 2.0.
- **It is built on 578's branch,** which adds the `/shopify` page and its menu link, and merges back
  into it.

## Decisions

Taken 2026-12-16, the first five from the board:

1. **Two role menus,** For editors and For developers, each opening a panel of stages. Beside them
   Features, Documentation and Blog, then search, the language switch and a Get started button.
2. **Contact and Shopify leave the menu.** Contact is in the footer and at the end of the editors'
   path. `/shopify` is reached from Selling with Shopify.
3. **Every feature page belongs to one role,** at one place in its path.
4. **No page moves,** so no address changes in either language.
5. **The ten missing screenshots are part of this story.**
6. **A path is kept on the feature pages.** Each Feature has a role and a stage, and its place in
   the stage is its place in the page tree. Chosen over keeping the paths in the main menu, as items
   nested below each role.

7. **Started before 578 is done,** from its branch, and merged into that branch when complete.
8. **The copy is approved in one go,** English beside Spanish, before any content file is edited.
9. **The menus are checked once in a browser,** on a throwaway copy: by keyboard, with scripts off
   and at phone width. Nothing is added to the browser suite.

### The paths

| For editors | Pages |
| --- | --- |
| Write | Blocks, The Library, Media with crops, Selling with Shopify |
| Work together | Workspaces, Comments, The Inbox |
| Publish | Publishing and approvals, History, Forms and workflows |
| Reach more people | Languages, Sending for translation, Search engines and sharing, Links that keep working |
| *Ends at* | Contact, asking for a tour |

| For developers | Pages |
| --- | --- |
| Get started | A fresh site, Use a template, Start from source, Building your changes, Deploying your changes |
| Build | Next.js front ends, Content for apps, Extensions, Private pages, Search |
| Run | From staging to live, Webhooks |
| Look it up | Command line, Configuration, Source code |
| *Ends at* | Documentation |

## Plan

1. **Role and stage on a Feature** (`feature.type.ts`): two mandatory dropdowns in place of
   `category`, stored the same in every language, with their words in the dictionary, as categories
   are now. One shared file, in place of `categories.ts`, holds each role's stages in order. It and
   the page tree give the path: the stages in their order, and each stage's pages in the tree's.
   The features are put in that order in the tree, which changes no address.
2. **The header** (`layout.tsx`): the role menus as `<details>`, as the language switch is, so they
   need no script. One menu on a phone, with the stages below each role. The main menu keeps only
   the top links. A role's panel is read from the features, so it cannot disagree with their paths;
   Get started and Look it up, which hold no features, are read from the pages below Getting started
   and Documentation, and the source code's address from the site settings.
3. **The footer** (`site-footer.tsx`): each role's stages, read the same way, then Features, Blog
   and Contact from a second menu, `footer`. The name, tagline and social links stay.
4. **Feature pages** (`feature.tsx`): the role's stages at the side with this page marked, and Back
   and Next below. Next goes on from one stage to the next, and from the last page to Contact or
   Documentation.
5. **Related pages:** a link picker on Feature and Blog Post. Each post links to the feature it is
   about, and a feature to its guide or post: Workspaces to Building your changes, From staging to
   live to Deploying your changes. Rehearse your upgrades links to the Operations commands.
6. **The Features list** (`featureList.tsx`): grouped by stage and filtered by role. `category`,
   its data type and its dictionary words go.
7. **Home:** a panel for each role with its stages, then three points that each lead somewhere, and
   "Start a site in a minute" opening Getting started. Needs a block for the two panels.
8. **For editors and For developers:** one Feature Row for each stage. A Feature Row can name a
   stage, and then lists that stage's pages, read from the features. For editors ends at a
   tour; For developers at Getting started.
9. **Getting started** (`step-links.tsx`, `contentPage.type.ts`): a page can be marked as one of
   several ways in. Each of the three goes on to Building your changes, and Deploying your changes
   ends at three places: Build, Run and Documentation.
10. **Documentation:** the guide, the command areas and the groups of settings on one page. It is
   generated, so the change is in `writeDemoDocs` (`scripts/docs-site.ts`), never in
   `documentation.ts`.
11. **Contact** asks about a tour. `/shopify` ends at Use a template, which has Harbourstone.
12. **The licence** is Apache 2.0 wherever the home page names one, in both languages.
13. **The screenshots,** below.
14. **Spanish** alongside: every changed page, the menu's and footer's labels, and new dictionary
    words.
15. **Rebuild** with `bun run build:template`, and add to the release notes.

**No CLI command:** this changes one demo's content and templates and adds no operation. Its menus,
pages and media already have commands.

## Screenshots

Each is taken from a running site, at 1,600 by 1,000 and framed on the same ground as the others,
with alt text and a row in `CREDITS.md`. Names in them are invented, and no token, key or real
address shows.

| Feature page | What it shows |
| --- | --- |
| Comments | A page with its comments open: a mention, and its reply |
| The Inbox | An approval, a form entry and a mention, waiting |
| Sending for translation | Choosing the pages and languages to send |
| Private pages | Choosing the member groups who may see a page |
| Extensions | What an extension may do, shown before it is installed |
| Links that keep working | A renamed page's old address, and where it goes now |
| Search engines and sharing | A page's title, description and sharing picture |
| Content for apps | A published page's data, in a terminal |
| Next.js front ends | A draft previewed on the Harbourstone Next.js demo |
| Webhooks | A webhook with its deliveries, one of them tried again |

Also retaken, as they show the old header: `site-editors`, `site-search` and `preview-mode`, and
`site-home` if a page uses it by then. The five `shop-` pictures have no file describing them, so
their file names are read out as alt text; each gets one.

## Tests

`tests/crombolo-demo.test.ts` holds today's menu, the category filter and the six Getting started
steps in a line, so those change with it. New ones:

- every feature has a role and one of that role's stages;
- every feature is in its role's path, once, and Next from each role's first page reaches all of
  them and then the path's end;
- the same in Spanish, with no English address in it;
- every feature has a picture with alt text that is not a file name;
- the home page, both role pages, every feature, every Getting started page and every blog post
  link to a page other than the list they are in.

## Built

- `components/shared/paths.ts` holds each role's stages in order, `pathOf` and `neighbours`.
  `role-links.ts` reads the menus from it, the features and the pages the site settings name.
- **Site Settings** names five pages: For editors, For developers, Getting started, Documentation
  and Contact. The header, the footer and the paths' ends find them there.
- `site-header.tsx` has the desktop menus and one menu for a narrower screen, all `<details>`. The
  two role menus share a name, so opening one closes the other.
- The home page's panels and points are **Columns**, a block holding Role Panel or Point blocks.
- **Content Page** has a tick, One of several ways in, for Getting started's three choices.
- Feature and Blog Post have **Read more**; a Feature Row names a stage, or its own links.
- The page editor, publish options, dictionary and home page pictures were retaken too: they
  showed the old category field, its words or the old header.
- Checked once in a browser on a throwaway copy: the menus by keyboard at 1,400 wide, then at 390
  wide with scripts off, in English and Spanish.

## Acceptance criteria

- [x] The header has the two role menus, Features, Documentation, Blog, search, the language switch
      and Get started. The menus open with a keyboard and without scripts, and work at phone width.
- [x] Each of the 21 features shows its role's path with itself marked, and Back and Next. Next
      leads an editor to Contact and a developer to Documentation.
- [x] An editor gets from Home to a tour, and a developer from Home to Deploying your changes and
      then Documentation, by the links in the pages alone.
- [x] Changing a feature's role or stage, or its place in the page tree, changes the header's panel,
      the side path, Back and Next, the role's page and the Features list together, with nothing
      else to edit.
- [x] Features are filtered by For editors and For developers, and grouped by stage.
- [x] Each of the three ways in to Getting started goes on to Building your changes, and Deploying
      your changes offers Build, Run and Documentation.
- [x] Every blog post links to the feature or command it is about.
- [x] Documentation lists the guide, the command areas and the groups of settings, and is still
      generated by `build:template`.
- [x] Contact and Shopify are out of the header, and both can still be reached by links.
- [x] The ten feature pages without a screenshot have one, with alt text and a `CREDITS.md` row, and
      no screenshot shows the old header.
- [x] Every page's address is as it was, in English and Spanish.
- [x] The home page names Apache 2.0 alone, in both languages.
- [x] Spanish has all of it: menus, paths and pages. Alt text is kept once, in English.
- [x] The maintainer has read the new copy before it goes in.
- [x] `bun run build:template` leaves nothing changed, and the release notes have it.
