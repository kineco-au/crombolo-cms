# Extensions in their own process

Story 311. An extension's server half runs in a Deno process of its own, apart
from the CMS, holding nothing it was not granted. The CMS stays on Bun. Why
Deno, and why not the whole CMS, is decision D1 in
[`extension-threat-model.md`](extension-threat-model.md); what an extension may
ask for is [`bundles.md`](bundles.md), "Permissions".

## What runs where

| | Where it runs |
|---|---|
| The CMS, its database connections, its secrets | The Bun process, as before |
| An installed extension the CMS starts (granted, listed under `extensions` or granted in Installed) | A Deno process per extension |
| An extension the site's `crombolo.config.ts` still imports | The Bun process: importing a module runs it, so it is the site's own code, unconfined. The boot warns, and says to list it under `extensions` instead |
| An extension's components (story 312) | Its Deno process: each is a `render` call, and its HTML goes in the page |
| A field it makes for the site's forms, and a function an action calls (story 750) | Its Deno process: the input's HTML goes in the form, its check decides an answer, and a function runs from the queue |
| An extension's described screens (story 323) | Its Deno process answers each as data; the back office draws it with its own element. Nothing of the extension's runs in the page |
| An extension's back-office code | Nowhere: refused since story 431. Its screens are described |

## Starting one

At boot, and as one is granted or turned on while the site runs (story 346), for
each granted extension (`startExtension`, `packages/server/src/extension-discovery.ts`),
installed in its own root, `extensions/<id>/` (story 326; one installed as a
dependency of the site is named and not started):

1. **It is built** (`buildExtension`, `extension-process.ts`): Bun bundles the
   package's server entry, resolved from its root, its own dependencies and the extension SDK into one
   file, `.crombolo/extensions/<id>/build/server.js`. Nothing of it runs in the
   CMS while it is built: a Bun macro, which would, is refused.
   `@crombolo/crombolo/bundle`, `@crombolo/extension` and `@crombolo/common` all
   resolve to the CMS's own copy of the SDK.
2. **It is started** under Deno, with:

   | Flag | What it allows |
   |---|---|
   | `--allow-read` | its server half's folder and its build, nothing else |
   | no `--allow-write` | it writes nowhere: it keeps its files through the host (story 435) |
   | `--allow-net` | the hosts of the origins its grant gives `http.outbound`; nothing when it asks for none |
   | `--v8-flags=--max-old-space-size=256,--disallow-code-generation-from-strings` | a 256 MB heap, and no code run from text: `eval` and `new Function` throw (story 435) |
   | `--no-prompt --no-remote --cached-only --no-config --no-npm --no-lock --node-modules-dir=none` | it loads only what it was built with, and asks for nothing at run time |

   Everything else is Deno's default, which is no: no environment (`Deno.env`
   is refused, and the process is started with none of the site's), no other
   files (`.env`, the SQLite file, `crombolo.config.ts`), no programs, no native
   code, no other hosts. So what it runs is what was installed: it can neither run
   text it fetched nor save a module to load later, and its build refuses an
   `import()` of a module named at run time in its own code.
3. **It describes itself:** the SDK's runner calls the factory `crombolo.server`
   names with the extension's settings, and sends back its id, section,
   capabilities, routes, tables, media folders, fields, functions, components and
   screens, and the names of any jobs, schedules and event handlers, so the start can
   refuse them (story 459).
4. **It is mounted** (`isolatedBundle`): an ordinary `ServerBundle` built from
   that description, whose handlers send each call to the process. The host's
   checks (`bundles.ts`, story 309's grant) run on it exactly as on one
   in-process, before anything is sent.

One that cannot start is left off and the site starts, or runs on, without it.
Installed shows "Could not start" with the reason, and so does the health check
"Installing code"; a grant or a Turn on made while the site runs says it in its
answer too. The reasons:
- it fails to build, or to load under Deno: a Bun API such as `Bun.file` or
  `bun:sqlite`;
- its factory throws;
- it offers `middleware`, which only the site's own code may (it would put a
  round trip on every request);
- it still declares `forms`, which `fields` and `functions` took the place of in 0.109.0: the reason names
  what is in it and what to declare (story 750);
- it declares jobs, schedules or content event handlers, or asks for `events.content`,
  each named (story 459, "No headless work" below);
- it answers routes on the site or ships pages, and declares no root; or it answers a
  route outside its root (story 459, "Its root" below);
