# Preview: tools for a developer, behind a switch

**Status:** accepted, stories `799`–`807`, planned 2026-12-25 · **Date:** 2026-12-23, reviewed 2026-12-24

**Written up as stories 2026-12-24, and planned 2026-12-25.** The detail and the decisions live in them: where this doc says
otherwise, the story is right.

| Story | What |
|---|---|
| `799` | The developer render, the report and `crombolo content inspect` |
| `800` | The switch, the panel and Components |
| `801` | Page data |
| `802` | Activity |
| `803` | What the page and its actions logged (open decision 12) |
| `804` | Timing |
| `805` | Route |
| `806` | Problems, the code's alone (open decision 10) |
| `807` | The page's head (open decision 13) |

**Not written up:** *Where is this from*, and problems with the content. Each is for a proposal of its
own (open decisions 10 and 11). The maintainer decided 2026-12-25 that content problems stay out of `806`.

Give the preview a switch for developers. With it on, the page is rendered with each component's
place marked, and the preview's toolbar opens a panel of tools beside the page: the components the
page was drawn from, the data it was given, what its forms and actions did, what is wrong with it and
what it cost. Builds on the preview and its toolbar ([`rendering.md`](../rendering.md#preview)), the
visitor switch (story 443) and what a preview intercepts
([`actions.md`](../actions.md#performed-only-on-the-live-site)).

## The problem

A developer changing a site's templates has the preview to look at and nothing to look into it with.

- **Which file drew this?** A page is a template in a layout, with blocks, partial views, forms,
  deferred parts and islands inside it. Nothing on the page says which is which. The names are known
  only when a template throws, when the error page lists the components that were rendering
  (`homePage › Layout › Card`, story 214).
- **What was it given?** To see a component's props or a page's values a developer writes them into
  the template and takes them out again.
- **What did the post do?** A preview's posts are intercepted. The page a post returns to lists what
  was held back under "Intercepted, not performed", and a workspace's *Temporary records* tab keeps
  what was made. What was sent, what the action answered and which fields it refused are not shown
  anywhere.
- **What is wrong, and where?** Type errors are a banner in development alone, a missing component is
  a placeholder in the page, a missing dictionary item is an empty space. There is no one list.
- **What did it cost?** There is no profiler ([`diagnostics.md`](../diagnostics.md#telemetry-and-profiling)),
  so a slow block is found by taking blocks out until the page is fast.

A developer on their own machine has a terminal and an editor to make up for some of this. One working
in the back office's template editor, in a workspace on a hosted site, has the preview and no more.

## The proposal

**The switch.**

- The preview's toolbar gets a developer switch, beside the visitor switch, for a person who has the
  Code section (`code`). Nobody else is shown it.
- On, the preview reloads as a *developer render* and the toolbar opens a panel beside the page, which
  can be put at the side or the bottom, resized, or opened in a window of its own, so the page keeps
  its width. Off, the preview is as it is today, byte for byte.
- The choice is kept in a cookie signed for that person, as the visitor switch's is
  (`crombolo-preview-member`). The site honours it only in a back-office preview, for that same person
  signed in, with Code. A preview link (story 368), a workspace's site and the live site never read it.
- It works in a workspace's preview (story 721) as in Main's.

**Components** (the first tool, and the one the rest hang from).

- **A tree** of what drew the page, nested as it rendered: the template, its layout, each block,
  partial view, form, deferred part and island. A component drawn many times in a list is one row
  with its count, opened to see each.
- **Pointing at one** in the tree outlines it on the page and scrolls to it. A component that drew
  nothing says so.
- **Picking from the page:** with the picker on, moving over the page outlines the component under
  the pointer, and a click selects it in the tree. The page's own links and buttons do nothing while
  the picker is on.
- **For the selected one:** its file, the props it was given, the page or block it drew and that
  one's type, and how long it took. Its file is a link to the back office's editor for it.
- **In a workspace,** a component whose file the workspace changed is marked.

**Page data.**

- The page the template was given: each property with its alias, its value as the template reads it,
  the language it came from and whether that was a fallback or a default.
- What else the render read: the language, the visitor (story 443's stand-in, or signed out), the
  site's settings, and each dictionary item, with the ones this language has no words for.
- Selecting a block in the tree shows that block's values in the same way.

**Activity.**

- Each post made from this preview, newest first: the form or action, what was sent, what it answered
  (accepted, refused and for which fields, a redirect), what was intercepted and not performed (an
  e-mail with *See the email*, an outside request, a change to a page), the temporary records it made
  and any job it queued.
- What is never shown elsewhere is not shown here: a field whose name ends in `password` is left out
  (story 742), and an answer to a sensitive field reads *Withheld* without the permission to see it
  (story 744).
- It lasts as long as the preview and is that person's own.

**Where is this from.**

- With the picker on *content*, a click on a piece of text or a picture says which page and property
  it came from, through which component, with a link to that property in the page's editor.
- A value put in an attribute (`alt`, `href`) cannot be marked where it is. It is listed against the
  component that read it.

**Problems.**

- One list for the page: type errors in the files it used (in development, where they are checked),
  missing components (story 184) and gaps, dictionary items with no words in this language, pictures
  with no alternative text, headings out of order.
- Each names its component, and selecting it outlines the place.

**Timing.**

- The time each component took, slowest first, with the lookups it made (`site()` reads, named
  queries, searches) and how long each took, and the render's total.
- A component that waits on something (an async component) is timed from its call to its answer, and
  says how much of that was its lookups.

**Route.**

- How the address was answered: the domain and language it matched, the page, the template chosen for
  its type, the middleware that ran in order, and a redirect where the page's code made one (the
  notice of story 206).
- What a visitor would be sent: whether copies are shared and for how long, and which files make the
  page each member's own, as the page's Info tab says (story 264).

**The visitor switch stays as it is.** Story 443 already previews signed out or as a member of chosen
groups, with a stand-in who is nobody. This proposal adds nothing to it; see open decision 7.

## How it would work

**A developer render marks where each component starts and ends.**

- The JSX runtime already calls a tracker round every component where error details are shown
  (`component-stack.ts`). A developer render uses the same call to number each component and put a
  comment before and after what it drew: `<!--c:12-->…<!--/c:12-->`.
- Comments, because a component may draw several elements, text alone or nothing, and a wrapper
  element would change the layout and what the site's CSS selectors match.
- A comment is only a comment in markup. Where a component draws inside `<title>`, `<textarea>`,
  `<script>`, `<style>` or an attribute its markers are taken out as the page is finished, and it is
  in the tree with no place on the page.
- Values are marked the same way for *Where is this from*, by the model's readers (`model.text`,
  `model.html`, a media value's tag), in a developer render alone.

**What the tools show is kept out of the page.**

- The tree, the props, the values, the timings and the problems are a *report* kept on the server
  for a few minutes under an id the page carries, and read by the panel from
  `GET <backoffice>/crombolo/api/preview/report/<id>`, as that person, with Code.
- So the page holds numbers and nothing else: no file names, props or values are in markup that a
  site's own scripts, or an extension in the browser, could read.
- A workspace's preview renders in the workspace's process where it changed a view (story 378). The
  report comes back from that process with the page.
- A deferred part is fetched by its own request (story 263) and brings a report of its own, which
  the panel joins to the tree at the part's place. An island is one row: what it draws in the
  browser is not the server's to see.

**The page carries one small script.**

- The panel lives in the back office, in the preview's toolbar, as the visitor switch does
  (`previewApp`). The page is in a frame and may be on another origin (the site's public address),
  so the toolbar cannot reach into it.
- A developer render adds `/crombolo/preview/tools.js`, served as a file so `script-src 'self'`
  holds, as live reload's is. It finds the markers, draws the outline and the picker over the page
  through the CSSOM, and talks to the toolbar with `postMessage`, answering only the back office's
  origin.
- It reads nothing from the page and sends nothing but a marker's number and its rectangle.
- A panel in a window of its own is the back office's page too. It talks to the toolbar it was opened
  from, which goes on talking to the frame, and closes with the preview.

**Nothing changes for anyone else.**

- A render without the switch writes no marker, keeps no report and carries no script, and tracks its
  components only where it does today. A preview is already `private, no-store`, so a developer render is never kept.
- A headless site previews in its own app ([`delivery-api.md`](../delivery-api.md), "Preview"). None
  of this reaches it.

**From the command line.** `crombolo content inspect <page>` prints the same report for a page's
draft: `--components`, `--data`, `--problems`, `--timing`, `--route`, with `--workspace`, `--profile`
and `-o json`. It is what an agent, or a check in CI ("no page has problems"), would use.

## Alternatives considered

- **A browser extension,** as React's developer tools are. Pages are drawn on the server, so the
  browser is sent finished markup: an extension sees no component, prop or timing unless the server
  records them and hands them over, which is the larger part of this work either way. It would replace
  only the panel, and each developer installs it, in each browser, released apart from the CMS, with
  one extension to work with every release in use and a sign-in of its own to each site. What it does
  better is room, as a tab in the browser's own tools, which the panel's own window answers, and
  pages opened outside the back office (open decision 5). Declined for now: one could be written later
  over the same report, with nothing here wasted.
- **A toolbar drawn in the page,** as Astro's and Next's are in development. It needs no back office,
  but puts its own markup and styles in the site's page, under the site's content security policy and
  beside its CSS, and a developer on a hosted site is in the back office already. It could be added
  later for `bun run dev`, from the same markers and report (open decision 5).
- **A wrapper element or a `data-` attribute per component.** A fragment has nowhere to carry an
  attribute, and a wrapper breaks `>`, `:first-child`, grid and flex children. Declined.
- **Markers in every preview,** so no reload is needed to turn the tools on. Every editor's preview
  would be slower and larger for tools most of them never open. Declined.
- **The report in the page,** as a block of JSON at its end. Simpler, with no endpoint and nothing
  kept, but it puts file names and a page's values where the page's own scripts can read them.
  Declined.

## Pros and cons

**For.**
- The questions a developer asks of a page are answered where they are looking at it, on a hosted
  site as on their own machine.
- It is built from what is already there: the component tracker, the preview's toolbar, the signed
  cookie, the file-served script, what a preview intercepts.
- The report is useful without the back office: from the command line, to an agent and in CI.
- A preview with the switch off does not change, so there is nothing to pay for not using it.

**Against.**
- A second way to render a page, which has to keep giving the same page as the first. A marker in the
  wrong place is a page that looks different with the tools on, which is the one thing they must not do.
- *Where is this from* marks values as well as components and is the costliest part. Values in
  attributes are never more than listed.
- The report holds a page's values and its props for a few minutes. It is one more thing that must
  honour who may see what.
- Timing a render that waits on several things at once gives numbers that do not add up to the total,
  and has to say so plainly.

## Recommendation

Build it in four cuts, each useful alone. The report comes before any screen: it is the difficult
part, and the command shows it works before a panel is designed round it.

1. **The developer render, the report and the command.** `crombolo content inspect` prints what drew
   a page, with its props and times. This settles the markers and the report, which everything else
   uses, and is of use at once to an agent and in CI.
2. **The switch, the panel and Components,** with the script, the outline and the picker.
3. **Page data and Activity.** Both are lists over things the server already knows.
4. **Problems, Timing and Route,** then **Where is this from** last, once the markers have been lived
   with.

The panel is significant new interface, so its design board is approved before the second cut is
planned.

## Found on review, 2026-12-24

Read against the code. Each is to be settled before stories are written.

- **A site on several servers.** A report "kept on the server" is on the one that drew the page, and
  the panel's request may reach another. It is kept in the database, as a preview's temporary records
  are, or the panel's request has to be answered by the server that holds it. The same holds for
  Activity.
- **What a report may hold.** Props are whatever a template passes: a member, a key, a function, a
  whole page. They are cut to a size, a value under a name the log already hides (`password`, `token`,
  `secret`, `key`) is withheld, and what cannot be written out is named by its kind.
- **Islands.** A marker inside an island's markup is one the browser's copy does not draw, and it may
  not take the server's markup over cleanly. No marker is written inside an island.
- **Comments are not quite nothing.** `:empty` no longer matches an element holding only a comment,
  and a script that walks child nodes meets them. The test that a page is the same with the tools on
  compares what a browser lays out as well as the markup.
- **A template that throws.** The error page names the components that were rendering. The tools open
  on it too, with the tree as far as it got and the one that threw marked.
- **The tracker's cost.** It runs today only where error details are shown. A developer render on a
  production site turns it on for that request alone, and what it adds is measured and written here.
- **Two kinds of problem in one list.** A missing component or a type error is the developer's.
  A picture with no alternative text or a heading out of order is mostly the editor's, who is not
  shown this panel (open decision 10).

## Open decisions

1. **What the switch is called.** "Developer tools" says what it opens. "Development mode" suggests the
   site itself behaves differently, which it does not.
2. **Who has it.** Recommended: the Code section. The alternative is a permission of its own, for a
   site that wants designers to see the tree without editing templates.
3. **On a production site.** Recommended: yes, as it is behind a permission and a hosted site's
   developers work nowhere else, with a setting to turn it off. The alternative keeps it to
   development, as live reload is.
4. **Whether editors get *Where is this from*.** It answers an editor's question too ("where do I
   change this?"). It would need values marked in every preview, which this proposal declines for
   cost. To be measured in cut 3 before deciding.
5. **A panel in the page for `bun run dev`,** for a page opened outside the back office.
6. **How long a report is kept,** and how many per person. Recommended: five minutes, the newest
   twenty.
7. **A fuller stand-in for the visitor.** Story 443's stand-in has groups and no properties, on
   purpose. A developer testing a personalised part may want to give it some. Left out here.
8. **A date to preview at,** to see a page with its scheduled release or expiry applied. Left out here.
9. **Opening a file on disk** from the tree in development (`vscode://file/…`), beside the link to the
   back office's editor.
10. **Where content problems are shown.** Recommended: Problems keeps to what a developer mends, and
    alternative text and headings go to the editor, in a proposal of their own.
11. **Whether *Where is this from* stays in this proposal.** It is the costliest part, marks values
    as well as components, and answers an editor's question more than a developer's (open decision 4).
    Recommended: a proposal of its own, built on these markers.
12. **What the page logged.** A developer on a hosted site has no terminal: what the page's code and
    its actions wrote to the log during this preview, shown with the component or the post that wrote
    it. Recommended: add it, with Activity.
13. **The page's head.** Its title, description, canonical address, other languages' addresses,
    sharing tags and structured data, with what is missing. Recommended: add it, as a small tool.

## Outline of the work

- **The developer render.** The signed cookie and its checks; the tracker numbering components and
  writing markers; markers removed where a comment is not one, and none in an island; the report, cut
  and withheld as above, kept where every server reads it and aged out; the endpoint; a workspace's
  process returning its report; deferred parts' own reports. Tests that a page with the tools on is
  the page with them off once the markers are taken out, for Harbourstone's and the demo's every
  template.
- **The command.** `crombolo content inspect`, local and by `--profile`, with its reference and tests.
  Built with the developer render, before the panel.
- **The toolbar and Components.** The switch as a `previewApp`; the panel, its place and size
  remembered per browser, and its own window; `tools.js`, the outline and the picker; the tree with
  counts, details and the link to the editor; the workspace's mark. Design board first.
- **Page data.** Values, language and fallback from the model's readers; dictionary items read and
  missing; a block's values.
- **Activity.** What a preview's posts already record, gathered per preview, with what was sent and
  answered added, under stories 742's and 744's rules.
- **Problems, Timing, Route.** Each a section of the report and a tab of the panel, and a flag of the
  command.
- **Where is this from.** Value markers, the content picker, the link into the page's editor at a
  property; its cost measured against open decision 4.
- **Docs.** `rendering.md` (Preview), `writing-components.md` (The development loop),
  `permissions.md`, the CLI reference, release notes, and a walkthrough on the demo site.
