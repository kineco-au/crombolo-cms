# Schema as code

Content types, data types, languages and the other *structural* definitions of a
site live in plain-text files in the site's repository, not in the database. The
database's schema tables become a cache of those files, synchronised at boot.

This is the largest deliberate departure from Umbraco, where these definitions
exist only in the database — which is why Umbraco sites cannot diff their schema
in git, why environments drift, and why an ecosystem (uSync, Deploy) exists to
paper over it.

## The rule: files change with a deploy, data changes with editing

Three placements, decided by one question — what changes it?

- **Files** (`schema/`, `components/`, `crombolo.config.ts`): changes with a deploy.
- **Database**: changes with editing, or is per-person, per-page or per-environment.
- **Derived**: rebuildable from one of the above; authoritative nowhere.

The full inventory of Umbraco's metadata, with where Umbraco keeps each today
and where it sits here:

### Content structure

| Metadata | Umbraco today | Here | Notes |
| --- | --- | --- | --- |
| Content types, incl. element types | DB: `cmsContentType`, `cmsPropertyType`, `cmsPropertyTypeGroup`, compositions, allowed children, allowed templates | **Files** `components/content-types/` | first, in story `011`; beside their templates since story 500 |
| Media types | DB, same tables | **Files** `components/media-types/` | with Media; code since story 527 |
| Member types | DB, same tables plus `cmsMemberType` per-property flags | **Files** `schema/member-types/` | the site's settings, opened from Members, never in a workspace (story 540) |
| Data types | DB: `umbracoDataType` — editor, UI alias, storage type, config | **Files** `components/data-types/`; the core set is built in | story `011`; code since story 527 |
| Version cleanup policy | DB: `umbracoContentVersionCleanupPolicy` per type | **Files**, as `cleanup.*` on the type | |
| Templates | Both: `cmsTemplate` row and `~/Views/{alias}.cshtml`; the file wins | **Files** `components/content-types/**/<alias>.tsx`, beside the type; the row is derived | done |
| Partial views, scripts, stylesheets, static files | Files under `~/Views` and `wwwroot` | Files | the backoffice editors write them |
| Document blueprints | DB: content nodes of the blueprint object type | DB | they carry content values and are created from pages |
| Form definitions | DB only, irreversibly since v9 | **Files** `components/forms/` | the largest divergence from Umbraco Forms; entries stay in the database ([`forms.md`](forms.md)) |

### Localisation

| Metadata | Umbraco today | Here | Notes |
| --- | --- | --- | --- |
| Languages | DB: `umbracoLanguage` | **Files** `schema/languages.ts` | story `011` |
| Dictionary | DB: `cmsDictionary`, `cmsLanguageText` | DB | translators work in production, where files are read-only; `crombolo dictionary export/import` seeds environments — built, `content-transfer.md` |
| Domains and hostnames | DB: `umbracoDomain`, per node | DB | environment-specific — dev and prod differ — so not part of the deploy unit |
| Backoffice UI strings | Files: the client\'s `assets/lang/*.js`; sites add theirs in an npm extension | Files | client-side only |

### Security and identity