- on Postgres, its tables' role cannot be created by the CMS's database user
  (`OwnerSetupNeededError`, which says what to run). A host avoids it by making
  the role first with `ownerSetup` (story 321, `data-model.md`);
- started while the site runs, a site route another already answers, which the
  reason names with its owner.

## Made before 0.94 (stories 521, 531)

An extension is refused at `extension check` and at every install where it carries one of
the folders definitions were kept in before 0.94: `components/pages/`, `components/blocks/`, `components/compositions/`, `schema/data-types/`, `schema/media-types/`, `schema/forms/` and `schema/workflows/`. The message names each
folder it holds and says to make it again with 0.94. An empty one is not counted, and one
made with 0.93 that carries none of them, server code only for instance, is taken as it
is. The rule is the same for a bundle ([`bundles.md`](bundles.md)).

## What it can't bring (stories 540, 1372)

- **Member types** (`schema/member-types/`) are the site's own: an extension with one is
  refused.
- **User groups** (`schema/user-groups/`), **languages** (`schema/languages.ts`) **and
  approval workflows** (`components/workflows/`) are left out, and the rest of it is installed.
  `extension check` and each install, an upgrade too, name them: *Left out, as an extension
  brings no user group, language or approval workflow: …* Say in its README which groups,
  languages and workflows it needs, for the site to add. Content in a language the site
  doesn't have isn't applied until the language is added, and the install says so.

The casing of a folder makes no difference. An upgrade leaves in place a workflow, group or
language that the extension brought before 0.118.0.

## A root of its own, and every node (story 459)

An extension runs once per site, beside it, and owns at most one place in it.

- **No headless work.** Jobs, schedules and content event handlers had nobody behind
  them, which a site that takes every change in a workspace has nowhere to put. An
  extension declaring one, or asking for `events.content`, is refused at
  `extension check`, discovery and install, each by name; one installed before is left
  off at start, with the reason in Installed and `crombolo extension list`. What one
  did belongs in the site's own code, or is a person's action on one of its screens. A
  bundle the site's config imports is the site's own code, and keeps its jobs and
  events.
- **Its root.** An extension with public routes, or whose payload ships pages, declares
  the path it owns and its root page's content type:

  ```json
  "crombolo": { "root": { "path": "/shop", "type": "shopRoot" } }
  ```

  One with only screens, sections, back-office routes or components declares none and
  takes no path. Without one, such an extension is refused at check, discovery and
  install; installed before, it is left off at start, saying so. A `routes.public`
  path outside the root is refused at check (a path written in its source) and at start
  (every path it describes). The root page, its guards and what the package ships are in
  [`bundles.md`](bundles.md), "An extension's root".
- **Public routes** answer under the root, reads and visitors' writes alike. On a
  workspace's address they read that workspace's content: `api` carries the workspace,
  which the host vouches for, and the API lets the extension read it there and nothing
  else. A visitor's write there answers 409, "This is a workspace's preview", so trying
  a page out in a workspace puts no test entries among real ones.