| Metadata | Umbraco today | Here | Notes |
| --- | --- | --- | --- |
| User groups: name, sections, permission verbs, languages | DB: `umbracoUserGroup` and four join tables | **Files** `schema/user-groups/*.ts` (story `228`), or DB for a group made in Users | the file owns these; see [User groups](#user-groups) |
| Start nodes and per-page permissions per group | DB: `umbracoUserGroup` columns, `umbracoUserGroup2GranularPermission` | DB, set in Users on each environment | they name content, which differs between environments (story `162`) |
| Start nodes per user | DB: `umbracoUserStartNode` | DB | per-person |
| Users, sessions, tokens, 2FA secrets | DB | DB | data, not metadata |
| External login provider configuration | Files and code: `appsettings.json`, `AddBackOfficeExternalLogins()` | **Files** `crombolo.config.ts` | |
| External login links | DB: `umbracoExternalLogin` | DB | per-person |
| API keys, Delivery API access | Files: `appsettings.json` | Files `crombolo.config.ts` | |
| Member groups | DB: nodes of the member-group object type | DB, set by `crombolo members groups` on each environment | roles, referenced by public-access rules |
| Public access rules | DB: `umbracoAccess`, `umbracoAccessRule`, per node | DB | a per-page editorial decision |

### Relations, integration, operations

| Metadata | Umbraco today | Here | Notes |
| --- | --- | --- | --- |
| Relation types | DB: `umbracoRelationType` | Code: Umbraco's nine, read-only | user-defined types are not supported; adding them is a separate decision (story `046`) |
| Relations | DB: `umbracoRelation` | Derived, not stored | from current values and the recycle bin's original parents (`data-model.md`) |
| Tags, redirect URLs | DB | DB | generated from content |
| Webhooks | DB: `umbracoWebhook` plus events, headers, content-type keys | DB: each environment's own (story 708) | an `env:` header is kept as the reference; a typed-in one is sealed with `CROMBOLO_SECRET_KEY` (`webhooks.md`) |
| Package manifests and extensions | Files: a `crombolo` field in each dependency's `package.json` | Files | already how they are discovered |
| Created packages | Both: `umbracoCreatedPackageSchema` and an exported zip | DB, exporting to a file | out of scope |
| Log viewer saved searches | DB: `umbracoLogViewerQuery` | DB | user-created |
| Health check, imaging, request-handler and content settings | Files: `appsettings.json` | Files `crombolo.config.ts` | |
| Notification subscriptions | DB: `umbracoUser2NodeNotify` | DB | per-person, per-page |
| Content schedules | DB: `umbracoContentSchedule` | DB | editorial |
| Migration state | DB: `umbracoKeyValue` | DB, plus the ledger | |

### Derived — rebuildable, authoritative nowhere

| Artifact | Umbraco today | Here |
| --- | --- | --- |
| ModelsBuilder output | Files: generated `.cs` from DB types | none: a template imports its type's own file (`PageProps<typeof homePage>`, story 499) |
| Published cache | Both: `cmsContentNu` and NuCache files | memory |
| Search index | Files: Examine on disk | FTS5 / `tsvector`, rebuildable |
| Media files | Files `wwwroot/media/` plus `umbracoMediaVersion.path` | files plus the DB path, as Umbraco |
| The built backoffice | a NuGet static-assets package | `@crombolo/backoffice-dist` |

Three placements differ from Umbraco\'s and deserve a word. **Member groups**
move to files because they are structure, and are exactly what drifts between
environments today; they stay editable in the backoffice through write-back.
**Webhooks** were files too until story 708: a webhook points at one environment's
receivers, so each environment now keeps its own in its database. **Dictionary stays in the database** even
though it looks like structure, because translators work in production, where
schema files are read-only. **Domains** are the one thing that is deploy-bound
but *not* part of the deploy unit, because they differ per environment.

Data types matter here because a property names its data type by alias, so the
alias must exist. The core set ships built in and needs no file; a site adds its
own in the same format.


### User groups

A group the site's code relies on, such as the approvers an approval workflow
names, is declared beside it (story `228`). A workflow names its approvers by alias,
`approvers: ['subEditors']`, never by importing the group's file (story `552`): so a
site whose groups are defined outside it (`groups.managedBy`), which keeps no group
files, names them the same way.

```ts
// schema/user-groups/subEditors.ts
import { editor, userGroup } from '@crombolo/crombolo/schema'
import { enGB } from '../languages.ts'

export const subEditors = userGroup({
  name: 'Sub-editors',
  icon: 'icon-edit',
  sections: ['content', 'pages', 'media'],
  permissions: ['Umb.Document.Read', 'Umb.Document.Update', 'Umb.Document.Create'],
  languages: [enGB], // or 'all'
  // optional: whether it changes the fields every language shares, and its blueprint folder
  sharedFields: false,
  blueprints: 'Marketing/Campaigns', // or 'all', or 'none'
  // optional: groups whose members choose who is in it
  get owners() {
    return [subEditors, editor]
  },
})
```

- **Synced as types are,** at every boot, by alias: created when missing, its
  name, description, icon, sections, verbs and languages set from the file.
  The schema hash covers the files, so production's version-bump rule applies.
- **Where it starts and who is in it are the environment's.** Start nodes,
  per-page permissions and members are set in Users and never written to the
  file, in development or production.
- **Shared fields and blueprints are the file's only when it names them** (story `277`). `blueprints`
  names a folder by its path, made when missing. A file without them leaves them to Users.
- **Owners are the file's only when it names them** (story `302`). A file with
  `owners` sets them at every sync, by alias, once every group exists; a file
  without it leaves them to Users. An owner the site does not have stops the
  sync, naming it.
- **Edited as types are.** In development the Users section writes a change to
  the file's fields back to the file; elsewhere they are read-only there, and a
  save that changes one is refused, naming the file. A declared group cannot be
  renamed or deleted in Users: change or remove its file.
- **The places under Content are sections of their own** (story `385`): `pages`,
  `media`, `workflow` (Inbox), `structure`, `components` (Code) and `forms`,
  each needing `content` too. `settings` opens none of them. A file written
  before 385 has only what it names, so a group that relied on Content for its
  pages, or on Settings for types and templates, names `pages`, or `structure`
  and `components`, to keep them.
- **Refused:** an unknown section (an application alias such as `content`, or an
  extension section's dotted alias), a place under Content without `content`,
  an unknown verb, `admin`, which is
  built in, and `owners` on a group holding a remote permission, which only an
  administrator fills. A language the site does not have stops the sync, naming the group.
- **Removing a file leaves the group,** as one made in Users, so taking a file
  away never takes its members' access away unannounced.
- **`crombolo users groups` changes the file and the database together** (stories 251 and
  1255): `new`, `update`, `export` and `remove` in the site's folder, or with `--profile` on a
  hosted site, at once, for an administrator signed in as themselves. `remove` takes the group
  away too, moving its people with `--move-users-to`. A hosted site's change is in its own files
  only: bring it into the site's code, or the next deploy of older files puts the group back.
- Bundles and site files carry `schema/user-groups/` with the rest of `schema/`.
- **Over the remote, a group's file is an administrator's to bring** (story 482). A
  change, a schema edit or a bundle carrying one that is new, or differs from the site's,
  is taken only from an administrator signed in as themselves, never from CI or an API
  client: the file sets what the group's members may do. A whole-site push to a site in use
  leaves its groups as they are (story 1222).

## Definitions in TypeScript

Every definition is a TypeScript file in a restricted form: imports and one exported call,
read by the CMS and never run (Epic T, stories 496–509). The editor checks it as it is
written, and a reference to another definition is an import, so a wrong one is an error
before the site starts. Why is in
[`proposals/types-and-templates.md`](proposals/types-and-templates.md).

Two text fields sit beside comments: `description`, which the back office shows to
editors, and `notes`, for the people maintaining the file, shown in the type editor.

### Where a definition lives

```
components/content-types/blog/blogPost.type.ts   a page type, in the folder "blog"
components/content-types/blog/blogPost.tsx       its template
components/content-types/heroBlock.type.ts       a block type (an element type)
components/content-types/pageMeta.type.ts        a composition
components/content-types/tableBooking.type.ts    a form's type, what a visitor is asked
components/data-types/pageBlocks.type.ts       a data type
components/media-types/diagram.type.ts         a media type
schema/member-types/subscriber.type.ts         a member type, the site's setting
components/forms/contact/enquiries.tsx          a form over a type, in the folder "contact"
components/workflows/signOff.ts                a workflow
schema/user-groups/editors.ts                  a user group
```

- **`components/` holds every definition that is code** (story 527): types, forms and
  workflows. `schema/` keeps the site's own settings: `schema.ts`, `languages.ts` and
  `user-groups/`. A webhook is the environment's own, in its database (story 708).

- **The call says the kind** (stories 520, 740): `pageType`, `blockType`, `composition` or
  `formType`. The four share `components/content-types/`, and a folder there
  may hold any of them. A file whose call makes none of them is refused, naming the file.
- **The file is named for its alias,** and the exported name is the alias. There is no
  `alias` line.
- **A definition's folder is the sub-folder its file sits in,** in every folder of
  `components/`. There is no `folder` line; one is refused.
- **In `components/content-types/` a `.type.ts` file is a definition** and a `.tsx` file a
  template: `blogPost.type.ts` beside `blogPost.tsx`. The file is named for its alias,
  with `.type` so that TypeScript keeps both in the site's project (story 499). A
  `.type.ts` there that is not a definition is refused.
- **An alias is one type's,** across the folders of `components/`.
- **No type is called `page`, `element`, `media`, `folder`, `dictionary` or `html`,**
  the names of a content file's helpers, which a content file importing the type would
  clash with.
- **An alias is a name TypeScript can export** (story 1005): letters, digits, `_` and `$`,
  not starting with a digit. It isn't a word the language keeps, such as `class` or
  `package`, nor the call that makes a definition of its kind, such as `pageType`.
- **The components folder** is `components` beside `schema/`, or `CROMBOLO_COMPONENTS_DIR`.

### What a folder may be called (story 1004)

A folder of types, forms or workflows may have any name a folder can have: spaces, accents, other scripts, dots inside it
and most marks. One rule says what it can't (`folderNameProblem`, `packages/core/src/folder-names.ts`), asked where a folder is
named, in the tree, by the Management API or by `crombolo forms new --folder`, and answered with why:

- **`/ \ < > : " | ? *` and hidden characters,** which end a path, or which Windows doesn't take.
- **A dot first or last,** a name Windows keeps for itself, such as *con*, and *node_modules*.
- **Longer than 255 bytes.**
- **The name of the folder beside it but for case, or for how an accent is written.** On macOS and Windows the two are one folder. A name
  is kept with its accents written one way, spaces around it taken off. A folder can be renamed by its case alone, in the tree or by the
  Management API, and has the new name on disk there too (story 1007).

**What is there already is read whatever it is called,** but for a hidden folder and
`node_modules`. Two marks still can't work. A `\` can't be written in a path, so nothing in
such a folder is read when a workspace is published, and a `?` keeps a template from being loaded. `crombolo types check` names each file passed over so, and the log does
at each sync. While a definition is under a `\`, a publish that changes types is refused, naming the file, rather than take its type for deleted. Renaming the
folder puts it right. The check also names two folders that are one on some computers.

Folders of actions, routes and middleware are part of an address or a name in code, and take letters, digits, `-` and `_` alone.

### One tree, in the folders on disk (stories 500, 522)

Components (the tab once called Structure) lists page types, block types,
compositions and forms' types as one row, Content types, in a tree of the plugin's own (`type-tree.js`,
fed by `<backoffice>/crombolo/api/types`, `packages/server/src/type-tree.ts`). Umbraco's
tree of document types is taken out. The row is closed until opened, or until the
address names something in it, and says how many types it holds. The kinds are listed
together by name, folders last, each with its kind's icon (`TYPE_KINDS` in
`type-tree-model.js`: a page, a box, the publish icon, a notepad); a type's own icon is left to the
content tree and its header, where the kind is written beside its name
(`type-kind.js`, which the back office's type header places).

- **Content types or a folder chosen lists what it holds** in the main area
  (`type-list.js`, at `section/content/structure/content-types/<folder>`): every type in
  it and its folders, in the tree's order, with name, kind and folder; a row opens its
  type. With nothing chosen the main area is empty.
- **A folder in the tree is one folder on disk,** of `components/content-types/`, named
  as it was typed ([What a folder may be called](#what-a-folder-may-be-called-story-1004)), and holds any kind. Making, renaming and deleting it does that to the
  folder; one with anything in it is not deleted.
- **"New content type" asks for the kind first** (story 523), on Content types and on
  each folder: the back office's create dialog, with Page type, Block type and
  Composition (`type-create.js`, options for `crombolo-new-content-type`). Each opens a
  new, unsaved editor at `…/document-type/create/parent/document-type-root/null/<preset>`,
  the preset `page`, `element` or `composition`, with `?folder=<path>` when it was made
  from a folder; closing the dialog makes nothing. The fork's create sends
  `crombolo: { kind, folder }` from that address beside Umbraco's body, and the server
  writes the file with that kind's call in that folder, making the database folder
  where the folder is only on disk (`newTypePlace`, `ports-content.ts`). A create without
  it is written as before, its kind from `isElement`.
- **A type moved is the same type to every open workspace** (story 996,
  [workspaces](workspaces.md#a-type-is-known-by-its-key-story-996)).
- **A type moved takes its definition and its template,** and every relative import
  that named either, or that either wrote, is written for where things now are
  (`file-moves.ts`). Only the text inside an import's quotes changes. The database's
  folder follows the file, so a later save writes the type where it is. A folder renamed or
  moved leaves nothing at its old place, in the database or on disk (story 1026).
- **A move is in the change of whoever made it,** from Settings or through the Management
  API, for a type, a data type or a folder of them, and can be reverted (story 1026).
- **Nothing is offered where nothing can change:** types kept with the site's files,
  code locked, or someone without Code (a move writes a template). In a named
  workspace a move is the workspace's, until its publish (story 505), and a folder is
  made there by moving a type into it; in a person's own a folder or a move is made
  in Main.
- **Media types and Data types are rows of Components** (story 525), and Member types
  a row of Members (story 633; with a live site named, when Members is that site's, a card under
  Access in Settings), each closed until opened, with a count
  (`definition-type-tree.js`, one element registered for each, its manifest's `of` saying
  which, and `open` for the Settings page, which starts open). Each lists the site's own by
  name, the folders of its own directory after them (`components/media-types/`,
  `components/data-types/`, `schema/member-types/`), then a last
  folder, Built in: what ships and has no file on the site (the built-in data types, and
  Folder, Image and File). The types list answers them as `rows` (`definitionRows` in
  `type-tree.ts`): a type is the site's when its file is under its kind's directory.
  Making, renaming and deleting a folder, and moving a type to one, are those of Content
  types (`tree-folders` with the row's kind, `tree-move` with `of`), the imports following
  and the database's folders after the files; nothing in Built in moves. "New media type",
  "New member type" and "New data type" open Umbraco's editor with `?folder=`, which the
  fork's create sends as `crombolo: { folder }`, and the file is written there. Umbraco's
  own three trees are unregistered (`content-type-labels.js`). In a workspace, its own
  new and changed types are marked in every row, Content types included
  (`crombolo-item-marks`, by key).
- **Shared code lists "Shared components"** (a row of Components since story 524): `components/` without `content-types/`, whose files
  are listed with their types.
- **A type's kind is changed from its menu** (story 510): "Make a page type", "Make a
  block type" or "Make a composition", offered where a type may be moved, in a
  workspace too (story 906; `kindChangeable`). `<backoffice>/crombolo/api/types/<key>/kind` answers
  what each kind would take (`type-kind-change.ts`), and the tree says it before
  anything changes:
  - **Refused while the type is used as what it is,** each use named: pages or Library
    items made of it, a type allowing it as a child, a data type's blocks, a type composed
    of it. Nothing else is changed with it, as Umbraco's own element switch refuses.
  - **The settings the new kind cannot hold are listed, then dropped** (`settingsLost`,
    `kind-change.ts` in `@crombolo/schema`): a page type's root, children, list, cleanup,
    site search, site settings and search and sharing; a block type's Library.
  - **The file is rewritten in place:** the call (`pageType`, `blockType`,
    `composition`) and its import, the dropped keys taken out, comments kept
    (`changeKindText`, through `patchDefinition`). It is applied as a Source save is,
    so the database's element flag follows, and nothing is changed if the site refuses it.
  - **A template becoming a composition's** is kept as shared code, moved to
    `components/shared/<alias>.tsx` with its imports following, or deleted, as chosen. A
    page or block type keeps its template; a composition becoming either gets none.
  - **A form's type stays one** (story 740), and nothing becomes one: its fields say what no
    other property does.

### The form

```ts
// components/content-types/contentPage.type.ts
import { pageType, seoFields, textstring } from '@crombolo/crombolo/schema'
import { pageBlocks } from '../data-types/pageBlocks.type.ts'
import { blogPost } from './blog/blogPost.type.ts'

export const contentPage = pageType({
  name: 'Content Page',
  allowAtRoot: true,
  compositions: [seoFields],
  get allowChildren() {
    return [contentPage, blogPost]
  },
  tabs: [
    {
      name: 'Content',
      properties: {
        // Shown as the page heading
        title: { type: textstring, name: 'Title', mandatory: true },
        blocks: { type: pageBlocks, name: 'Blocks' },
      },
    },
  ],
})
```

- **Imports, and one exported call.** The call is to `pageType`, `blockType`,
  `composition`, `formType`, `dataType`, `mediaType` or `memberType`, and must agree with
  the folder.
- **Its argument is values written out:** strings, numbers, `true`, `false`, `null`,
  lists, objects and imported names, and, as the `type` of a form's field, `extensionField('acme-forms/postcode',
  { … })` (story 750). No functions, other calls, operators, spreads, computed
  keys or `${}`.
- **Properties are an object keyed by alias,** in the order written.
- **A reference is an import:** a property's `type`, `compositions`, `collection`, a
  block's `element` and `settings`, an area's `allow`. It is followed to its file and
  held to the kind the place takes. What ships (the built-in data types, `seoFields`,
  `cacheFields`, the menu and file types, `Image`, `File`, `Folder`) is imported from
  `@crombolo/crombolo/schema`.
- **`allowChildren` is a getter, always.** A type that allows itself, or two that allow
  each other, cannot be written as a plain list: TypeScript refuses a definition that
  names itself. The getter may only return a list. The compiler checks that each name
  exists; that each is a page type is checked by `types check` and at boot.
- **Each kind takes only its own keys.** `allowAtRoot` on a block type does not compile
  and is refused by the check. A form's type's properties take settings of their own
  ([`forms.md`](forms.md), "A form's type"), which no other kind's do; `sensitive` is a
  form's type's and a member type's.
- **A data type may say what it holds:** `dataType<Stars>({ … })`, for the compiler
  alone, where its editor is one the CMS cannot work the value out from (story 499,
  [`rendering.md`](rendering.md), "Typed pages"). No other call takes a type.
- **Comments and layout are free.** They change neither the model nor the hash.

### Read, never run

The CMS reads a definition's text with a parser of its own
(`packages/schema/src/definition-parse.ts`) that knows this form and nothing else. It
never imports the file, so a type that arrives from elsewhere cannot run code by being
read, and every type that loads can be shown and edited as a list. The functions in
`@crombolo/crombolo/schema` exist for the compiler and the editor: they hand back what
they are given.

A file outside the form is refused by `crombolo types check --static` and at boot, with
its file, its line and what may stand there:

```
components/content-types/home.type.ts, line 5: not a definition: a call is not allowed: a value is a
string, a number, true, false, null, a list, an object or an imported name
```

### What a save keeps (story 497)

The back office, `crombolo types` and the sync's keys all write a TypeScript definition
through one writer. It compares the file as written with the type as saved and changes
only where they differ:

- **A changed value changes its own line.** Comments, blank lines and the order of
  everything else stay as they were written.
- **A property added** lands in its tab, after the one it follows. **A property removed**
  takes its own comments with it.
- **Properties put in another order, or moved to another tab,** are moved as written,
  comments included.
- **A renamed property** keeps its place and comments, and gains a `key` line so its
  stored values follow. A property under a new name with another key is one removed and
  one added.
- **A list or object written on one line** is written again when what it holds changes
  shape, on one line where it fits.
- **Imports follow.** What the type no longer names is no longer imported; what it now
  names is.
- **A renamed type** takes its file, its export and every import of it, and keeps its key.
  **A type moved to another folder** takes its file, and the paths in its imports and in
  those that import it are worked out again.
- **A setting left at its default** is not added; one written by hand stays written. A
  `key` is written only when it is not the one the alias gives.
- **A new type** is a file in `components/content-types/`, or its kind's folder of
  `schema/`.

Every result is read back before anything is written. A save that would leave a file
outside the form is refused and no file changes.

A type's template is renamed with it (story 498). A workspace, a change and `--to`
another site carry definitions in TypeScript (story 505): a type kept in `components/`
is code, so `--to` leaves it to a deploy, and one in `schema/` goes.

### Set-up in TypeScript (story 502)

The rest of a site's set-up is written in the same form as its types: imports and
exported calls, read and never run.

| What | File |
|---|---|
| The schema's version, URLs, environments | `schema/schema.ts` |
| Languages | `schema/languages.ts` |
| A user group | `schema/user-groups/<alias>.ts` |
| A workflow | `components/workflows/**/<alias>.ts` (story 527) |
| Hostnames | `domains.ts` at the site's root |

```ts
// schema/schema.ts
import { siteSettings } from '@crombolo/crombolo/schema'

export const settings = siteSettings({
  version: '1.2.0',
  urls: { hideTopLevel: false },
  environments: ['staging', 'production'],
})
```

```ts
// schema/languages.ts: one export a language
import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (US)', default: true, mandatory: true })
export const enGB = language({ iso: 'en-GB', name: 'English (UK)', fallback: enUS })
```

- **A reference is an import.** A group's languages and a domain's culture are imported
  from `languages.ts`; a group's owners from their files, or `admin`, `editor`, `writer`,
  `translator` and `sensitiveData` from the package. One that is not there is an error in the editor and in `types check`.
- **`owners` is a getter, always,** as `allowChildren` is, so a group may own itself.
- **A language's export name** is any name; a new one is written from its ISO code,
  `en-GB` as `enGB`. Taking a language out leaves the imports of it, which then fail.
- **Sections, permissions and events are strings,** checked when the site starts.
- **What is read from the environment stays a string:** `${VAR}` in a domain's host.
- **A save keeps the file's comments,** from the back office and the command line, as a
  type's does.
- **A type moved or renamed** is followed into a webhook file left in `schema/webhooks/`,
  so it still type-checks until it is deleted: the file is not read (story 708).
- **A workflow's kinds are strings** (story 673): `appliesTo: { kinds: ['media',
  'settings'] }`, any of `media`, `library`, `types` and `settings`, beside its branches and
  types; another word is an error. Several workflows may name the same kind
  ([workflows](workflows.md#what-it-covers)).
- **In a workspace,** languages and forms are changed in the workspace's copy, and changes
  carry them (story 505). Workflows are set in Main only, on the Settings card, and no change
  carries one (story 674).

## Converting a site (story 507)

A site from before 0.93 kept its definitions, set-up and content in another format, which
0.93 does not read: such a site is refused when it starts, naming the files, and so is a
bundle or a change that holds them. Update the
packages to 0.93, convert with its command line, then start the site:

```bash
crombolo upgrade definitions --dry-run   # what it would do
crombolo upgrade definitions             # do it
```

It converts types, data, media and member types, the settings, languages, user groups,
webhooks, forms, workflows, domains and every content file, without starting the site. A
webhook it converts is written to `schema/webhooks/`, which the upgrade to 0.107.0 then
moves into the database (story 708). It
is the one place the old format is still read
(`packages/cli/src/support/upgrade-definitions.ts`).

What it does:

- **Each type goes beside its template**, as `siteFiles` places it (`docs/api.md`,
  "A site is written in TypeScript"), and its template is typed from it
  (`PageProps<typeof homePage>`). A template that names no props is moved and left
  untyped, and named in the report.
- **One template per type.** A type that listed several keeps its default; the others
  move, unchanged, to `components/shared/`, and the report names them with the pages
  that used them, read from the site's database opened read-only. A template two types
  drew moves to `components/shared/` and each type gets a template of its own that
  re-exports it.
- **Comments are kept** where they have a place: a file's opening comment above its
  export, and a property's above its entry. A file with a comment left out is named.
- **Content keeps its values.** A date is written as its ISO 8601 text, and a key a
  media file held at its top level, which was passed over before, becomes a value (an
  image's `altText`).
- **Nothing is written unless the result loads as the same schema.** The converted
  files are loaded in a copy first; a problem, or a hash that differs from the site's,
  refuses the whole conversion. After writing, `types check` runs over the templates,
  and the ones that fail are named for a person to fix.

A site already converted is left as it is. A type named `page`, `element`, `media`,
`folder`, `dictionary` or `html` stops the conversion: rename it first.

**Open workspaces go with it (story 529).** A workspace holds a copy of every shared
definition and template, as it opened them and as it has them. For each one open, the
command rebuilds those two sites in a folder of their own, converts each as it converts the
site, and writes the workspace's copies from the two, in the same transaction as the site's
own files. A publish afterwards compares the converted site as the workspace opened it with
the site now, and finds only the workspace's own changes, however far Main has moved on.
`--dry-run` names each workspace and how many of its own files it keeps, and opens the
database for reading only.

- **A workspace that cannot be converted stops the command** before anything is written,
  named with what stops it. Publish or discard it first, or name it with
  `--discard-workspace "<name>"` (as often as needed) to discard it in the same run.
- **A workspace left behind is converted by running the command again,** on a site
  converted by 0.94.0, or by a conversion made on a copy. Until then the server neither
  opens nor publishes it, naming the command, and the Workspaces health check lists it;
  discarding it is still allowed.

**Converting a copy (story 530).** The command names the database it found before it
writes, and under `--dry-run`: the SQLite file, or the Postgres host and database, never
a password, with how many workspaces are open in it; after writing, how many workspaces
and files it rewrote. Nothing tells a copy of a site's files from the site, so converting
a copy to check or stage it is said, not guessed: pass `--no-workspaces` there. The files
are converted and the database is never opened for writing, and the output says the
workspaces still need converting. Once the converted files are back on the site, run the
command on the site itself: it finds them left behind and converts them.

```bash
crombolo upgrade definitions --no-workspaces   # on the copy
crombolo upgrade definitions                   # on the site, once the files are there
```

### Data types in Umbraco 19's format (story 630)

0.103 keeps a data type's editor and settings as Umbraco 19 has them
([`data-model.md`](data-model.md), "A data type's settings", has the table). A type file in the
format before is still read, converted as it loads, and so is one in a bundle, a change or an
extension. It syncs with nothing changed: a database at the hash of the files as they are written
is taken as holding these definitions.

The same command writes the files in the new format, in place, with their comments kept, in the
site and in its open workspaces. It is worth doing, as the old settings are no longer what any
documentation shows, but nothing waits for it.

### Into this layout (story 521)

0.94 reads every definition from `components/` (stories 520, 527). A site in TypeScript
from before it is refused when it starts, one problem for each old folder still holding a
file (`OLD_LAYOUT_FOLDERS`, `@crombolo/core`), naming the command. The same command moves
it (`packages/cli/src/support/upgrade-layout.ts`):

- **Each file moves** from `components/pages/`, `blocks/` and `compositions/` to
  `components/content-types/`, and from `schema/data-types/`, `media-types/`,
  `member-types/`, `forms/` and `workflows/` to the same folders under `components/`,
  sub-folders kept: two of one name become one. A form becomes `<alias>.form.ts`, which
  `crombolo upgrade check --fix` then converts ([packaging and upgrades](packaging-and-upgrades.md#forms-as-they-were-before)); a data,
  media or member type's `folder:` line becomes the folder its file is put in.
- **Every relative import follows,** as a move in the back office does (`followMoves`,
  `file-moves.ts`): in the site's templates, shared code, definitions and content files.
- **Each workspace's copies move with the site,** their paths and the imports in both
  the text they had at open and have now, so a publish afterwards finds only the
  workspace's own changes. The files move inside that transaction: a database that is
  there and cannot be opened moves nothing.
- **Two files that would land on one path,** or on a file already there, stop it, naming
  both, before anything moves. Run again, it finds nothing to move.
- **Member types go back to `schema/member-types/`** (story 540), from
  `components/member-types/` where 0.94 to 0.95.2 kept them, and one 0.93 left in
  `schema/member-types/` with a `folder:` line into that folder. A workspace's unchanged
  copies of them are dropped; one that changed a member type stops the command, named,
  until it is published or discarded with `--discard-workspace`. A site still holding
  `components/member-types/` is told to run the command when it starts.
- **A bundle, a change or an extension in the old layout is refused,** naming the paths:
  the bundle reader (`transfer/load.ts`), a change's files (`changeFileProblem`) and an
  extension's package (`extensionPackageProblems`), at `extension check` and every
  install. Nothing converts one as it arrives; it is made again with 0.94.

## Layout

```
components/
├── content-types/
│   ├── homePage.type.ts   a page type
│   ├── homePage.tsx       its template
│   ├── heroBlock.type.ts  a block type
│   ├── heroBlock.tsx
│   ├── pageMeta.type.ts   a composition
│   └── blog/              a folder of types, of any kind
└── shared/                components the templates share
schema/
├── schema.ts              the schema version the running site is at
├── languages.ts
├── data-types/
│   └── pageBlocks.type.ts
├── media-types/
├── member-types/          the site's member types, at any depth (story 540)
├── user-groups/
├── forms/
├── workflows/
└── migrations/
    └── 0007-split-summary.ts    site-authored value migrations, see packaging-and-upgrades.md
domains.ts
```

One definition per file, named for its alias.

`schema/schema.ts` is one setting that matters a great deal:

```ts
import { siteSettings } from '@crombolo/crombolo/schema'

export const settings = siteSettings({
  version: '2.0',
})
```

An optional `urls` sets how page addresses are built:
`urls: { hideTopLevel: false }` shows the top-level page in every path
([`rendering.md`](rendering.md), "URLs"). It is written only when it differs
from Umbraco's default.

An `upgradedFrom: { hash, to }` is written by `crombolo upgrade definitions` when it
converts a 0.92 site whose types had templates or whose forms had workflows (story 539).
0.92's schema hash took those in, and 0.93 dropped the one and renamed the other, so the
hash a 0.92 database holds is not the hash of the same definitions now. `hash` is the one
0.92 took, `to` the converted files'. A production sync takes a database at `hash` as
holding these definitions while the files still hash to `to`, and records `to` in its
place. The conversion of data types to Umbraco 19's format writes one too (story 630). Any other change is still refused without a new version. A save at the same
version keeps it; a new version leaves it behind, as it no longer has anything to do.
Once every copy of the site has been upgraded it can be taken out. It is not part of the
hash.

The version declares the version the running site is at, and every element's `since` is
compared against it (below). It lives here, not in `package.json`, because the
schema files are the deploy unit and not every site bumps its package version.
It changes rarely and only to express intent. Ordering between deployments
comes from a separate **revision** supplied at deploy time and never committed
— see "Versioning without friction" in `packaging-and-upgrades.md`.

## Writing one

The files are the source, so somebody has to write the first one. Commands
write each kind of file, rather than leaving a new site to copy one out of the
documentation (story 161):

```bash
crombolo types new content-type feature --element --workspace "My changes" --new
crombolo types new data-type pageBlocks --editor block-list --block feature \
  --workspace "My changes" --new
crombolo types new content-type blog --at-root --allow-child article --list-view --vary-by-culture \
  --workspace "My changes" --new
crombolo types new tableBooking --kind form --workspace "My changes" --new
crombolo types property add blog blocks --type pageBlocks --workspace "My changes" --new
crombolo languages add fr-FR --fallback en-US
crombolo forms new tableBookings --type tableBooking --workspace "My changes" --new
crombolo workspace publish "My changes" --yes
crombolo workflows new articleSignOff --content-type article --approver editor
crombolo workflows new mediaReview --kind media --approver editor
```

`types new` writes the type's file in `components/content-types/` (a media or member
type's in its folder of `schema/`) and, for a page type, the
template `<alias>.tsx` beside it, with no keys: sync derives them (see "Four rules",
below). `--element` writes a
Library element type, which has no URL and so no template. The kind may come before the alias or
as `--kind`; `form` writes a form's type asking for a name and an email address, with no template. Media and member
types are written with nothing assumed about what belongs on one. A content
type also takes `--compose <alias>…`, `--allow-child <alias>…`,
`--vary-by-culture`, `--vary-by-segment`, `--library`, and `--list-view` (the
built-in list view) or `--list-view-type <data type alias>`.

`types new data-type <alias> --editor <preset>` writes a data type for any
editor the back office offers (`packages/schema/src/presets.ts`, stories 161 and
357). Each starts from the values the back office's data type editor fills in for
a new data type of that editor, so the file opens there unchanged, and its flags
set the settings a person changes most:

| Preset | Editor / editor UI | Flags |
| --- | --- | --- |
| `textstring` | `Umbraco.TextBox` | `--max-chars` |
| `textarea` | `Umbraco.TextArea` | `--rows`, `--max-chars` |
| `rich-text` | `Umbraco.RichText` / `Tiptap` | `--block <alias>…` |
| `markdown` | `Umbraco.MarkdownEditor` | `--preview` |
| `code` | `Umbraco.Plain.String` / `CodeEditor` | `--language <name>` |
| `email` | `Umbraco.EmailAddress` | none |
| `number` | `Umbraco.Integer` | `--min`, `--max`, `--step`, whole numbers |
| `decimal` | `Umbraco.Decimal` | `--min`, `--max`, `--step` |
| `slider` | `Umbraco.Slider`; `.Range` with `--range` | `--min`, `--max`, `--step`, `--range` |
| `toggle` | `Umbraco.TrueFalse` | `--default-on`, `--label` |
| `date` | `Umbraco.DateTime` / `DatePicker` | `--with-time` |
| `date-with-zone` | `Umbraco.DateTimeWithTimeZone` | none |
| `date-only` | `Umbraco.DateOnly` / `DateOnlyPicker` | none |
| `time-only` | `Umbraco.TimeOnly` / `TimeOnlyPicker` | none |
| `date-time` | `Umbraco.DateTimeUnspecified` / `DateTimePicker` | none |
| `dropdown` | `Umbraco.DropDown.Single`; `.Flexible` with `--multiple` | `--option <value>…`, `--multiple` |
| `checkbox-list` | `Umbraco.CheckBoxList` | `--option <value>…` |
| `radio-list` | `Umbraco.RadioButtonList` | `--option <value>…` |
| `tags` | `Umbraco.Tags` | `--group <name>` |
| `multiple-text` | `Umbraco.MultipleTextstring` | `--min`, `--max` |
| `color-picker` | `Umbraco.ColorPicker` | `--color <hex>[=<label>]…` |
| `eye-dropper` | `Umbraco.ColorPicker.EyeDropper` | `--alpha`, `--palette` |
| `content-picker` | `Umbraco.MultiNodeTreePicker` / `ContentPicker` | `--of pages\|media\|members`, `--allow <alias>…` |
| `document-picker` | `Umbraco.ContentPicker` / `DocumentPicker` | `--allow <alias>…` |
| `multiple-document-picker` | `Umbraco.DocumentPicker.Multiple` | `--allow <alias>…`, `--min`, `--max` |
| `media-picker` | `Umbraco.MediaPicker.Single`; `MediaPicker3` with `--multiple` | `--allow <media type alias>…`, `--multiple`, `--min`, `--max` |
| `member-picker` | `Umbraco.MemberPicker` | `--allow <member type alias>…` |
| `multiple-member-picker` | `Umbraco.MemberPicker.Multiple` | `--allow <member type alias>…`, `--min`, `--max` |
| `member-group-picker` | `Umbraco.MemberGroupPicker` | none |
| `user-picker` | `Umbraco.UserPicker` | none |
| `entity-data-picker` | `Umbraco.EntityDataPicker` | settings by `--set` |
| `multi-url-picker` | `Umbraco.MultiUrlPicker`; `UrlPicker.Single` with `--max 1` | `--min`, `--max` |
| `element-picker` | `Umbraco.ElementPicker` | `--allow <element alias>…` |
| `upload` | `Umbraco.UploadField` | `--extension <ext>…` |
| `image-cropper` | `Umbraco.ImageCropper` | `--crop <alias>:<width>x<height>…` |
| `label` | `Umbraco.Label`, or the one of its value type, as `Umbraco.Label.Integer` | `--value-type string\|long-string\|decimal\|integer\|big-integer\|date\|time` |
| `block-list` | `Umbraco.BlockList` | `--block <alias>…`, `--min`, `--max` |
| `single-block` | `Umbraco.SingleBlock` / `BlockSingle` | `--block <alias>…` |
| `block-grid` | `Umbraco.BlockGrid` | `--block <alias>…`, `--columns` |
| `list-view` | `Umbraco.ListView` / `Collection` | none: what `--list-view-type` names |

An editor UI is `Umb.PropertyEditorUi.<name>`, its editor's name where the table
gives none. No short name starts with `Umbraco` or `Umb`. `--editor` also takes an
editor's or an editor UI's full name (`Umbraco.ColorPicker`,
`Umb.PropertyEditorUi.CodeEditor`), which is its preset, so both write the same
file; an unknown name is refused with the closest ones named. `--set
<setting>=<value>` stores any other setting, as `types update` does, and `types
editors --all` lists every editor with its full names and the settings its data
type editor shows. `--min`, `--max` and `--step` take fractions; a preset whose
settings are counts or whole numbers refuses one, naming the flag.

The date only, time only, date and time, member group, user and entity data
pickers' values reach a template as the back office saved them: crombolo converts
nothing for them yet.

**The editor table.** What each editor's data type editor shows and fills in is
`packages/schema/src/editors.gen.ts`, generated from the vendored back office's
manifests by `bun run generate`. `tests/editors-table.test.ts` regenerates it
and fails when it differs, so a new `backoffice-dist` shows what changed; it also
fails when an editor the back office offers has no preset, or a preset writes a
setting its editor does not have.

A flag the preset does not take is refused. `languages add` writes
`languages.ts`; the first language added to a site without one keeps English
(`en-US`) as the default beside it, unless it says `--default`. `languages list`
reads it back. `forms new --type <type>` writes a form's component over a type
([`forms.md`](forms.md#new-form-story-747)); without it, a one-page form asking for a name and an
email address, kept as entries. `workflows new` writes one approval stage,
approved by editors unless `--approver` says otherwise.

**Each command refuses before writing.** An alias already taken is a
`conflict`, and anything the new file names that is not there (a composition,
an allowed child, a block's element type, a fallback language) is `refused`
with the file and the alias. Then the command applies the files. A webhook is not
a file at all: `crombolo webhooks new` makes it on the running site (story 708,
`webhooks.md`).

`property add` appends a property to a tab, because order in the file is order
in the editor, and refuses an alias the type already has. Both then apply the
files, through the same sync a boot runs — which means in production both are
subject to the same gate as any other schema change: a version bump, or a newer
revision, or the sync refuses and says so. Each edits the file in place, so its
comments stay ("What a save keeps", above).

## A content type

```ts
// components/content-types/homePage.type.ts
import { pageType, richtext, seoFields, textarea, textstring } from '@crombolo/crombolo/schema'
import { newsPage } from './newsPage.type.ts'
import { textPage } from './textPage.type.ts'

export const homePage = pageType({
  name: 'Home Page',
  description: 'The site landing page',
  notes: 'Owned by marketing. Talk to Sam before adding tabs.',
  icon: 'icon-home',
  allowAtRoot: true,
  compositions: [seoFields],
  get allowChildren() {
    return [textPage, newsPage]
  },
  tabs: [
    {
      name: 'Content',
      properties: {
        title: {
          type: textstring,
          name: 'Title',
          description: 'Shown as the page heading',
          mandatory: true,
          mandatoryMessage: 'Please add a title',
        },
        bodyText: { type: richtext, name: 'Body' },
      },
    },
    {
      name: 'SEO',
      properties: {
        metaDescription: {
          type: textarea,
          name: 'Meta description',
          regex: '^.{0,160}$',
          regexMessage: 'Keep it under 160 characters',
        },
      },
    },
  ],
})
```

Reference:

| Key | Meaning | Default |
| --- | --- | --- |
| `key` | Stable identity, a uuid. Leave it out: sync derives it from the alias. A file keeps one only where it differs from the derived key: a type from before story 161, one made in the back office, or a built-in's shipped key | derived |
| `name`, `description`, `notes`, `icon` | As shown in the backoffice; `notes` is for file maintainers | `icon-document` |
| `allowAtRoot` | Allowed at the root of the tree | `false` |
| `allowInLibrary` | A block type also offered in the Library | `false` |
| `variesByCulture`, `variesBySegment` | Variance flags on the type. A media type may vary by culture and not by segment, a member type by neither | `false` |
| `leaveOutWhereMissing` | Media types that vary by culture: `true` leaves an item out of a language it is missing from, rather than showing the default language's ([`data-model.md`](data-model.md#media-by-language)) | `false` |
| `compositions` | The types whose properties are inherited, imported: see below | `[]` |
| `allowChildren` | A getter returning the types permitted beneath this one | `[]` |
| `collection` | The data type used as the list view, imported | none |
| `cleanup.prevent`, `cleanup.keepAllNewerThanDays`, `cleanup.keepLatestPerDayForDays` | Version cleanup policy | global |
| `since` | The schema version this type goes live in; pending until then — see below | stamped by tooling |
| `siteSearch` | `false` leaves every page of the type out of site search | searchable |
| `siteSettings` | `true` makes it a site's settings: its page, a direct child of a root, has no address and is what templates read as `settings` and the Delivery API as `settings` ([`rendering.md`](rendering.md#site-settings)); not on a block type | not settings |

The alias is the export's name and the file's; there is no `alias` key.

A property is keyed by its alias: `type` (a data type, imported) and `name` required;
`description`, `notes`, `mandatory`, `mandatoryMessage`, `regex`, `regexMessage`,
`variesByCulture`, `variesBySegment`, `labelOnTop`, `searchable`, `siteSearch`, and
**`default`**.

`searchable: false` keeps a property's values out of backoffice search, on any
kind of type. On an element type, it keeps those values out of the blocks that
use it. Properties are searchable unless they say otherwise
([`search.md`](search.md)).

`siteSearch` says how much a property counts when visitors search the site:
`'high'`, `'normal'` (the default) or `'low'`, or `false` to leave it out. A
property with `searchable: false` is left out of site search too. A page's
name always counts most ([`search.md`](search.md#site-search-for-visitors)).

`default` matters beyond convenience. When a required property is added to a
type that already has content, existing pages have no value for it. With a
`default`, the pre-upgrade check can fill them in mechanically; without one,
each page needs a person (`packaging-and-upgrades.md`). Declaring a default is
how a schema author keeps their change from becoming someone else's task. A
property that varies by language is filled in each language a page has and lacks
a value in.

### `since` — the version an element goes live in

Types, properties and data types may carry `since: '2.1'`. The running site
compares it against `schema.ts`'s `version`; anything newer is **pending**:

| Concern | Pending element |
| --- | --- |
| Backoffice editor | shown, editable, badged *goes live in 2.1* — so it can be filled in ahead of the deploy |
| **Validation on save and publish** | **not enforced** — a pending mandatory property never blocks a publish on the live site |
| Rendering and the Delivery API | excluded from the published model, even if a template asks for it |
| Create menu | a pending type is hidden until it is live |

This exists because the pre-upgrade check creates new elements on the live site
early, so that people can fill them in before the deploy
(`packaging-and-upgrades.md`). Without gating, a new *mandatory* property
would block every publish of an existing page from the moment it was created.

You rarely write `since` by hand. The database row for every element carries
the exact `(version, revision)` of the deployment that created it — stamped by
the boot sync or by `upgrade check --fix` — and that is what a node compares
against its own. Write `since` in a file only to make a change go live *later*
than the deployment that introduces it. Nothing is written back into files for
this, and nothing is committed by a pipeline.

As built in story `013`: the row carries `since_state_id` (the state that created it)
and `since_version` (the file's `since`); `pendingUntil` in `@crombolo/data`
is the one comparison. A pending property's name arrives in the editor as
`Title (goes live in 2.1)` with the rule in its description — no client code
— and publish validation, the published model and the create menu all consult
the same flag.

**A site can go to a lower version** (story 1261): a replace takes the package's files whatever their version, and the revert
of an import can put the older ones back. What the site keeps would then wait for a version it was already at. So as a sync at the
site's current state ends, and as one with nothing new does, every type and field marked with a state the site has gone back from
is marked with the state it is at (`moveOvertakenMarkers`, `overtaken-states.ts`). A state only prepared by `upgrade check --fix`
is not one the site was at, so what it made still waits, and so does what a file's `since` holds back. An older server beside a
newer one is not affected: the newer's state is the last, so nothing is overtaken.

Framework-shipped schema (the built-in data types) uses the same key compared
against the framework version. `until` is the symmetric marker for the contract
side — *removed in 3.0* — and belongs to the same mechanism.

`components/media-types/<alias>.type.ts` defines a media type with `mediaType({ … })`
and the same keys, minus `cleanup`.
Aliases are unique across document and media types together (Umbraco's
`content_type.alias` is), and compositions and allowed children stay within
a kind.

**What a type may be composed of (story 904)** is one rule, `mayName` (`packages/schema/src/definition.ts`), for what
reads a definition, what writes one and what saves a type, in Main and in a workspace. A page type, block type or
composition may be composed of a composition, a page type or a block type, one that ships included. A form's type may
be composed of compositions alone. A media type is composed of media types, and a member type of member types. The back
office's list is shorter, as Umbraco's is: it offers a block type only block types, and nothing with compositions
of its own. A save over the API, a file or `crombolo types … --compose` may name those too.

**A composition with a field that varies by language is for a type that varies too.** The list leaves out what a save would
refuse (story 923, `refusedCompositions` in `packages/server/src/adapters/schema-files.ts`): such a composition for a type
that doesn't vary, and page and block types for a form's type. The back office sends `variesByCulture` and `isForm` with its
request, as the type is being edited (`type-compositions.js`); a request without them goes by the type as it was saved, and for a
new type leaves nothing out. What a type is already composed of stays listed. A refused save names the field. A composition's
own compositions count too, however far down (story 977): the check then says the way to the field, *"intro" has a field that
varies by language, "Opening words" (hero -> intro)*.

**A type imported from a `.udt` file** (story 923) is refused where a composition it names isn't on the site, saying which: import
that first. Umbraco makes the type without it and says nothing. A type allowed beneath it that isn't on the site is left out, as
Umbraco leaves it, since two types may each allow the other, and a notification says so. Compositions are read from `Info`, where
Umbraco writes them, from `Master`, and from beside `Info`, where releases before 0.116.0 wrote them; an export writes both. The
API imports one, and Umbraco's own dialog, which no row of Components opens today; the command line has no command for it.

A type's folder in the settings tree is the folder its file is in,
`components/data-types/Pages/Blog/` for `Pages/Blog` (story 527). It is organisation, not
meaning: the sync creates the path, and the backoffice's folder actions move the file.
A `folder` line is refused.

A group outside any tab is an entry of a top-level `groups` list, with its own
`properties`; Umbraco's built-in media types each carry one.

`schema/member-types/<alias>.type.ts`, at any depth, defines a member type with `memberType({ … })`:
no `cleanup` or `allowChildren`, and three property keys no other kind accepts —
`memberCanView`, `memberCanEdit` and `sensitive`.

Media types come in two kinds. **Folder, Image and File** are system types:
shipped with the framework, always present, not deletable, alias fixed. A
site needs no file for them; a file with the same alias *and key* overrides
one, and export writes that file only once the type differs from what ships.
Image has an `altText` field (story 168). A file for Image says what the type
holds, so one written before that field has no alt text until it is added.
**Video, Audio, Article and Vector Graphics** are ordinary site files —
`crombolo init` writes them — which a site may change or delete.

**Search & sharing** (`seoFields`) is the one system *document* type, a
composition a site opts into with `compositions: [seoFields]`. A site may
extend it with fields of its own, but not remove, re-alias or retype the ones it
ships with ([`seo.md`](seo.md)). A content type's `seo` says where its
pages take their search and sharing values from when a page gives none (story
317, [`seo.md`](seo.md), "Where a type's values come from").

A tab is an entry of `tabs` with `name`, optional `alias` and its `properties`. A
**group** inside a tab is an entry of the tab's `groups`, with its own `properties`,
for types that use Umbraco's tab-within-group layout. Ungrouped properties are a
top-level `properties`.

Order in the file is the order in the editor; explicit `sort-order` is not needed.

### An element type

A block type, a file that calls `blockType`, is what Umbraco calls an element type —
Umbraco's own model, kept because the contract has no element-type entity at all: zero
of its 513 operations mention one, and the only element-awareness anywhere is an
`isElement` filter on `item/document-type/search`. So there is one table, one alias
space and one editor, a content type may compose from an element type, and the Element
Picker's "accepted types" setting is the document-type picker with `onlyPickElementTypes`.

Two settings, not one, and deliberately so:

| | |
| --- | --- |
| the file calls `blockType` | a property bag with no URL — what a block editor holds |
| `allowInLibrary: true` | *also* offered in the Library's Create dialog |

Most block types want the first and not the second: they exist for block editors and
would only clutter the Library, so being a block type does not imply `allowInLibrary`.

**The keys a route needs are refused on a block type.** `allowAtRoot` and
`allowChildren` belong to a type that is addressed by a URL and lives in the content
tree; a block type is neither. `blockType` does not take them, so the editor flags them,
and the check refuses them naming the file and the key, rather than dropping them
silently.

The save path normalises to match: ticking *Is Element Type* on a type that already
was a page type drops allowAtRoot and allowed children,
so the file the backoffice writes cannot be one the next boot refuses. Pinned by
`tests/content-types.test.ts` and `tests/elements.test.ts`.

## A data type

```ts
// components/data-types/shortText.type.ts
import { dataType } from '@crombolo/crombolo/schema'

export const shortText = dataType({
  name: 'Short text',
  notes: 'Use for headings and labels',
  editor: 'Umbraco.TextBox',
  editorUi: 'Umb.PropertyEditorUi.TextBox',
  config: { maxChars: 80 },
})
```

`config` is the editor's configuration, keys as the property editor defines them.
Nested values are objects (`validationLimit: { min: 1 }`), never JSON strings.

**Types are named by alias** wherever an editor's config takes a type's key
(story 161, `packages/schema/src/config-references.ts`):

| Editor | Field | Names |
| --- | --- | --- |
| `Umbraco.ElementPicker` | `allowedContentTypes` | element types |
| `Umbraco.ContentPicker`, `Umbraco.DocumentPicker.Multiple` | `allowedContentTypes` | content types |
| `Umbraco.MemberPicker`, `Umbraco.MemberPicker.Multiple` | `filter` | member types |
| `Umbraco.MediaPicker3`, `Umbraco.MediaPicker.Single` | `filter` | media types |
| `Umbraco.MultiNodeTreePicker` | `filter` | content, media or member types, by `startNode.type` |
| `Umbraco.BlockList`, `Umbraco.BlockGrid`, `Umbraco.RichText` | the blocks' element and settings types | element types |
| `Umbraco.BlockGrid` | an area's allowed element types | element types |

```ts
config: { allowedContentTypes: ['tastingNote', 'highlight'] },
```

Sync resolves each alias to its key, in the shape the editor reads (a
comma-separated string where it expects one). It can name a type the same
change adds, because every type's key is settled before data types sync. A
value shaped like a uuid is taken as a key, so older files still read. `types
check` names an alias that is not a type, a type that is not an element where
one is needed, and a type of the wrong kind. Export and the back office write
aliases back, as a list.

**Blocks are a list.** A block list, block grid or rich-text editor's blocks are
its `blocks` rather than raw `config.blocks`:

```ts
// components/data-types/pageBlocks.type.ts
import { dataType } from '@crombolo/crombolo/schema'
import { feature } from '../../components/content-types/feature.type.ts'
import { featureSettings } from '../../components/content-types/featureSettings.type.ts'
import { quote } from '../../components/content-types/quote.type.ts'

export const pageBlocks = dataType({
  name: 'Page blocks',
  editor: 'Umbraco.BlockGrid',
  config: { gridColumns: 12 },
  blocks: [
    {
      element: feature,
      settings: featureSettings,
      label: '{=heading}', // shown in the block list: {=alias} is a property's value
      size: 'medium', // the editor's overlay size
      group: 'Layout', // groups are named; their keys are derived
      columnSpans: [6, 12],
      areas: [{ alias: 'main', columnSpan: 12, allow: [quote, { group: 'Layout', max: 2 }] }], // grid only
    },
    { element: quote, group: 'Layout' },
  ],
})
```

A block also takes `background`, `iconColor`, `thumbnail`, `allowAtRoot`,
`allowInAreas`, `rowSpan: { min, max }` and `areaColumns`. An area takes
`rowSpan`, `createLabel`, `min` and `max`. Sync compiles the list into
`blocks` and `blockGroups` (`packages/schema/src/blocks.ts`). Group and area
keys are derived from the data type, so every node computes the same ones.
Export writes the list back when every block can be said in it, and otherwise
keeps the raw config. Giving both `blocks` and `config.blocks` is refused.

Built-in data types (`textstring`, `textarea`, `richtext`, `numeric`, `trueFalse`,
`datePicker`, `dropdown`, `contentPicker`, `tags`, `imageCropper`, `upload`,
`label`) need no file; a file with the same alias overrides the built-in.

### A grid's areas

A page names the area a block is in by the area's key, so an area keeps its key (story `973`):

- **An area takes a `key`,** written only where it isn't the derived one: an area made in the back office
  has a random key, and one whose block type, area or data type was renamed keeps the one it had. Two
  areas of a block with the same key are refused.
- **A file without one keeps the site's key** for the area of that alias, and for the one area left on each
  side, which is taken for a rename. In development a sync writes the key into the file, as it does a type's.
  A site made from files of an earlier release has only what they say: export them again before deploying to a new site.
- **A key an area had before is remembered** in the data type's config, as the area's `earlierKeys`. It is
  the database's own and is in no file.
- **What a page holds is matched to the areas as it is read** (`packages/core/src/grid-areas.ts`): by the area's key; by
  one it had before; and, where a sync gave the grid its keys and as many areas are unknown as are left over, by their
  order, if each may hold what is in it. The page is written so at its next save. Nothing else is guessed: blocks in an
  area that can't be told stay stored, the block says how many there are, and `crombolo content check` names the page (`area-gone`).

## Languages

`schema/languages.ts`, one export a language (see "Set-up in TypeScript", above):

```ts
import { language } from '@crombolo/crombolo/schema'

export const enUS = language({ iso: 'en-US', name: 'English (United States)', default: true, mandatory: true })
export const daDK = language({ iso: 'da-DK', name: 'Danish', fallback: enUS })
```

## Templates

A page or block type's template is the file of its name,
`components/content-types/**/<alias>.tsx` (stories 498 and 520, [`rendering.md`](rendering.md), "A type's template is the file of its
name"). No type names one, and a page does not choose its own: 509 dropped the template
a page stored. The layout chain comes from
`export const layout = 'siteLayout'`. No database row is kept for it.

## Synchronisation

Files are the source of truth; the database's schema tables are a cache. The
naive version of that — every node syncs its files at boot and files win — is
wrong in a multi-node deployment, so the design is version-gated and locked.

### When sync runs

| Trigger | Where | Applies |
| --- | --- | --- |
| Boot | every node, after framework migrations | yes — under a distributed lock, version-gated |
| File change | development only, single node | yes |
| Backoffice write-back | development only | writes the file; the watcher syncs it |
| `crombolo types sync` | a deploy pipeline step | yes; with `CROMBOLO_SYNC_SCHEMA_AT_BOOT=false`, nodes then only record their state |
| Production | — | files are read-only; schema changes arrive by deploying files |

The last row keeps multi-node coherent: in production the only way schema
changes is a deploy, and a deploy carries a version.

After the sync, under the same lock, a node that applied or already had the database's
version brings the list of the site's files to its disk (story 493, `docs/changes.md`):
what differs is recorded as a change made outside the back office. A node that skipped
as older records nothing, and with `CROMBOLO_SYNC_SCHEMA_AT_BOOT=false` the deploy
step's `crombolo types sync` does it in the nodes' place.

### The algorithm, one node

```
1. take the distributed lock          Postgres advisory lock; SQLite is single-node
2. read schema_state                  { version, hash, synced_at, synced_by }
3. parse and validate the file set    whole set; fatal on error, with file and line
   compute its version (schema.ts) and an order-independent content hash
4. compare
     files.version <  db.version   -> SKIP, log "compatibility mode", run on the DB as-is
     files.version == db.version
        hash equal                  -> SKIP, already applied
        hash differs                -> development: apply
                                       production: REFUSE, "schema changed without a version bump"
     files.version >  db.version   -> APPLY
5. apply in one transaction, in dependency order (data types, then types in composition order)
     diff by key: create and update; delete only with --force-delete
     stamp `since` = files.version onto anything new
6. write schema_state { version, hash, now, node }
7. append a cache instruction: schema changed
8. release the lock
```

Sync writes rows only, never DDL — types are data in this model — so step 5 is
an ordinary transaction on both dialects.

### Four rules that make it safe across nodes

**The schema version is monotonic, and a node with older files never writes.**
During a rolling deploy, node A (files at 2.1) syncs and moves the database to
2.1; node B (still at 2.0) boots, sees a newer database, skips, and runs in
compatibility mode — treating 2.1's new elements as pending via `since`, exactly
as if `upgrade check --fix` had created them early. If the deploy is rolled
back, every node has 2.0 files, all skip, and the 2.1 rows sit pending and
harmless until a later roll-forward. No flip-flop is possible, because the only
node allowed to write is one whose files are at least as new as the database.

**Production requires a version bump for any schema change.** Same version,
different hash, in production: refuse to boot, naming the files that differ.
In development it simply applies. This makes the first rule airtight and gives
`crombolo types check` something concrete to enforce in CI — files parse,
references resolve, version bumped when content changed.

**Keys are derived, so every node computes the same ones** (story 161). A key
nobody wrote is a version 5 uuid of fixed parts under one namespace
(`derivedKey`, `packages/core/src/keys.ts`):

| What | Parts |
| --- | --- |
| content, media, member type | `type`, kind, alias |
| property | its type's key, alias |
| data type | `data-type`, alias |
| webhook | `webhook`, alias |
| block group | the data type's key, `group`, name |
| grid area | the data type's key, element alias, area alias, unless it has another ("A grid's areas") |
| template | `template`, alias, its case kept (`templateKeyFor`, story 465) |

A key is chosen in this order: a `key` in the file; the existing row of that
alias; a built-in's shipped key; the derived key. Two production nodes syncing
the same new files therefore assign the same keys, with nothing written back,
and a file carries a `key` line only where it differs from the derived one.
Forms and approval workflows are found by `key`, else by alias, so they need no
derived key.

**A template's key is always derived** (story 465), whatever made it: the back office
(the id it sends is ignored), a type allowing it, a schema sync or the components API.
No file holds a template's key, so a key that differed from the derived one could not
travel. A renamed template takes its new alias's key. The key it had, and a key asked for
when it was made, are kept in `template_key` (migration 113), so whatever still names it
by one finds it: a page or a type saved with it, a bundle or a change made before, a
Management API call. Each start moves a template not yet on its derived key to it
(`deriveTemplateKeys`), so a site from before 0.87.0 takes them at its first start.

A database from before story 161 keeps its random keys, found by alias. A
development sync writes those back into the files (they differ from the derived
ones). Write-back changes the files after the sync hashed them, so the sync
re-hashes the in-memory set and updates the `schema_state` row; a backoffice
save does the same after writing its file. Either way the next node to compare
sees the files as already applied rather than as an unversioned change.

**An alias is the identity a file can see.** Renaming an alias by hand is a new
type, and the old one is retired (below), as before. Content's block values
store element type keys, so content moved between two environments whose keys
differ (legacy random keys on one side) still needs them to match.

**Expand and convert roll; only contract waits.** `since` gates *new* elements,
removal is retirement (below), and a value migration appends versions an old
node never reads — so none of them breaks a rolling deploy. Only a purge of
retired data or a column drop is a true contract step, and it belongs to a
later release, once no node reads the old shape. Changing an existing element's constraints — toggling `mandatory` —
applies at once; the pre-upgrade check covers the data side, and the brief window
in which an old node validates against the new rule is the same window Umbraco
has.

### What a change costs, and what is accepted by name (story 382)

Every kind of change to the definitions and files has a class, by one table in
`@crombolo/core` (`CHANGE_CLASSES`), shared by a sync, a workspace's publish and, with
`383`, an applied change:

- `none` touches nothing stored: a label, a description, an icon, a file's text;
- `additive` adds and loses nothing: a type, a property, a looser rule, a property
  that varies by language, and a property or type removed, which is retired (below);
- `data-requiring` needs values filled or converted first: a property made mandatory,
  a rule its values must meet;
- `breaking` loses what editors entered: a property's editor changed
  ([below](#a-field-given-another-editor)), a property made invariant, a purge, a page deleted.

A publish lists each item of each file it changes (`describeFileChange`), with its class
and how many items it takes something from (below).
Anything that loses data, removes or renames (`ACCEPTED_BY_NAME`) must be accepted by a
person before the publish goes ahead: by its id (`property-retired:page.summary`) or by
its kind (`property-retired`, `page-deleted`), which accepts every item of that kind and
still lists each. A change that only adds needs nothing accepted.

Where nothing is made of a type, in the bin and in blocks too, a `breaking` change to its fields loses nothing (story `1166`). It counts as `additive` and nothing is accepted for it, as for a direct save, and `types check` asks the same (`madeOfType`). The same holds for the type or a field of it renamed or removed, and for the type's template going with it: nothing is accepted. Pages and blocks that only an open workspace has count as well: no figure is given for them, so what is asked says “Used in an open workspace”. A file in `content-types/` that names no type is asked about, as what it is for isn't known. A template or component that still uses the old name isn't warned of at the publish.

Entries count as made of the type their form is over (story `1240`, `types-with-entries.ts`): the type, or a field of it, renamed or removed is accepted by name while the form has any. The answers are kept under the name the field had. An entry of a form since deleted no longer says its type, so it counts for none.

### A field given another editor

A field is given another editor by changing its data type's, by giving it another data type, or by
adding a removed one again with another (story `975`). What it holds is then converted, in one
transaction with the change, wherever it is: pages, media, members and Library items, live, drafts and
history, by language and environment, and in blocks at any depth. Where a value would lose something, the
change is refused before anything is written, naming the first items and why:

> "Held" on "Page" can’t be changed to this, because what’s in it would be lost. "Home" has a value there that is
> not a number. Change it first, or add a new field.

| From | To | Refused where a value |
| --- | --- | --- |
| Text, text area, Markdown, email, label | each other, rich text, lines | has several lines, for a text box; isn't an address, for an email |
| the same | a number, yes or no, a date or time, a colour, one of a list | isn't one: `05`, more than 15 digits, a time for a date only, not among the options |
| Rich text | text | has formatting or blocks |
| Number, yes or no | each other, text | is a number other than 0 and 1, for yes or no |
| Date, time | each other, text | has a time zone, or a time the other can't hold |
| Lines, tags, a checkbox list, dropdowns | each other, text | has several, for one; isn't among the options |
| Colour | text | – |
| One that holds several, or a range | the one that holds one | has more than one |

- **Pickers, links, uploads, blocks, a slider and a colour with a label** go to nothing else: with any
  value there, the change is refused. So does anything else to them.
- **An editor that isn't built in** keeps its values as they are. The site's own converter
  (`registerConverter`) goes first, for any pair.
- **How a value is stored follows its editor,** wherever the data type was made: a number, a yes or no and a
  date have a column each. A text area made a text box still holds long text, as nothing of it need go.
  Migration 181 (`KeepValuesAsTheyAre`) converts those the back office kept as text before 0.117.0. One
  with a value that isn't a number or a date is left, and `crombolo upgrade check` names the item (`kept-as-text`). Once that is
  changed, `crombolo upgrade check --fix` and `upgrade` put it right.
- **An `upgrade` over a value that would be lost** (`value-lost` in the check) is refused whatever `CROMBOLO_UPGRADE_POLICY`
  says, `pending-allowed` too. `--force <reason>` goes ahead, and the field reads empty there, in a block too: what it was stays in the item's
  history as it was written (story `1142`). A value the site's own
  converter refuses is `value-conversion`, which the policy decides.
- **A development start refuses over one too.** It names the first five items of each field with why, and how many more
  there are. Then `crombolo upgrade check` lists them all, and `crombolo upgrade --force "<reason>"` goes ahead and records who
  and why. Both work while no server runs. Saved while a development server runs, the change is refused with the same message in its log,
  and the server goes on with the definitions it had. A removed type with items out of the bin is named in the same way, and goes by
  `crombolo types sync --force-retire-types`.
- **Refused for a removed type and a lost value at once** (story `1062`), the start names both, and
  `crombolo upgrade --force "<reason>" --force-retire-types` goes ahead with both. `--force` alone never retires a type that items
  use, and `types sync --force-retire-types` alone never loses a value. The upgrade prints each thing it went over, and its row in
  the ledger says who, why and which types were retired.
- **A field removed and made again, stored another way,** is refused by none of this: what the old one held is kept as it was
  stored, and a publish asks about it (story `922`). So for one a workspace took away and made again while Main's was live:
  the publish asks once, by `property-editor-changed`, then converts what fits and keeps the rest as it was.
- **What a workspace typed by an editor of its own stays** once Main's field is given that editor too, in Main or by another
  workspace's publish, and is published (story `1130`).
- **An item a workspace made that Main then gains** under the same id keeps what was typed there under the workspace's own copy of the
  field, while that has another editor than Main's (story `1142`).
- **Blocks in a field only a workspace has** are converted with Main's change of a field of their type, or the change is refused naming
  the item, as for any other (story `1142`). Where the workspace keeps that field otherwise than Main did, its publish converts them.
- **A workspace that still has the old editor** (story `1131`) reads Main's values as that one's, and as empty where they can't be. Its
  publish leaves the field as Main has it, unless something was typed in it there. That is converted, or the publish is refused
  with the item, the field and why. A newer value in Main is asked about even where the workspace reads it as empty.
- **History that can't be converted** stays as it was written, and doesn't stop the change.
- **`crombolo upgrade check` finds each** before a sync does, for every kind of item, and `--fix` converts them ahead of the
  upgrade ([packaging and upgrades](packaging-and-upgrades.md#as-built)). A workspace's own values can't be converted
  ahead: they are as the upgrade goes live, and one that would be lost is named as in a workspace.
- A field changed, changed back and changed again is converted each time.

The rules are in `packages/core/src/value-recast.ts`, and what goes through the items in
`packages/data/src/repositories/recast-fields.ts`. `tests/editor-pairs.test.ts` tries every pair.

**How many it affects** (story `832`, `countAffected` in `@crombolo/data`): a type or property removed, a
property purged, a data type removed, an editor changed, a property no longer varying by language or by
environment, and a language removed each say what goes, "12 pages lose their subtitle, 2 edited, 2 deleted", or "No pages"
(story `842`): how many of the pages the workspace makes, edits, deletes, moves or takes down, each counted once. The plan's
item has the numbers: `pages`, `livePages`, `media`, `members`, `libraryItems` and `liveLibraryItems`.

Where a form has entries, a field of it removed or renamed says how many have an answer to it that isn't blank, "3 entries
have an answer to it", and its type how many "were sent with it" (story `1244`, `entriesWords`). It takes the place of "No
pages", and follows what is said of pages where there are some. The item's number is `entries`. It is told to whoever
publishes or approves, whether or not they may open the entries; nothing else of an entry is. Entries marked as spam count.
An entry sent after the loss was accepted doesn't ask for it again.

- An item counts once, however many languages or blocks hold the value. A value in a block, at any depth, counts
  for the page, media item, member or Library item whose value holds the block.
- They are Main's items as they are before the publish: those the same change deletes count, and so do those in
  the recycle bin, which are never live. Blueprints and other workspaces' pages do not count.
- An item counts for its latest saved value or its live one: a page published with a value that its draft has since
  cleared counts (story `842`).
- A type's template deleted counts the type's pages and Library items, or for a block's template what holds the block,
  with those the workspace itself makes (story `837`). It says how many are live, and "none live". Where another file
  draws the type afterwards, nothing is lost and nothing is counted.
- A property no longer varying counts the items that lose text: those whose languages differ, or which hold an
  environment's own value. A language counts the items with a name or a value in it. A type counts its own
  items, those holding a block of it, and those with a value of its properties through a composition.
- One Main does not have by that name, as where another workspace published with it adds it, has no numbers.
- Main's items are read 10,000 node ids at a time, whatever the number of changes, and only the block values that
  name a type or language asked about are read, 200 at a time. Figures are in [`testing.md`](testing.md),
  "Large-site budgets" (`tests/load/affected-items.bench.ts`).

`CROMBOLO_PURGE_AFTER_DAYS` (0) is the fewest days between retiring a property and
purging it; `crombolo types purge --older-than` sooner than that is refused. A lossy
change is always allowed once accepted; there is no setting that refuses one.

### Removal is retirement; data is never lost

Removing a property from a file does **not** delete anything:

- The sync sets `retired_at` on the property type row (an additive column). Its
  values, in every version of every document, stay exactly where they are.
- A retired property is invisible: not in the editor, not validated, not
  rendered, not in the Delivery API — the pending treatment, plus not editable.
- **A field given another alias with its `key` kept is renamed, not removed** (story 977). The sync names it
  once, as `renamed article.summary to intro`, and keeps its values. Prepared ahead of a cut-over, it is
  `article.summary (rename to intro)` among what waits.
- **A name can pass from one definition to another in one sync** (story 1251): a type or data type renamed with another
  under its old name, one renamed to a removed one's, or two that change names. Each is known by its key, and types
  leave their names before any is saved (`namesTaken`, `names-taken.ts`). Prepared ahead of a cut-over, a removed type's
  name can't be given to another yet, and the sync says so.
- **A file with no `key` means the definition with its derived key**, where the site has it, whatever has the alias now,
  and else the one with its alias (story 1251, `keysClaimed`). So files put back by a revert give each type, field and
  data type its own name again.
- **Reintroducing the property revives it.** By `key` when the file still has
  one. When a hand-edited file re-adds the alias *without* a key, the sync
  matches a retired property of that alias on the same type and revives it,
  writing its key back where it is not the derived one — so "I deleted it; put it back" simply works. If it
  returns with a different data type, `check` flags a data-requiring change,
  and the old values are still there, in the old storage column, to migrate.
- **Made again under another key, it is still that property (story `933`).** Where a `key` is
  new and the type has, or had, a property of that name, that property takes the new key, so Main and the
  file have one key, and workspaces' copies follow. A site where an earlier release left the two apart
  is put right by its next sync, also one with nothing else to apply, as at a start. Sites that share the files get the same key.
- **A property that keeps its `key` is moved (story `928`).** Cut from one definition
  file and pasted in another with its `key`, or taken off one type over the Management
  API and put on another with its id, it is the same property on another type, with its
  values. Pages of a type composed of both, or of the one it is now on, have them still.
  A page with it through neither type keeps its value, unseen, until the property comes
  back. One with no `key` line has a key made from its type, which
  the Management API gives as its id: pasted without it, it is a new property.
  - **It is on one type at a time.** Two files that claim one key are refused by name.
    So is a save over the API that puts a property on a type while another has it:
    take it off the first, then put it on the second. Files say both at once, so in a
    sync, a publish, an import or a change from another site the order doesn't matter.
  - **A property of the same name already removed from the type it moves to** keeps its
    values, and comes back by its own key, or by name once the name is free.
  - An upgrade made ready (`upgrade check --fix`) leaves the property where it was until
    the cut-over.
- **Purge is separate, explicit and rare**: `crombolo types purge
  --older-than 90` deletes retired property types and their data, and types and data types nothing needs. It is a
  contract step — ledgered, shown by `upgrade --plan`, never automatic.

Types are stricter, because hiding whole pages is a content decision rather than
a schema one: a type file disappearing while content of that type exists still
refuses to boot, as above, unless `crombolo types sync --force-retire-types`
retires it deliberately. Its documents stay where they are and still load —
moving them to the recycle bin is a content decision, made in the backoffice.

**Blocks of a type keep it as items of its own do** (story `1063`). A sync, a start, *Settings*, `types remove`, a workspace's
publish, a change from another site and a revert all ask `itemsUsing` (`packages/data/src/repositories/type-uses.ts`), and refuse
with the pages and Library items named. It counts what is edited and what is live, in Main and in every open workspace, blocks
inside blocks included. It doesn't count old versions, a field that goes in the same change, or what a publish changes itself:
that is asked once the publish has written its pages. `types sync --force-retire-types` goes ahead, as does
`upgrade --force "<reason>" --force-retire-types`, and the blocks' values are kept until the type is back.
Replacing a whole site, reverting that, and reverting an install (an extension uninstalled with its content among them) take a
type away whatever has blocks of it, as they do one with items: they put the site's definitions back as a whole. The types of
an extension uninstalled on its own stay until no item is made of them and no page has blocks of them.

**What is only in the recycle bin doesn't stop it** (story `1026`), whether the type goes by a sync, *Settings*, a
workspace's publish or a change from another site. The type is set aside and its items wait in the bin:

- They are listed, opened, searched and deleted there as before, with their type's name.
- They come out by no way until the type is back, nor does a page or folder with one in it: *"Old note" can’t be
  restored, because its type "Note" has been deleted.* `whyNotOutOfBin` (`packages/data/src/repositories/binned-types.ts`)
  is the one place that says it, naming every type that is missing. A revert that puts files or types back asks it of the types
  there will be, before anything is changed (story `1041`, [`content-transfer.md`](content-transfer.md#its-own-dry-run)).
- A page in the bin with a block of a type doesn't keep that type either, but it isn't held there when the type goes. It
  comes back with the block's value kept, and the block isn't shown until the type is back. Sites have pages with blocks of
  types that a sync took before 0.117.0 (story `1063`), and holding those would leave one binned by mistake with no way out.
- Revert the change that deleted the type, put its file back, or make a type of that name again, and they can be restored.
- `types purge` keeps such a type, and `crombolo health` doesn't call it damage. `upgrade check` names the items (`type-removed-from-binned`).
- An open workspace that takes one out of the bin counts as using the type.

**What is deleted is gone from every list** (story `903`), whichever way it went: in the back office,
at a workspace's publish, or with its file at a sync.

- A deleted type or data type is in no tree, search, list or picker, in Main or in a workspace
  opened after (`listed` in `packages/data/src/repositories/nodes.ts`, and each repository's own lists).
  Its key answers 404, unless items are made of the type: their editor reads it.
- Nothing new is made of a deleted type: a page, Library item, media item or member of it is refused,
  400, by name (`deletedRefusal`).
- **A name can go from one kind of type to another in one sync** (story `1013`): the media type goes before the page type of
  its name is made. A release can't do it while servers of the release before still run, so `types check` and `upgrade`
  refuse it and say to remove the first in a release of its own.
- **A data type whose file is gone at a sync or a publish is retired** (`data_type.retired_at`), its settings
  kept, and the sync names it under *retired data types*; not one that is built in, or that a type uses. One deleted in the
  back office goes for good at once, unless a property names it, a removed one too, since that property's
  kept values are read by it, or a retired type lists its items by it: then it is retired. `types purge` deletes
  those retired long enough that nothing names (`dropUnneededDataTypes`); nothing else does.
  A built-in one deleted is back when the site starts.
- **What uses a data type** is a type's field, a form's included, or its collection (`typesUsing`); each keeps it from being
  deleted, and a sync without its file is refused. A workspace has its own copy of each data type: one retired in
  Main can still be picked and used there, and a type there that names it has to let it go before the workspace is published.
- **What uses a type** keeps it from being deleted (story 972). One check (`typeUses` in `packages/server/src/type-uses.ts`) answers
  the back office, the Management API (409, `InUse`) and `crombolo types remove`: the types composed of it or allowing it beneath
  them, the data types that offer it as a block or let it be picked; an open workspace's own types composed of it; the items made of it, those in the recycle
  bin too; and the items with a block of it in what is edited or published now. The refusal names five of each and counts the rest. Of what the person asking may not
  open it says only that something uses the type. A block in an old version alone doesn't keep the type.
  In a workspace it is asked of the workspace's own view. A type that another workspace's type is composed of can be deleted in one and
  published; the publish of the other is then refused (409), naming the file. `crombolo types remove --retire` passes over items, never definitions. With `--to` the hosted site
  counts the items and doesn't name them. A sync, a deploy and a publish still go by the items made of a type alone.
- A type a sync or a publish removes is retired, items or none. `types purge` deletes it once nothing is made
  of it and no value, block or workspace needs it.
- **A purge keeps a removed field an open workspace's own type still has** (story 974), with every value, since the workspace reads and
  writes them there, and names the field and the workspace. It goes at the next purge after that workspace is published without it or discarded.
  *Varies by environment* turned off in Main deletes Main's own values for environments, and no workspace's.
- **One made again is the one there was.** A type made with a retired one's alias, or a data type with its
  name, takes the retired one's key, so its items, blocks and values come back with it, as a sync does by alias.
  A type of another kind may take the alias once nothing is made of the retired one and nothing stored, old versions
  included, has a block of it; until then the alias is in use. Reverting the delete brings it back too.

### Only a node at the current state may write

Reads are safe across versions because values are append-only and an older node
reads as-of its own schema state (`data-model.md`). Writes are not, so they
are gated: every write transaction checks the latest `current` `schema_state`
row atomically and is refused with 409 if the database is ahead of the node.
An old node then switches itself to read-only and reports unhealthy. `check
--fix` creates elements under a *prepared* state, which does not gate, so old
nodes stay writable while editors fill those elements in; `upgrade` makes the
state current, and that one row update is the cut-over.

### Cache coherence

Each node caches its content types and its published content in memory; after
one node syncs, the others are stale. Umbraco solves this with a polled
`umbracoCacheInstruction` table. This slice adds the equivalent:

- `cache_instruction(id, kind, payload, created_at, checkpoint)` — appended by
  whatever changes shared state, in the change's own transaction. Every
  instruction about content moves the content checkpoint (story 174;
  `rendering.md`, "Freshness"). The checkpoint, not the instruction id, decides
  whether a node is behind: ids are handed out before commit, so they can
  commit out of order, and the checkpoint cannot. A node still reads
  instructions by id, 100 behind its cursor, for views changes, which are not
  content. On Postgres the append also sends a `NOTIFY`, so the others poll as
  soon as it commits. On SQLite nothing notifies, and other processes (the
  command line) are picked up by the timer.
- `server(node_id, last_seen, version, place)` — node identity for `synced_by` and the
  ledger.
- `schema_state` — the single row read in step 2.

Publishing needs the same instruction path for the published cache, which is
why it lands here rather than with widening. As built: `syncSchema`, `publish`
and `unpublish` append an instruction stamped with the node id; every server
polls from the id it saw at boot (2 s in development, 5 s in production), skips
its own instructions, drops the published cache for the rest, and touches its
`server` row on each pass. `tests/schema-boot.test.ts` runs two servers on one
Postgres database through exactly this.

On Postgres, `appendCacheInstruction` also calls `pg_notify` on
`crombolo_cache_instruction`. A notification is delivered at commit, so a write
that rolls back wakes nobody. Each poller listens on a connection from its own
pool (`Db.listen`, Bun's SQL client) and polls when woken. Polls run one at a
time, and a burst of wake-ups costs one follow-up read. The timer stays: it is
how an instruction arrives if the listening connection drops, or if the row was
written by something that does not notify, such as an older node mid-upgrade.
`tests/cache-notify.test.ts` shows a write on one node reaching another well
inside the 5 s interval.

### The other direction

`crombolo types export` writes the database's current definitions as the site's
files, each where its kind belongs. It is how an existing site adopts schema-as-code, and how story `005`'s
fixtures moved to files in story `011`. Built-in data types are exported only when the
site changed their editor or configuration; a data type created in the
backoffice has no alias, so export derives one from its name and records it.
Export never deletes a file.

## The backoffice writes files

The document-type editor keeps its UI unchanged, and a save writes both the
database and the file. That is what keeps the editorial workflow: non-developers
use the interface they know, and the output is a diffable text file that
developers review like any other change. A save, in order
(`server/src/adapters/content.ts`, `adapters/schema-files.ts`):

1. **Refused where the files are read-only**, before anything changes: production
   without a schema store, unless `CROMBOLO_SCHEMA_WRITABLE=true`. Every type is code
   (stories 501, 527), so it is refused as well where the code is locked
   (`contentFilesLocked`), and to anyone without the Code permission; the Management API asks
   for Code beside Settings or Structure. A schema store carries `schema/` alone, so a type
   reaches a site with one only with a deploy.
2. **Refused where the alias can't be a type's** (story 1005), before anything is saved, when a
   type is made, copied, imported or renamed, in Main and in a workspace. The file's writer
   asks the same rule (`definitionAliasProblem`). An alias a type has already is left alone
   on a site that keeps no files.
3. **Saved in a transaction, then checked** (story 344): the definitions are exported
   from the database as the transaction sees them and validated as a boot would
   validate the files. A save that adds a problem — a block list left offering a type
   that is no longer an element, say — is rolled back and refused with the problems,
   so the database and the files never part. Problems that were there before are not
   the save's own and do not stop it.
4. **The version is raised** in `schema.ts` by what the change costs the content,
   classified while the database still held the old type.
5. **The file is edited** in place to match the database ("What a save keeps",
   above); an alias change renames it.
6. **The files' hash is recorded**, so the next sync finds nothing to do, and the
   files are published to the schema store where there is one.

Steps 3 to 6 are one transaction (`savedWhole`, story 1005). Where any of them fails, the row, its
folder and the version are not kept. The files are written to a copy meanwhile, and are noted with the
rows; the site's own are written once those are in, and then the store, by the next server where this one
stops (story 1097, [`architecture.md`](architecture.md), "Work that writes the database and files"). A
disk that can't be written or a store that doesn't answer is found before, and the answer is 500 with the
reason; the log says what it said. A store that fails after that is given the files within a minute. A type that names one with no file is refused, naming it, as its own file couldn't import it.

**A deletion and a move are the same** (story 1008): of a page, block, media or member type, a data
type, or a folder of them, in Main or a workspace, through the Management API or in Settings. The
rows, the files and the imports that follow them change together or not at all.

- **A move takes the type's template, and a folder's takes everything in it,** through the Management API
  as in Settings (`toFolders` in `adapters/schema-files.ts`, `moveFolderFiles` in `file-moves.ts`). The
  folder left empty goes from the disk. Where a file of that name is there, the move is refused.
- **Imports follow** in `components/`, `schema/` and `content/`.
- **A deleted type's template stays,** for whoever wrote it to delete or keep.

An earlier release could leave a type in the database with no file, under an alias no file can
have. It can be deleted, or given another alias, which writes its file. Until then it is
left out when every file is rewritten, and the log says so.

It could also leave one with no file though its alias can name one. Such a type stays as it is, and is
given its file when it is next saved and published. `crombolo upgrade check` names it, and `--fix` writes
the file where the site's other files are what the database has (story 1285, `types-given-files.ts`). A
file that is broken stops the site starting; while it runs, other types are saved and published beside
it (`workspaces.md`, "A type that was broken before").

A site with no `schema/` directory keeps its definitions in the database alone.

- Writing is enabled in development. In production the definitions are read only
  and the editor says the type is kept with the site's code, unless
  `CROMBOLO_SCHEMA_WRITABLE=true`.
- A save validates the whole schema set before it is kept, so a change that would
  break another file is refused in the UI with the same messages boot would give
  (step 3 above). Data types are checked the same way.
- As built: content types, data types and languages are all written by
  their editors (story `021`). A data type saved in the backoffice gets an alias
  derived from its name, once, with `dataType` before a word it can't be, so *Class* is
  `dataTypeClass`; a built-in gets a file only when it is changed
  from its shipped definition. A folder action or a move moves the files
  (stories 500, 1008).

## The version is Main's

Story 927. A site's own deploy sets its version, in `schema/schema.ts`: there, the files win. Anywhere else a `schema.ts` comes from, its
version is ignored: a workspace, a checkout pushed to one, a linked copy, an upload in Settings, `crombolo types edit`. Every publish or save of a
definition raises Main's version as the change needs, so any copy taken before it says an older one.

- **A publish raises the version Main has** in the publish's own transaction, whatever the workspace's `schema.ts` says. In a release, each workspace
  raises it from where the one before left it.
- **A `schema.ts` at another version alone is no change:** it isn't listed, asked about, sent for approval or kept as a change, in a workspace or in Main's history.
  Its URLs and environments merge as any setting does, and a different version beside them is neither a change nor a conflict.
- **A later version set on purpose** in a checkout pushed to a workspace isn't taken, and the push says so. Raise it in the site's own files, with a deploy.
- **A server on files a deployment has replaced** publishes nothing, as its files would undo what a newer one wrote: it says that the site is being updated. A workspace scheduled for
  then is published once the server is up to date.

`atVersionOf` (`packages/core/src/settings-version.ts`) puts a `schema.ts` at another's version, leaving every other line. `WorkspaceFileRepository` keeps
a workspace's copy at the version it began from; `packages/server/src/mains-version.ts` reads one that comes from elsewhere at Main's, and writes each raise.

### Raised by a server

On several servers one takes a publish and the rest hear of it (story 1066). They take the new version up as they run: a field published on one is
shown by all of them within seconds. A deployment is the opposite case, as its version waits for the files that come with it. The two are told apart by who raised the version:

- **A server that raises it as it runs** says so beside the `schema_state` row, in the same transaction, with its own release (`Crombolo.SchemaRaised:<id>` in `key_value`).
  It does for a publish, a save in Main, an import, its revert, and files uploaded or taken in from Settings.
- **A deployment says nothing:** a start whose files are newer, `crombolo types sync` and `crombolo upgrade`. A start whose files differ from the database in their version alone is the exception, as they
  bring nothing new: a type saved in Main raises its file's version, and the database's follows at the next start. Such a save keeps the hash of the files, their new version in it, beside the
  database's older one, and `newerByVersionAlone` (`packages/schema/src/version-alone.ts`) knows it by that (story 1229).
- **The server that raises it** is at the new version once that has committed, as every other request finds it; what the publish itself runs is there before (`movesOn`, story 1260).
- **A server goes on over each version raised so,** in turn, and stops at the first that wasn't (`followRaised`, `packages/data/src/schema-state.ts`). From there `since` holds, the field is pending and the server is
  behind, until it is deployed again. `whyBehind`, beside it, tells the two apart for whatever says so (story 1109). It stops as well at one raised by a release later than its own, which may hold what it can't read.
- **What it raised itself while it looked** is not taken for another's (`stillBehind`, `packages/server/src/still-behind.ts`, story 1297).

**What it does then** (`packages/server/src/schema-follow.ts`):

- **It reads by the new version.** Each build of the pages asks first, in the snapshot it reads them from, so no page made after the publish is built without the field. What was built before is dropped,
  and a page's ETag names the version it was read by, so a copy in front of the site is never confirmed as current.
- **Its own files are brought to Main's,** where its disk isn't the one the publish wrote. The texts come from the database's list of the site's files; nothing is read from the disk into the database.
  Only definitions are brought. A template published with them reaches another disk as templates always do, with a deploy.
- **A file changed by hand is left alone.** One that was never Main's stops the lot: the server shows the new fields and takes content, but no type can be changed from it, and the refusal and
  the log name the file. In a workspace they can be, as nothing of it is written there. So too where it may not write its files. Asked again at each poll.
- **A server started on files from before the publish** follows in the same way as it starts. Its older files are never put over the newer definitions.
- **A server with no `schema/`** has the database's definitions, so it starts at the database's version, and follows from there.

Versions raised before 0.117.0 say nothing of who raised them, so they count as deployed.

## Exported and imported from Settings

Story `342`. Settings → Developers → **Schema** is for an administrator moving
definitions between sites without the command line
(`packages/server/src/schema-transfer.ts`).

- **Export** downloads every definition under `schema/` as `schema.zip`, which unpacks
  to a `schema` folder: `schema.ts`, the languages, member types and user groups. A
  webhook is the environment's own (story 708), so neither the export nor an import
  carries one. Page, block, media and data types, compositions, forms and approval
  workflows are kept in `components/`, which is code, so they stay out, as does
  `migrations/`.
- **Import** takes that zip, or `schema.ts` or `languages.ts` alone. Only files in the
  folder's own layout are taken, and the set laid over the site's must load and
  validate, or the upload is refused with the problems.
- **Nothing applies on upload.** The files that differ are kept in `key_value`
  (`crombolo:schema-import`), checked as a deploy would check them, and their
  findings go to the change report as source `import`. The Upgrades and imports dashboard shows
  them with the files, and an administrator applies or discards them there. A new
  upload replaces the one waiting.
- **Applying** checks again, since the site may have moved on, and runs the same sync as
  `schema-import` on a copy of the site's files, under the schema lock. The schema version is
  raised as far as the change needs, as the back office raises it for a type it
  saves; an uploaded `schema.ts` brings its `urls`, never its version. If the
  sync takes them, the files are written once the database has them (story 1097); if it
  refuses, nothing is changed.
- **Main takes it** also where it takes changes only from a workspace (story 906), as each
  thing an import can bring is changed in Main by hand. Where a workflow covers types, one that
  brings a member type asks the administrator for a reason; any other is of no covered kind.
- **Where the schema changes only with a deploy** (`schemaWritable` false), export
  still works and import is refused.
- Every upload, approval and discard is audited, with the files.

The screen replaces Umbraco's Models Builder dashboard. A template takes its
TypeScript types from its type's own file; the Management API's models-builder
endpoints still answer.

## A hosted site's schema and the checkout

Story `374`. A hosted site whose schema is in its code can still have a type changed
in its back office, or by an agent, and then the next deploy of the code would
undo it, or refuse to remove a type with content. The command line keeps the two
together, through the remote protocol's `schema-files` and `schema-edit`
([remote-protocol](remote-protocol.md)), signed in to the site as the person is
(`packages/cli/src/support/hosted-schema.ts`).

- **`--profile <name>`** (story 1256) changes a member type or a workflow on the hosted site alone, and
  nothing here: `types new`, `update`, `rename`, `remove`, `property …` and `tab …`, and `workflows new`,
  `update`, `remove` and `stage …`, with `list`, `show` and `workflows check` to read them. It needs no
  folder of the site's, and an administrator. Any other type is refused: it goes in a workspace, or with
  `--to`. Only the flag names the site; `CROMBOLO_PROFILE` never moves these commands.
- **A field that members have filled in** (story 1256) is removed only with `--accept <id>`, here, with
  `--to` and with `--profile`. The refusal names the type, the field and how many members have an answer,
  and the id holds the count, so more by then is refused again. The values are kept until `types purge`.
- **`types check --against <profile>`** lists each definition only in the files,
  only on the site, or different, and a version that differs. It changes neither,
  and exits 20 when they differ, so CI can fail on it.
- **`types export --from <profile>`** mirrors the site's definitions into `schema/`:
  it lists what it adds, changes and removes, and the version, then asks unless
  `--yes`. Files outside the layout, such as `migrations/`, are left alone. They are
  not applied here: `types sync` does that.
- **The type commands take `--to <profile>`** (`types new`, `update`, `rename`,
  `remove`, and the `property` and `tab` commands), with `--env` for the site's
  environment. In order:
  1. the site's copy of each file the change touches is read, and the command is
     refused, changing nothing, where it differs from the files before the change:
     someone changed it there. `--force` sends it anyway;
  2. the site checks the change without applying it, so a refusal there, such as a
     type that still has items, comes before any file here is written;
  3. the files are written and applied to this folder's database, as without
     `--to` (`--no-apply` still leaves this database alone);
  4. the site applies it at once, as a type saved in its back office would be. Its
     version is written to `schema.ts` when it is later than the files', so the
     files are never older than the site and the next deploy is not skipped as an
     older schema.
- **What `--to` still changes (story `1119`):** member types. The site refuses a page, media, element or data type, as Main there takes changes only from a workspace, and nothing here is
  written: change it here and deploy it. With `--all` the site's other set-up files go too. Where a site allows it, a type can go as a change instead: made here with `--workspace`, sent with
  `crombolo workspace push <workspace> --to <site> --editable`, and published there with `crombolo workspace publish`, which writes its files on that site. The site has to take changes
  (`CROMBOLO_REMOTE_ACCESS` `content` or `all`), and who sends it needs "Install code on this site", which even an administrator has only from a group.
  - Without that permission nothing is sent, and the refusal names it.
  - Nothing is sent either where a workspace of that name is open there; rename yours (`crombolo workspace rename`) and send it again.
  - Another type of that alias there is a conflict when it is published.
  - A workflow there that covers types has to approve it first.
- **Several types with a problem each are changed one after the other** (story `954`): a change is
  refused while the definitions have any problem, also one it didn't make, unless it is given
  `--no-apply`. Then only a problem it adds refuses it, and the last change, without the flag, applies them all.
- **With `--workspace`** a type is changed in the workspace's copy, in production too: publishing raises
  the version, so none is asked for. Where types change only with a deploy (`schemaWritable` false) it is
  refused, as in the back office: published, they would be ahead of the files every server reads.
- **When the site refuses at the last step,** the files stay changed and the
  command says so, with `types export --from` as the way back. Files and a site
  can't change together atomically; the order keeps the files, which are the
  source, at least as new as the site.
- **`--all`** sends every definition that differs, removals too, so the site
  matches the files. Nothing says which side changed a definition, so it lists
  what on the site it replaces or removes and asks unless `--yes`.
- **A change to anything besides definitions is refused with `--to`:** a rename
  with `--everywhere` that rewrites views or content files names them, since those
  reach the site only with a deploy. A rename that only definitions name goes
  through. A new type's view reaches the site with the next deploy.
- **Signing in:** the site's own sign-in for the profile (`crombolo login
  --profile <name>`). `CROMBOLO_TOKEN` names one site, and this folder's site is
  checked against it too, so it does not suit a command that acts on both.

## Consequences for the rest of the system

- **The content-type repository becomes a cache writer.** `ContentTypeRepository.save`
  still exists; it is called by the sync, not by the API. The
  `document-type` API endpoints read from the cache and write to files.
- **User schema migrations are file diffs, plus migrations when data must
  move.** Renaming a property alias, changing a data type, removing a tab — all
  reviewable in git, and subject to the same expand/contract rules as the
  framework's own migrations. A change that needs values moved or computed is
  accompanied by a value migration in `schema/migrations/`, written once and run
  in every environment (`packaging-and-upgrades.md`). Removing a property
  leaves its stored values in place until a cleanup job runs, so it can be
  reverted.
- **TypeScript types fall out for free.** The files are already the definition, so
  a template is typed from its type's own file, `PageProps<typeof homePage>` (see
  "Typed pages" in `rendering.md`). This replaces the ModelsBuilder idea from
  `features.md`.

## Schema as code

Document, media and member types, data types, languages and the rest of a site's
set-up are files: `schema/schema.ts` holds the version; `components/content-types/` the
page types, block types and compositions beside their templates; `components/data-types/`,
`components/media-types/` the media types; `schema/member-types/` the member types, which
are the site's settings (story 540); `schema/languages.ts`
the cultures. Boot
syncs them into the database under a distributed lock, version-gated:

- **development** — the files are watched and re-synced on change; saving a content type in the
  backoffice edits its file; removing a property retires it and its values
  survive; removing a type with content refuses to boot.
- **production** — keys are derived from aliases, so no file needs one; a change needs a version
  bump (or a newer `CROMBOLO_SCHEMA_REVISION`), and the backoffice editor
  answers 409 pointing at the file. A node whose files are older than the
  database runs in compatibility mode: reads only, writes refused with 409.

```bash
bunx crombolo types new content-type article --at-root --workspace "My changes" --new   # the type and its template
bunx crombolo types new data-type pageBlocks --editor block-list --block feature \
  --workspace "My changes" --new
bunx crombolo types property add article summary --type textarea --mandatory \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo types check --static   # parse and validate, no database
bunx crombolo types check            # …and report what a sync would do
bunx crombolo types sync             # apply (a deploy step, or leave it to boot)
bunx crombolo types export           # database → files (adopting an existing site)
bunx crombolo types check --against production    # where a hosted site's definitions differ
bunx crombolo types export --from production      # a hosted site's definitions → the files
bunx crombolo types update memberProfile --name Profile --to production   # a member type: the files, then the site
bunx crombolo generate --delivery --out ../app/src/cms-types.ts   # the Delivery API's JSON, for an app
```

`types new` writes the type file, with no keys, and the template beside it, then
applies it. `--element` writes a block type instead, which has no URL, and no
template. `property add` adds one property to the file, keeping its comments, and
applies that.