- **Writes are the person's, in their workspace.** The back office sends its workspace
  (`Crombolo-Workspace`) on calls to an extension's routes and screens, as on its own
  Management API calls (`workspace-client.js`, `extension-screen.js`). A call through
  `api` made while answering one carries that request's workspace
  (`BundleCaller.workspace`, `createBundleApi`'s `workspace`), and the API holds it to
  the rules its own calls meet: one the person may use, `mine` opening their own, a
  published one refused. A call that names none, as where the tab is in Main, is refused with
  409, *Main takes changes only from a workspace: make this change in one.* (story 1119).
- **Writes of its own, from a job, an event or a visitor's request, go to Main,** as none has a
  workspace to name (story 1119). With `content.write` it makes, publishes, takes down and deletes
  pages, and moves one that isn't live; to move a live one is refused with 400. It saves no page
  that is there, live or not: the API asks for the revision it was read at, which a call through
  `api` can't send (428; story 1280). With
  `media.write` it adds and deletes media, and changes none that is there. What a workflow covers is
  refused, naming it. A job acting for whoever granted it (`user.delegate`) writes as that person,
  and is refused as they are.
- **Every node runs it.** A `web` node loads the site's extensions too, for their
  components, public routes and writes to their own tables, which every node opens
  (only a node that owns the database migrates them). Through `api` it reads the site
  there as anywhere; a write to the site's content is refused there with 409, "This node
  serves the site only". Screens and back-office routes stay with the nodes that serve
  the back office. With more than one node, its tables need Postgres, which the install
  says beside `data.tables`.
- **A change to its items waits for its version** (story `462`). A change touching its root,
  the pages it ships or its types names it at the version installed where the change was
  made, and applies only where the same version runs. On a site with an older one it stages
  and waits; upgrading the extension there releases it, and Apply goes through with nothing
  sent again. On a site with a newer one, or without it, it is refused. Upgrading where
  content is made leaves each workspace that changed one of its items before the upgrade a
  finding to settle at its publish. [`changes.md`](changes.md), "An extension's version".

## The channel

The CMS and the extension talk over the process's standard input and output, in
frames of JSON, each prefixed with its length (`@crombolo/extension/channel`).
The extension's console is sent to the site's log, since standard output is the
channel.

- **Calls from the CMS:** a route, a screen, a component's render, a form's field's
  input or check, a function an action calls, a table step's backfill. Each carries what the handler is given, encoded:
  - data as data, dates, bytes, maps, URLs, errors and a route's `Result`
    tagged so they arrive as themselves;
  - each function (a capability method, `setCookie`, `member()`) as a number in
    that call's table, which the extension calls
    back. The table is dropped when the call answers, so a capability kept for
    later no longer works;
  - each `AbortSignal` as a number, aborted on the other side when it aborts
    here.
- **Bodies are streamed** in 64 KB chunks: a request's body is sent as the
  extension reads it, and a response's as the extension writes it. A route that
  hands its own request to `media.create` sends it back by reference, unread.
- **`site()`** is not offered: an extension reads content through `bundle.api`.

## Components

Story 312. An extension's factory declares its components as it declares its
routes, `components: { brochure, card }`, each a render function or a module with
a `default` and, for a page template, the `layout` it suggests. They are built
into the same file as its server half.

- **What renders where:** the page, its layouts and the site's components render
  in the CMS. When the render reaches one the extension owns (a page's or a block's
  template, offered under its type's name, or `<Extension use>`), that one
  component is a `render` call (`extension-components.ts`), and its HTML goes in
  its place. The renderer finds it where the site has no component of that path
  (`Renderer`'s `extensionComponents`).
- **The page, live:** its props cross as any call's context does. A page's
  `model`, its values and `nav` are lent by reference: their methods are calls
  back to the CMS, and an object passed back (`nav.children(model)`) arrives as
  itself. Each lent function runs in the render's own async context, so what
  marks a page personal still does. `searchParams` is asked for only when read.
- **The layout:** a page template sits in the site layout its `layout` setting
  names, a setting of type `layout` the install panel and `extension install
  --layout` offer, preselecting the extension's suggestion when the site has it.
  Without one, the layout the component suggests is tried, and failing that the
  page renders on its own.
- **`templates`:** without it, its components render nothing, and the log says
  why.
- **No script reaches the page** (story 330). What a component renders is held to
  the HTML Sanitizer API's safe baseline, the part of `setHTML()` no configuration
  turns off (`sanitiseHtml`, `@crombolo/render`): `script`, `iframe`, `object`,
  `embed` and `frame`, and SVG's `script` and `use`, go with what is inside them;
  every event handler attribute goes; a `javascript:` URL on `a` and `area`
  `href`, `form` `action`, `button` and `input` `formaction`, SVG `a` and MathML
  `href` goes, however it is written. Classes, styles, images and the rest stay as
  written. The lists are copied from the standard's data, and a test holds them to
  it. What was removed is logged once a boot for each component. The site's own
  components are its code, and untouched.
- **Refused at build:** browser code (`'use client'`, `'use deferred'`), and
  importing any of the CMS's packages but `@crombolo/extension`,
  `@crombolo/crombolo/bundle`, `@crombolo/common` and the JSX runtime.

## Fields and functions

Story 750. What an extension adds to the site's forms: fields for their types to name, and functions
for their actions to call.

```tsx
export function acmeForms() {
  return {
    id: 'acme-forms',
    section: 'settings',
    capabilities: [],
    fields: {
      postcode: {
        name: 'Postcode',
        stores: 'string', // string, strings, number or boolean
        settings: [{ key: 'country', label: 'Country', kind: 'text', required: true }],
        validate: (value, { country }) => (fits(value, country) ? undefined : 'That is not a postcode'),
        input: ({ name, id, value, required, invalid, describedBy, autocomplete }) => (
          <input
            name={name} id={id} value={value ?? ''} required={required} autocomplete={autocomplete}
            aria-invalid={invalid ? 'true' : undefined} aria-describedby={describedBy}
          />
        ),
      },
    },
    functions: {
      handoff: async (given, { fetch, sendEmail, log, signal, attempt }) => {
        const answer = await fetch('https://crm.example/leads', { method: 'POST', body: JSON.stringify(given) })
        if (answer.status >= 500) throw new Error(`The CRM answered ${answer.status}`)
        if (!answer.ok) return { ok: false, error: `The CRM answered ${answer.status}`, retry: false }
      },
    },
  }
}
```

A field's name and a function's are camelCase. How the site uses each is in [`forms.md`](forms.md), "A field from an
extension" and "A function of an extension".

- **An input** must send its answer under `name`, and nothing else: that is all of it the form reads. It is
  held to the safe baseline a component is, and to more, as it stands in a form of the site's: a `<form>`, a
  `formaction` or `form` attribute, and a `name` that is not the field's are taken out too
  (`sanitiseFieldHtml`). What was removed is logged once a boot. It asks for `templates`, without which none
  of its fields is drawn.
- **`validate`** answers a message, or nothing for an answer it takes. It has five seconds, as `input` has. Whatever
  else happens refuses the answer.
- **A function** is given the action's data, the attempt and a signal that aborts after a minute. A throw, or `{ ok: false,
  error }`, is tried again; with `retry: false` it is not. `error` is shown in Background jobs, so put no answer of a
  visitor's in it.
- **Its `fetch`** reaches the origins its `http.outbound` names, as `bundle.fetch` does and is recorded, and `sendEmail`
  sends through the site's own provider.
- **It is told nothing else** of the post: not the form, who sent it, nor the other answers.

`crombolo extension show <extension>` lists them, here and with `--profile`.

## Screens

Story 323. A screen is data the server half returns, from a small catalogue, and
the back office draws it with its own components. No markup, script or style of
the extension's reaches the page, so a described screen needs no permission: it
can show only what the server half can fetch, which its grant governs.

```ts
import { button, cell, field, form, row, screen, table } from '@crombolo/extension'

export function redirects() {
  return {
    id: 'redirects',
    section: 'settings',
    capabilities: ['redirects'],
    screens: {
      rules: {
        view: async ({ bundle }) => screen('Redirects', [table(['From', 'To'], rows(await bundle.redirects.list()))]),
        actions: { save: async ({ bundle, input, state }) => ({ screen: …, state, notice: 'Redirect added.' }) },
      },
    },
  }
}
```

- **Where it appears:** a manifest entry names it with `"screen": "<id>"` in place of
  `element`, at `"crombolo.schemaVersion": 6`. An entry names a screen or a module,
  never both, and a screen needs a server half. The server points the entry at the
  back office's own element, `crombolo-extension-screen`, told the extension and
  the screen in `meta.cromboloScreen`.
- **The catalogue:** `screen` (a title, a toolbar of buttons and a `search`, a body);
  `table` with `text`, `code`, `tag`, `link` and `date` cells and per-row buttons;
  `form` with `text`, `number`, `boolean`, `choice`, `page`, `media`, `member` and
  `secret` fields, and from story 329 a `list` field (rows of `text`, `number`,
  `boolean` and `choice` sub-fields, added and removed in the browser, within its
  `min` and `max`, sent as an array of objects); any field may be `readOnly`,
  drawn disabled and never sent back; `button`; `notice`; `problem`; `empty`; `tabs`, with no tabs
  inside; `progress`. The builders are exported from `@crombolo/extension`, and
  the types from `@crombolo/extension/screens`. It grows by request: each addition
  is host code.
- **The call:** `POST <back office>/crombolo/api/bundle/<id>/_screen/<screen>` with
  `{ action?, input?, state? }`, gated on the extension's section as its routes
  are. A view or an action is given `bundle`, `caller`, `principal`, `state`,
  `input`, `side` and `signal`, as a back-office route is; `side` is `live` where the
  back office's live side shows it (it sends `Crombolo-Side: live`), else `here`
  (story 545), and answers a screen or
  `{ screen, state?, notice? }`. The back office keeps `state` per open screen and
  sends it back, so the process holds nothing between calls. A handler that
  throws, a refused capability included, answers `{ problem }`, and the last
  screen stays with the message above it.
- **What stays in the browser:** a field's `visibleWhen`, a hint's `when`, a
  field's `required`, `pattern` and length or range, and a button's `confirm`,
  asked in the back office's own dialog. A button with `submit` sends its form's
  visible values as `input.values`, once they pass. A `page`, `media` or `member`
  field opens the back office's own picker, with the user's own permissions, and
  the extension receives a key.
- **Held to the catalogue twice.** The server normalises every answer
  (`extension-screens.ts`): an unknown node is dropped and logged once per call
  in the extension's log, every displayed string is a string, a link is kept
  only to `http`, `https`, a path on this site or `section/…`, and a `secret`
  field's value is never sent to the browser. The element then sets every string
  as text, and never uses `unsafeHTML`; a test says so.
- **A section of its own** (story 431): `crombolo.sections` in its package declares
  each by its manifest alias, its address and its places, each place a menu of
  screens it describes. The section is a grant of its own, offered in each user
  group's Access; its places show in the row under the header, as Content's do, and
  each menu beside the screen it opens:

  ```json
  "sections": [{
    "alias": "Acme.Section.Reviews", "path": "reviews", "label": "Reviews",
    "places": [{ "alias": "queue", "label": "Queue",
      "menu": [{ "alias": "waiting", "label": "Waiting", "screen": "waiting" }] }]
  }]
  ```

  Its server half gates its routes on that alias. A section whose alias or address
  another extension or the site claims refuses the start, naming both. Where a site
  names its live site (story 545), `"side"` puts the section on the live side
  (`"live"`), on each (`"both"`, one grant), or on this side (`"here"`, the default):
  it is the section manifest's `meta.cromboloSide`, and its screens learn which side
  they are on from `side`. The live site's own tables are read in its Custom tables (story 549, [`remote-protocol.md`](remote-protocol.md)).
- **No back-office code** (story 431). An extension's screens are described, and
  nothing of the extension's runs in the back office: `backoffice.code` (story 320)
  and the Unrestricted level are retired. A manifest naming a module, a
  `src/backoffice/` folder, or `backoffice.code` is refused at `extension check`,
  discovery and every install, saying to describe its screens; one installed before
  is left off at start, saying so. Code a site's developers choose to run in the back
  office is the site's own, in its site package (`docs/rendering.md`, "Staff screens"):
  an author's library for that is published as an ordinary npm package the site's
  back-office code imports.

## The live site

Story 545. Where a site names its live site (docs/configuration.md, "The live site"), the
back office's switcher shows whether it answers, a short label and link between its two
sides, and (story 830) a badge after this site's name where it needs attention. An
extension's server half may supply any of them:

```ts
export function host() {
  return {
    id: 'host',
    section: 'settings',
    capabilities: [],
    liveSite: {
      state: async () =>
        (await asleep())
          ? { reason: 'Asleep until someone visits', action: { label: 'Wake it', href: 'https://host.example/wake' } }
          : undefined,
      between: async () => ({ label: `${await waiting()} waiting`, href: 'section/changes' }),
      attention: async () =>
        (await storageNearlyFull())
          ? { label: 'Storage nearly full', href: 'https://host.example/storage' }
          : undefined,
    },
  }
}
```

- **`state`** answers why the live site isn't answering, and an action to offer beside Try
  again, or nothing. It is asked before this site calls the live site, so a host that says
  it is asleep is sent nothing and never woken. A host whose live site sleeps when idle
  should answer it.
- **`between`** answers a label and a link shown between the switcher's two entries, such as
  what is waiting to go live, or nothing.
- **`attention`** (story 830) answers a short message and a link, or nothing: that something
  about this site needs seeing to, such as storage nearly full or a payment that failed. It
  shows as a badge straight after this site's name, on either side, and opens the link; the
  name still opens this site. A screen reader hears the site's name with the message, and
  is told as it appears, changes or goes. It is cleaned as `between` is, and cut at 60
  characters; one whose link is refused shows nothing. One badge at most: the first answer.
  An extension built with an earlier toolkit has no `attention`, and carries on as before.
- **Its own screen says when that changed** (story 859), so the badge goes without a reload:
  raise `crombolo:live-site-changed` on `window` once your server would answer differently. It
  has no detail. All three are asked again, once however often it is raised, and at most every
  2 seconds; a hidden tab waits until it shows. An earlier back office takes no notice of it.

  ```ts
  import { LIVE_SITE_CHANGED } from '@crombolo/crombolo/workspace'

  window.dispatchEvent(new Event(LIVE_SITE_CHANGED))
  ```
- **Each is given** `bundle`, `caller`, `principal` and `signal`, as a screen is, and has 2
  seconds: one that is late, throws or answers something else counts as no answer, and the
  signal is aborted. Answers are cleaned as a screen's are: text only, and a link kept only
  to `http`, `https`, a path on this site or `section/…`.
- **The first to answer is shown,** in install order; the site's own code may answer too,
  as `backoffice.liveSite` in its config, and is asked first.
- **When they are asked** (story 829): as a back office loads, and again as its tab shows,
  as anyone puts a page live or takes one down (publishing of every kind, unpublishing, a
  workspace going to Main, by hand or at its time), as the Inbox changes (sending something for
  approval among them), as its person moves to another section, and every five minutes while
  the tab shows; never while it is hidden, and at most once in 30 seconds for each
  open back office. A live-side section opening and Try again ask them too, before the live
  site is checked. What is shown changes in place. A handler that is late or throws counts
  as no answer, as at load; a read this site does not answer leaves what is shown.

**The site's own handlers vouch for the person to the host** (story 554). Those in the
site's `backoffice.liveSite` are given `principal` and `signal`, and `hostToken()`: a promise
of the host token the back office would issue that person's browser (docs/bundles.md, "Tools
a host provides"), so what they say can come from the host as the person, with no credential
of the site's own:

```ts
export default defineConfig({
  host: { origin: 'https://tools.example.com', signingKey, keyId: 'installation-7' },
  backoffice: {
    liveSite: {
      between: async ({ hostToken, signal }) => {
        const token = await hostToken()
        if (!token) return undefined
        const response = await fetch('https://tools.example.com/api/waiting', {
          headers: { authorization: `Bearer ${token}` },
          signal,
        })
        const { count } = await response.json()
        return { label: `${count} waiting`, href: 'section/changes' }
      },
    },
  },
})
```

- **It resolves `undefined`,** never throwing, without `host`, for CI or an API client, and
  past the person's ten a minute: a handler answers without it.
- **One token serves a while:** the last one issued to the handlers for a person, held in
  memory on each server, is answered again until a minute before it expires, while their
  groups and sections are unchanged; only a new one counts against their rate.
- **An extension's handlers have no `hostToken()`:** they may be someone else's code, and run
  in its own process. An extension calls the host from the browser with the back office's
  token, as above.

## The person's workspace

Story 553. Back-office code that runs in the browser, a site's own screens and entry points
(docs/rendering.md, "Staff screens") or a section registered in code, reads which workspace
the person works in, puts them in another, and hears each switch, through
`@crombolo/crombolo/workspace`. A described screen has no code in the browser: its server half
is told the workspace on each call (`Crombolo-Workspace`, above).

```ts
import { chooseWorkspace, currentWorkspace, WORKSPACE_CHOSEN } from '@crombolo/crombolo/workspace'

currentWorkspace() // { key, name }, { key: 'main', name: 'Main' }, or undefined on the live side
await chooseWorkspace(task.workspaceKey) // resolves { key, name } once switched
window.addEventListener(WORKSPACE_CHOSEN, (event) => mark(event.detail.key))
```

- **`currentWorkspace()`** answers as the switch shows it: the workspace chosen in the tab,
  Main, or with none chosen where the site requires a workspace, the person's own. On the
  live side (story 545), which is in no workspace, it answers nothing.
- **`chooseWorkspace(key)`** does what choosing in the switch does, `'main'` for Main. It
  resolves with `{ key, name }` once switched, and rejects with an `Error` in the switch's
  words: "No open workspace has that key.", "You may look at it, not work in it.", "Stayed on
  the page with unsaved changes.", "The live side has no workspaces." or "Workspaces are off
  here."
- **`crombolo:workspace-chosen`** (`WORKSPACE_CHOSEN`) fires on `window` with `{ key, name }`
  each time the tab's workspace changes, by the switch, the Workspaces page or
  `chooseWorkspace`; not when the person stays, nor for the workspace they are in already.
- **Switching is in place:** no reload. The open section is opened again at the same address,
  its tree and editor read again in the new workspace. A section that follows the workspace
  itself says so with `meta.cromboloFollowsWorkspace: true` on its manifest, or
  `followsWorkspace: true` on a section in the site's config: it is left open, keeping its
  own state, and follows the event.
- **A contract kept between releases.** The module is bundled into the site's code, a copy, so
  it works through what the tab keeps and two events, never the back office's own state. The
  tab keeps the choice in `sessionStorage`: `crombolo.workspace`, JSON `{ key, name }`, with
  `{ "key": "main", "name": "Main" }` for Main where one is required and nothing for none
  chosen; and where one is required, the person's own as `crombolo.workspace.own`, the same
  shape. `chooseWorkspace` dispatches `crombolo:choose-workspace` on `window`, cancelable, with
  `{ key, resolve, reject }`; the back office cancels it to take it on. Uncancelled, nothing
  took it, and it rejects as "Workspaces are off here."

An extension cannot ask a question at a workspace's publish (story 786). `mergeChoices`, which did, is
ignored and named in the start-up log, `crombolo status` and `crombolo upgrade check`: remove it.

## Watching one

Story 327. Everything an extension does through the CMS is recorded, attributed to
it and to the person it acted for, and Installed opens it under "See what it did":
its counts by kind over the window at the top, then each row newest first,
filterable by kind and by person, with an export as CSV.

- **What a row is:** a write, a request out, rows written to its own tables, a
  refused call, a route or workflow it ran, and a screen opened or pressed. Reads of one kind for one person fold into one row a minute, "read
  pages, 50 times".
- **What a row holds:** the kind, the area (the capability, the API's area, the
  host, the table, the route or the screen), the verb, a key from the path when it
  names one, a count, the outcome and the time taken. Never a statement, a request
  body or a value.
- **Where it is recorded:** where each call is already named, not on the channel:
  the capability gate (`gated`), the `api` capability, the `fetch` wrapper, the
  query handler in `ExtensionProcess`, and `isolatedBundle`'s calls.
  `extension-activity.ts` batches the rows a second apart, so a crash loses at most
  a second; the audit log still has every write the API made.
- **How long:** `CROMBOLO_EXTENSION_ACTIVITY_DAYS`, 14 by default, `0` to keep none,
  pruned hourly, and at most 100,000 rows an extension, oldest first.
- **The routes:** `GET <back office>/crombolo/api/extensions/installed/<id>/activity`
  with `before`, `limit`, `kind`, `person` (a key, an e-mail, a login, or `itself`),
  `since` and `until`; `…/activity/summary`; `…/activity.csv`. `answerActivity` in
  `extension-activity.ts` answers them, and the remote protocol's
  `extension-activity` routes too.
- **From the command line** (story 362): `crombolo extension activity <extension>`,
  the extension by its id or package name, a removed one by its id. It prints the
  counts line, then a line per row worded as the screen words it, newest first.
  - `--kind changes|reads|requests|data|calls|screens|refused`, `--user <who>` (an
    e-mail, a login, a key, or `itself`), `--since` and `--until`;
  - `--limit` (50) and `--before`, with "More: --before N" in text and `next` in
    `-o json`'s `{ summary, items, next }`;
  - `--csv` writes the screen's file to stdout, or to `--file <path>`.
  - It needs the Settings section, as the screen does. On this site it reads the
    database, so while the site runs the last second may not be there yet; with
    `--profile` it reads a hosted site through `extension-activity`.

## Its own files

Story 435. `context.bundle.files`, with `files` among its capabilities and no permission,
keeps what an extension saves in its data folder, `.crombolo/extensions/<id>/data`, where
only the host writes:

```ts
await bundle.files.write('cache/feed.json', JSON.stringify(feed))
const saved = await bundle.files.read('cache/feed.json') // Uint8Array, or undefined
await bundle.files.list() // ['cache/feed.json']
await bundle.files.remove('cache/feed.json')
```

A name is letters, digits, dots, hyphens and slashes, inside its folder; a file is at most
10 MB, and all of them 200 MB. Its process cannot read the folder itself, so nothing it
saved is ever loaded as code.

## Its own tables

`context.bundle.database` is a Kysely in the extension, whose driver sends each
query's operation tree to the CMS. The CMS compiles it with the extension's own
handle, on the connection that reaches only its tables (Part 4 of
[`bundles.md`](bundles.md)), and runs it only if it is one statement that
reads or writes rows (`extension-sql.ts`). That refuses `ATTACH`, `PRAGMA`,
`RESET ROLE`, `SET ROLE`, `set_config`, `COPY` and a second statement. The
extension never holds a connection or a credential. Transactions are held open
in the CMS between `begin` and `commit`, for as long as the extension takes: what
it waits for inside one, such as another service, its own tables wait for too. On
Postgres one that runs no statement for 60 seconds is ended, and what it wrote is
undone. Ask another service before `begin`. Nothing of the site waits for it, as
these tables have a connection of their own.

On Postgres the connection is the CMS's, confined with `SET LOCAL ROLE` to the
extension's role, which owns its schema and nothing else. The statement check
is what stops the extension's SQL undoing the role.

An extension with tables asks for `data.tables` (story 321), and one asking for
it must have them, so a host can tell from `crombolo.permissions`, before it
installs the extension, that it needs a role and schema of its own.

## When it fails

| It | Then |
|---|---|
| throws | that call fails: a route answers 500, a screen shows the problem |
| exits or crashes | every call in flight fails, and the next call starts it again, after a back-off that doubles from a second to a minute |
| hangs | its call fails after 30 seconds (`extensions.<id>.timeoutMs`), one of a form's field after 5; a process that then does not answer a ping in 2 seconds is stopped, failing every other call in flight, and started again |
| has its settings changed | a new process takes its place on every node; the old one finishes what it is answering, for up to 30 seconds (`timeoutMs`), then stops, failing what is left (story 825) |
| is idle | stopped after 5 minutes without a call, unless it answers routes; the next call starts it |

The site keeps serving throughout.

## Writing one

An extension imports `@crombolo/extension` (a dev dependency for its types;
the CMS supplies its own copy when it builds it). The API is
`@crombolo/crombolo/bundle`'s, which still works: `route`, `defineBundleTables`,
`hasSection`, `hasCultureAccess`, the `Result` helpers, and the types. It runs on
Deno, so it uses web APIs, `node:` built-ins Deno supports, and the host's
capabilities; not Bun's.

**On a developer's machine**, an entry can widen what its process may read and
reach while it is being worked on. The CMS refuses this when `NODE_ENV` is
`production`:

```ts
extensions: {
  crm: {
    grant: ['content.read'],
    dev: { allowRead: ['/Users/me/crm/fixtures'], allowNet: ['http://localhost:4000'] },
  },
},
```

## Deno

- **Where it comes from:** `deno` is a dependency of `@crombolo/server`, pinned,
  with a binary per platform, so `bun install` brings it. The CMS finds the
  platform's binary itself, so its install script is not needed (Bun blocks it).
  `CROMBOLO_DENO` names another binary.
- **Platforms:** macOS, Windows, and glibc Linux. Deno publishes no musl build,
  so a container is `oven/bun:1-slim`, not Alpine; on Alpine the CMS says so
  rather than starting extensions.
- **It is a security dependency:** its permission checks are the boundary, so its
  version is kept current.

## Footprint

Measured on macOS, arm64, Deno 2.9.6, with Simple Redirects (2026-11-09):

| | |
|---|---|
| Starting an extension (spawn, load, describe) | about 30 ms; 190 ms the first time, with its build |
| Its memory | about 27 MB resident |
| The Deno binary | 78 MB on disk |

## Tests

- `tests/extension-fields-host.test.ts`: an extension's field held to its limits, one test for each way it
  can go wrong; `tests/extension-fields.test.ts` and `tests/extension-functions.test.ts`: both end to end, with the
  extension of `tests/support/forms-extension.ts` (story 750).
- `tests/extension-isolation.test.ts`: one test per threat the process answers
  (T1, T2, T7, T11, T14), and an extension that cannot run apart being left off,
  headless work and public routes with no root among them (story 459).
- `tests/extension-shape.test.ts`: the root's declaration, and `extension check`
  refusing headless work, content events, routes or pages with no root, and a route
  outside it; `tests/extension-workspace.test.ts`: writes in the person's workspace,
  and public routes on a workspace's address; `tests/extension-web-node.test.ts`: an
  extension on a `web` node; `tests/extension-root.test.ts`: the root page, what it
  ships, and removing it.
- `tests/extension-discovery.test.ts`, `tests/simple-redirects.test.ts` and
  `tests/entra-bundle.test.ts` run their extensions in Deno.
- CI runs these on Windows as well as Linux (`extensions` in
  `.github/workflows/ci.yml`), and on macOS in `.github/workflows/macos.yml`, which no
  release waits for.
