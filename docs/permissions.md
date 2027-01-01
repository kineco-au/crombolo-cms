# Permissions

What a user group grants, and what each change asks of the person making it. There is
one set: a change made directly and the same change published from a workspace ask the
same thing (story `650`). The rule for a publish is simple to say:

> A person may publish a workspace when they may work in it and could make every change
> in it directly.

A field with a permission of its own, and one every language shares, are the exception (story
`992`): each is asked about as it is saved, and not again at the publish. Somebody who may not
change such a field may publish a workspace in which somebody who may has changed it. Where a
second person must agree to a value, use a workflow ([`workflows.md`](workflows.md)).

## Areas

A group's areas are the places of the back office its people open. Each has one name
(story `663`): the group editor lists it on **Access**, the command line takes it
(`crombolo users groups sections`), and a group stores it.

| Area | Name | Section alias | What it opens |
| --- | --- | --- | --- |
| Site | `site` | `Umb.Section.Content` | The places below, under one menu. Each needs this too |
| Pages | `pages` | `Crombolo.Section.Pages` | The site's pages |
| Media | `media` | `Umb.Section.Media` | Images, documents and other files |
| Library | `library` | `Umb.Section.Library` | Shared pieces pages are built from: blocks, menus, promos, and blueprints |
| Translation | `translation` | `Umb.Section.Translation` | The dictionary and the languages |
| Code | `code` | `Crombolo.Section.Code` | Content, media and data types, forms, blueprints, templates, shared code, server actions, routes, middleware, stylesheets, scripts and workflows |
| Insights | `insights` | `Crombolo.Section.Insights` | The site's analytics: its most viewed pages, and what visitors search for |
| Members | `members` | `Umb.Section.Members` | The people who sign in to the site itself, and their member types |
| Custom tables | `tables` | `Crombolo.Section.Tables` | Rows kept by the site's own code and its extensions, such as orders or bookings, to read only |
| Releases | `releases` | `Crombolo.Section.Releases` | Workspaces that go live together, where workspaces are on: the tab, and who may make, publish and schedule them |
| Settings | `settings` | `Umb.Section.Settings` | Redirects, logs, webhooks, extensions and the site's other tools |
| Users | `users` | `Umb.Section.Users` | The people who use the back office, and their groups; see "Changing how someone signs in" |

`Umb.*` aliases are Umbraco's, and stay as its client knows them. The back office's own
Components tab (`Crombolo.Section.Types`) is no area of its own: whoever has Code has it.

### The Inbox

The Inbox (`Crombolo.Section.Approvals`) is no area either (story `854`). It is shown to whoever has *Site*, may read
form entries, or has a request for approval that involves them, whatever their group holds.

A *Request to publish* (story `1138`) is listed to the people in the groups told, and its answer to whoever asked.

A request for approval is listed only to an administrator and to whoever it involves: someone asked to decide it, someone who
decided it, who sent it, and who works in its workspace. That holds for the Inbox and its count, `crombolo inbox` and
`crombolo approvals`. Who may approve is the workflow's to say (`workflows.md`). `mayRead` in `workspace-requests.ts`
answers it, and `involves` whether there is any.

### Sensitive fields of a member type

*Members* opens and changes member types, while code is locked too, and never in a workspace. A field marked sensitive is
the *Sensitive data* group's (story `854`): nobody else may change it, unmark it or take it away, delete its type, or remove
a composition that brings it. They may move it, and change everything else.

- **Every way in asks the same:** the back office and the Management API (403), a type's file, the remote protocol, a revert,
  `crombolo types` and a CI job, which is in the groups its rule names. The check is where the type is written
  (`packages/data/src/sensitive-fields.ts`), and before a file is (`sensitive-in-files.ts`).
- **The site's own start is not asked:** definitions deployed with the site apply as they are.

### For trusted people only

Seven are marked *Trusted people only* on a group's *Access* tab, on or off, each with what someone with it can do (story `853`):

- **Settings:** they can hide the site from search engines, redirect visitors, and see who signed in and from where.
- **Code:** what they write runs on the server and can reach everything on it.
- **Form entries:** they can read names, email addresses and other personal details.
- **Members:** they can read members' personal details, and change or delete their accounts.
- **Custom tables:** they can read rows that may hold personal details.
- **Releases:** they can choose what goes live together, and when.
- **Users:** they can see everyone's email address, and reset their passwords.

The mark changes nothing about who may do what. `crombolo users groups sections` says the same, and `users groups permissions`
says it of form entries; `-o json` has `trustedOnly` for each, and the words as `trusted`. `crombolo remote trust add` and
`remote trust groups` say which of the seven a CI job's groups hold, and refuse none of them. The words are kept in
`SECTION_NAMES` in `@crombolo/core` and in `group-editor-words.js`, and `tests/trusted-people.test.ts` holds one to the other.

### What Settings reaches

Someone with *Settings* can:

- **hide the site from search engines**, change how its pages are shared, and redirect any address to another;
- **tell any address when content changes**, by adding a webhook;
- **turn an extension off**, and on again unless what it may do needs an administrator to grant it;
- **finish a content import** that is waiting for someone;
- **read the audit log:** who signed in, from where, and every change made;
- **fill a search index again**, and look in one for what they could open anyway: a member needs *Members*, and a page or
  media item its area, start folder and *Read* (story `994`);
- **make an extension in *Created*, and download one that holds only what they could open anyway.** With a page, media item or Library item in it that they
  may not open, it is not built, and the answer says how many there are. One with templates, styles, scripts or workflows needs *Code* too, and one with user groups *Users*. An
  administrator may download any.

*Settings* alone does not give:

- **installing or removing an extension**, changing its settings, or setting up e-mail: an administrator's;
- **changing a workflow**, which needs *Code* too;
- **managing users and groups**, which needs *Users* too.

### What Code reaches

What the Code permission lets a person write runs on the server, as the site, so give it to people you
would let deploy.

- **Server actions** (`components/actions/`) answer whoever posts a form, and **routes** (`components/routes/`,
  story `767`) answer at any address that is not Crombolo's own or another route's, to anyone unless the route says otherwise. A
  person with Code can add an address, change who may call one, and take its protections away: the back office
  asks before a save that does, and a publish says so, and neither is refused.
- **Middleware** (`components/middleware/`, story `770`) runs around every page and route its matcher
  selects, so it can read what a visitor sends, answer in place of the site, or turn everybody away. It runs only in the
  stages where `crombolo.config.ts` lists `componentMiddleware()`. Turning one off or on needs Code alone, and works
  while code is locked. A workspace runs its own around its site and preview, never the live site (story `771`).
- **What they run with** is all the server has: `site()`, the network, and the process's environment. Nothing confines them,
  as an extension is confined ([`extension-threat-model.md`](extension-threat-model.md)).
- **What drew a page** (story `799`): where `CROMBOLO_DEVELOPER_TOOLS` is on, whoever holds Code may see the components of a page they
  may read, with what each was given ([`rendering.md`](rendering.md#what-drew-a-page)). It shows nothing a template of theirs
  could not print, and values named as secrets are withheld. *Edit*, *Data* and *Head* in Page tools need no Code, only the page
  ([`rendering.md`](rendering.md#page-tools)).

What holds it back is the site's: `CROMBOLO_CODE=locked` lets nobody change code on that server, a workflow
covering *Types and code* has every such change approved, and a site that takes changes only from a workspace takes
these so too. The config, its jobs and the middleware written in it stay out of the back office's reach.

## Levels

Pages, the Library, media and form entries are given by level on **Permissions**; a
level is a named set of the permissions below, each adding to the one before. A group's
permissions that match no level read back as *Custom*.

| Kind | None | See | Edit | Edit and publish | Full control |
| --- | --- | --- | --- | --- | --- |
| Pages | nothing | `pages:read` | and create, update, move, copy, sort, protected values | and publish, unpublish, roll back | and delete, restore, who may see it, hostnames, permissions |
| Library | nothing | `library:read` | and create, update, move, copy | and publish, unpublish, roll back | and delete |
| Media | nothing | `media:read` | *Upload and edit*: `media:update` | | |
| Form entries | nothing | `form-entries:read` | *See sensitive answers*: and `form-entries:sensitive` | *Approve, reject and delete*: and `form-entries:manage` | |

Form entries are a switch on **Access**, with the two below it as tick boxes, the second only with the first.
Approving, rejecting, deleting and adding entries needs their sensitive answers seen (story `854`): a group holding
`form-entries:manage` without `form-entries:sensitive` reads them only, and is not saved so. Someone whose groups hold
one each has both. *See personal details* (`tables:personal`) is a toggle beside Custom tables. Pages and the Library may be
given a different level below a place, on **Exceptions**.

### Publishing without writing

Publish puts live what was last saved. It writes nothing, so somebody with Publish and not Update or Create reviews and
publishes what others wrote (story `993`): one page, or one with those below it, now or at a time. *Save and publish* writes
too, so it asks for Update as well, and making a page and publishing it at once asks for Create as well. The same goes for
Library items, in Main and in a workspace, from the back office, the Management API, an extension or an agent. In the back office such a person has *Publish* where others have *Save and publish*.

## Permissions

Each by the plain name the command line takes (`crombolo users groups permissions`),
the verb a group stores, and what it allows.

| Name | Verb | Allows |
| --- | --- | --- |
| `pages:read` | `Umb.Document.Read` | See pages |
| `pages:create` | `Umb.Document.Create` | Create pages, and move one into a page |
| `pages:update` | `Umb.Document.Update` | Change pages |
| `pages:delete` | `Umb.Document.Delete` | Delete pages, and empty the recycle bin |
| `pages:publish` | `Umb.Document.Publish` | Publish pages as they were last saved |
| `pages:unpublish` | `Umb.Document.Unpublish` | Unpublish pages |
| `pages:move` | `Umb.Document.Move` | Move pages, and restore them from the recycle bin |
| `pages:duplicate` | `Umb.Document.Duplicate` | Copy pages |
| `pages:sort` | `Umb.Document.Sort` | Change the order of pages |
| `pages:rollback` | `Umb.Document.Rollback` | Put back a page's earlier version |
| `pages:permissions` | `Umb.Document.Permissions` | Set who may do what on a page |
| `pages:culture-and-hostnames` | `Umb.Document.CultureAndHostnames` | Set a page's languages and hostnames |
| `pages:public-access` | `Umb.Document.PublicAccess` | Restrict a page to members |
| `pages:property-value-write` | `Umb.Document.PropertyValue.Write` | Change a page's protected values |
| `pages:recycle-bin-restore` | `Umb.DocumentRecycleBin.Restore` | Restore pages from the recycle bin |
| `library:read` | `Umb.Element.Read` | See Library items |
| `library:create` | `Umb.Element.Create` | Create Library items and folders |
| `library:update` | `Umb.Element.Update` | Change Library items, rename folders, reorder |
| `library:delete` | `Umb.Element.Delete` | Delete Library items and folders |
| `library:move` | `Umb.Element.Move` | Move Library items and folders |
| `library:duplicate` | `Umb.Element.Duplicate` | Copy Library items |
| `library:publish` | `Umb.Element.Publish` | Publish Library items as they were last saved |
| `library:unpublish` | `Umb.Element.Unpublish` | Unpublish Library items |
| `library:rollback` | `Umb.Element.Rollback` | Put back a Library item's earlier version |
| `media:read` | `Crombolo.Media.Read` | See media |
| `media:update` | `Crombolo.Media.Update` | Add, change, move and remove media |
| `form-entries:read` | `Crombolo.FormEntry.Read` | Read form entries |
| `form-entries:manage` | `Crombolo.FormEntry.Manage` | Approve, reject and delete form entries; needs `form-entries:sensitive` |
| `form-entries:sensitive` | `Crombolo.FormEntry.Sensitive` | See the answers a form marks sensitive |
| `tables:personal` | `Crombolo.Tables.Personal` | See personal details in custom tables: the columns the site's `anonymise` rules name |
| `remote:pull` | `Crombolo.Remote.Pull` | Pull a site's content |
| `remote:push` | `Crombolo.Remote.Push` | Push a site |
| `remote:push-protected` | `Crombolo.Remote.PushProtected` | Push to a protected environment |
| `remote:apply-types` | `Crombolo.Remote.ApplyTypes` | Change a site's definitions, views, styles or code from a bundle or push |
| `remote:install-code` | `Crombolo.Remote.InstallCode` | Install the code a bundle carries |
| `remote:apply-changes` | `Crombolo.Remote.ApplyChanges` | Apply a change from another copy of the site: stage it, apply it, send it back, open it to work in |
| `remote:import-members` | `Crombolo.Remote.ImportMembers` | Import members from a members file |
| `tokens:create` | `Crombolo.Tokens.Create` | Create tokens that let scripts run commands as you |

The `remote:` and `tokens:` permissions are given on the group editor's **Data
Transfer**, which only an administrator sees: *Pull and push* (pull, push, protected
push), *Types and code* (apply types, install code, apply changes), *Members* (import
members) and *Command line* (tokens).

### An administrator's

An administrator holds every area and every permission, but two: `remote:install-code`
and `tokens:create`, which they hold only while a group of theirs names them, so
installing code or making a token is always a choice somebody made.

A site's own code (`site/`: its config, packages and server code) is changed by an
administrator, with that permission or without, or by whoever holds
`remote:install-code` (story `1220`). It is asked where a file is put into a workspace,
where the workspace or an import's change is published, and where a published change is
undone, beside what each of those asks anyway. Before 0.118.0 a workspace and an undo
asked for an administrator.

A few things are an administrator's alone, whatever a group holds: the site's
`schema/schema.ts`, user groups declared in `schema/user-groups/`, and the rows of the
site's own tables outside a staged change. A CI job is never an administrator: its trust
rule may not name Administrators (story `655`).

### Changing how someone signs in

*Users* alone lets a person see the people who use the back office, change their name, photo and
language, and disable, enable, unlock and remove them. Changing how someone signs in would let them
sign in as that person, so it needs everything that person has (story `857`):

- **What it covers:** setting or resetting their password, changing their e-mail address or user name,
  resetting their two-factor, and sending their invitation again. From the command line, also making a
  user with a password, and inviting one, as the link is printed for whoever runs it (story `166`).
- **What is compared:** what their groups give them, against what yours give you: areas, permissions,
  languages, start nodes, page exceptions and protected fields, and also the groups they may add people
  to, the workflow stages they approve and whether they see sensitive data. What can't be compared
  counts as something you lack.
- **Who else may:** an administrator, and a client named in `users.managedBy`. Only an administrator
  changes another administrator.
- **Asking with less:** a token, or *View as*, is held to what it has, not to what the person behind it
  has. A CI job may do none of it, make no user, and neither see nor change what a group may do on a
  page or an API client.

It is the same in the back office, which does not offer what would be refused, in the Management API,
from the command line and on a live site changed from another copy. Importing a users file, and undoing
an import, are an administrator's alone. A refused attempt is in the audit log as `SignInChangeRefused`.

A person who has forgotten their password uses *Forgot password*, and only they get the link. On a site
that sends no e-mail, an administrator resets it.

The comparison is `coversAccess` in `packages/server/src/access-compared.ts`.

### On one page

A group may be given other permissions on a page (story `166` from the command line): they are the whole
of what it may do there and on the pages below, in place of what it may do elsewhere. A page below with
its own keeps them. Someone in several groups may do what any of them allows. Only an administrator
sets them, on the group's screen or with `crombolo users groups access`.

### API clients

Only an administrator lists, makes or removes an API client, or gives it a new secret: in Settings, or
with `crombolo api-client` (story `166`). A client may do what its account's groups allow.

### A CI job's

A CI job acts as its trust rule (story `160`): the rule's remote permissions, and the
areas, start places, languages and other permissions of the user groups it names
(story `655`), as a person in exactly those groups has. A remote permission comes from
the rule alone. A rule naming no group may change nothing a change carries, so a job
that applies changes is given a group of its own (`crombolo remote trust groups`);
`crombolo upgrade check` names each rule that may apply changes and names none.

### Deprecated

| Name | Verb | Since | Goes in |
| --- | --- | --- | --- |
| `workspaces:publish` | `Crombolo.Workspace.Publish` | story `650` | 1.0, story `619` |

Until 0.111.0 it was `workspaces:merge`, `Crombolo.Workspace.Merge` (story `794`). A group, a
service account or a profile naming that is read as naming this one.

Nothing checks it: who may publish a workspace is said below. A group naming it is still
read, and `crombolo upgrade check` names each such group; story `619` takes it out of
every group and refuses anything naming it afterwards. The group editor and
`crombolo users groups permissions` do not list it.

## Names from before 0.105

Story `663` gave every area and permission one name. The names from before are read with
the meaning they had, wherever a name arrives: a group file, the command line, an API
client saving a group, a change or a bundle carrying a group file, a trust rule, and an
extension's section or its manifest's conditions. Nothing writes them, and 1.0 refuses
them (story `619`).

| Before | Now |
| --- | --- |
| `content` (the area) | `site` |
| `structure`, `Crombolo.Section.Structure` | nothing since story `854`, below |
| `components`, `Crombolo.Section.Components` | `code`, `Crombolo.Section.Code` |
| `workflow`, `Crombolo.Section.Workflow` | nothing since story `854`, below |
| `content:read` … `content:recycle-bin-restore` | `pages:read` … `pages:recycle-bin-restore` |
| `form-entries:view` | `form-entries:read` |
| `remote:apply-structure`, `Crombolo.Remote.ApplyStructure`, `--may apply-structure` | `remote:apply-types`, `Crombolo.Remote.ApplyTypes`, `--may apply-types` |
| `Crombolo.CliTokens.Create` | `Crombolo.Tokens.Create` (`tokens:create`, as before) |

- **The one table of them** is `packages/core/src/renamed-names.ts`; every reader goes
  through it, and `tests/area-names.test.ts` fails when an old name is written anywhere else.
- **Migration 140** rewrites every group's areas and verbs, and every CI rule's verbs.
- **`crombolo upgrade check`** names each group file and extension still using one, and
  `--fix` rewrites the group files. An extension is its author's to change.
- **A site's definitions keep their version:** a group file is hashed by the names it had
  before as well, so renaming them is not a change to the definitions.
- **A server on a release before 0.105 does not know the new names.** Beside an upgraded
  database it serves the site as before, and in its back office anyone who is not an
  administrator is without Site, the places under it and Code,
  until it is upgraded too. The migration only rewrites rows, so it is not a contract and
  `crombolo upgrade` does not hold such a server.

Story `855` renamed Data in 0.114, read and refused the same way:

| Before | Now |
| --- | --- |
| `data`, `Crombolo.Section.Data` | `tables`, `Crombolo.Section.Tables` |
| `data:sensitive`, `Crombolo.Data.Sensitive` | `tables:personal`, `Crombolo.Tables.Personal` |
| `section/data`, `live/section/data` in the back office's address | `section/tables`, `live/section/tables` |
| *Hidden columns shown* in the audit log | *Personal details shown*; a search for either finds both |

- **Migration 173** writes the new names beside the old, so a server on 0.113 beside this one still finds its own. A group
  saved again holds only the new, and in that server's back office is without Data until it is upgraded too.
- **A site on a release before 0.114 does not know the new names,** so it refuses a change or a push carrying a group file
  that gives them. Upgrade it first, or leave the file with the names from before, which this release reads.

Story `854` took two areas away in 0.114. They are read wherever a name arrives, dropped, and said; never read as another:

| Before | Now |
| --- | --- |
| `types`, `structure`, their section aliases | Dropped. Types and forms are *Code*'s, member types *Members*' |
| `approvals`, `workflow`, their section aliases | Dropped. A request is shown to whoever it involves |
| `form-entries:manage` without `form-entries:sensitive` | Read as reading only |

- **No group is given anything in their place.** `crombolo upgrade check` and `crombolo upgrade` name each group that loses
  something, and what (`groupsLosing`), and so does the log of a server that upgrades itself.
- **There is no migration.** The rows stay as they were stored, for a server on 0.113 beside this one, and are dropped as
  they are read here. A group saved again no longer has them.
- **A group file** naming one is read without it. `crombolo upgrade check --fix` takes it out and raises the version of the
  definitions.
- **An extension** whose screen or section asks for *Types and forms* is shown to those with *Code*, and one asking for
  *Approvals* to those who see the Inbox.

## The languages someone works in

A group may allow only some languages. Someone in it is held to them on pages and Library items
alike, in the back office, the Management API, the command line, the site's own code acting for them and
the publish of a workspace (story `887`, `packages/content/src/own-languages.ts`).

- **Publishing, taking down, bringing back and scheduling** reach every language the item has where
  none is named, so they are refused for someone without all of those, saying to name one. With
  several pages, or those below one, each is asked before any is changed.
- **A mandatory language taken down takes the others with it,** so that is refused too where one of
  the others is live and not theirs; at a set time, where the item has one that is not theirs.
- **A save** may send every language: those they may not edit have to be as they were, and are kept
  as they are. Blocks are compared as the editor is given them, however they are stored.
- **A field every language shares** is shared whatever language a save gives it, and one that varies,
  sent with no language, is a write to each language the save does not name.
- **An item the same in every language** has none to name, and is as for anyone.
- **Moving, copying, sorting, deleting and restoring** act on the whole item and ask no language.
- **Restoring a page** asks *Create* on the page it goes under, where it was as well as where a place is chosen (story `1151`, decided 2026-12-31): a permission set on that page is asked, so *Move* alone does not put a page back beneath it.

## Who may publish a workspace

- **Whoever may work in it:** its owner, a person it is shared with, or someone in a
  group it is shared with. An administrator may publish any. An editor it is only shown
  to may not.
- **A staged change** from another copy of the site needs *Apply changes from another
  copy of the site* as well, to apply it, send it back or open it to work in.
- **Each change it holds still needs its own permission,** as the table below says; a
  publish with any change the person could not make is refused whole, naming each one.
  Protected fields and those every language shares were asked about as they were saved (story `992`).
- **Applying a change in one step** (`PUT changes`, on the remote or the Management API)
  asks the same of whoever applies it, CI included (story `655`): Apply changes lets the
  change in, and each change in it needs what publishing it would.
- **Someone who may not** asks the groups that may, with *Request to publish* (story `1138`, [workspaces](workspaces.md#request-to-publish-story-1138)). It is shared with each group asked from then on, so its people may work in it as any member may, with their own rights to what it holds.
- **From a page in Main** whoever may update it may make the change that takes it down or brings it back, to be asked for (story `1211`). Publishing that change needs *Unpublish* or *Publish*, as before.
- Each workspace answers `mayPublish` for the person asking; the back office's Publish
  button and the publish preview follow it, and the preview lists the same refusals a
  publish would (`refusals`).

### A change with no workspace (story 1148)

- **Whoever made it,** an administrator, and **anyone who may do everything it does** may see it, publish it, give it a time or take that off, send it, discard it and edit it in a workspace. That is the right to publish each item it
  holds, as it stands when they act (`mayAct`, `packages/server/src/workspaces.ts`). One from another site needs *Apply changes* as well.
- **A workflow** is asked as for whoever made it.
- **Requested** (story `1138`), it may also be opened by the people told, while the request waits. It is shared with nobody.
- **Anyone else who may open an item it changes** is told whose it is, what it does to that item, and its time if it has one. They aren't told its name or what else it holds.
- **One that restores something** (story `1151`) reaches Main with the right to restore and no right to publish, and no workflow is asked, as nothing goes live by it: *Move pages* over the whole tree for a page, *Move* for a Library item or folder, *Update* for media, each with the start folder at the top
  that the recycle bin asks. A permission set on the page itself isn't asked for the move. That holds only while the change has the one restore in it, no edit, no file, no time to publish a page and nothing else (`restoreHeld`, `@crombolo/content`). Publishing it asks the same again.
- **Made a workspace,** it has a workspace's rules: with more in it than the restore, a change that restores is asked what any change is.

### Undoing a change (story 833)

- **Whoever may publish everything in a change may undo it,** on the rights they hold now: each page,
  file and definition is asked as the table below says. Lacking one, they are refused and told which.
- **What undoing does is asked too:** a page the change made goes to the recycle bin, which needs Delete, or without it is unpublished and stays as a draft,
  which needs Unpublish, and
  one it moved needs Move at both places.
- **The undo is a change to publish** (story `1119`), an administrator's too, and publishing it asks what publishing any change asks. A page
  that comes back with the rule it had, whole, about who may see it doesn't ask for the right to set one; with another it does.
- **What no workspace holds,** such as a member type or a whole site brought over, is undone in Main at once, by an administrator only.
- **What was deleted from the recycle bin** goes back there as the undo is published, which asks for *Create* and *Delete* where it was.
- **An agent** needs its own grants as well as its person's.

[Changes](changes.md#who-may-revert-story-833) has the rest.

### A release (story 790)

- **Made, renamed, deleted, published, scheduled and unscheduled** by whoever has *Releases*, and by an
  administrator (story `856`). *Releases* also shows the tab. It gives no right to publish: see below. On a new site
  *Administrators* and *Editors* have it.
- **A workspace is added and taken out** by whoever may publish it, and by an administrator.
- **Publishing, scheduling and unscheduling** need the right to publish every workspace in it as well. An administrator
  may always unschedule. One scheduled goes live at its time whatever its scheduler's *Releases* since.
- **A CI job** needs a group with *Releases* to make or publish one, and may schedule none. **An extension** reaches no
  release, as itself or for someone.
- **Settling a conflict** writes into the workspace whose value is not taken: it needs the right to change
  that workspace, and what making that change there needs.

## Where an item is, in a workspace

A start folder and a page's own permissions are asked of where an item is (`nodePlaces`, `packages/data/src/node-places.ts`;
story 890). For a request in a workspace:

- **To open it,** where the workspace has it: its own copy before Main's, and with its waiting moves followed, of the item and of
  what is above it. One moved out of someone's folder there is closed to them there, and one moved in opens.
- **To change it,** where Main has it as well. Moving something into someone's folder doesn't make it theirs to change.
- **With all beneath it,** the same of each page the workspace has there.
- **In a workspace that is not theirs,** and for something only a workspace has, asked for from Main: *not found*.

`authorize` asks it of every operation on pages, media, Library items and blueprints (`NodeLookup.inWorkspace`). The operations
that write ask it again, which is what holds the command line and MCP.

### What reading an item by its id asks

Story 989. Every route that takes an item's id, or a version's, asks what opening the item in the back office asks: its area
(*Site* and *Pages* for a page, *Library* for a Library item or blueprint, *Media* for media), the person's start folder, and
*Read* where the item stands. This holds for the Management API, the back office's own routes and the remote protocol, so for
the command line with `--profile` and MCP. No command was added for it.

- **The publishing request asks it first** (story `1019`): of the page, of each in a list, and of the page a new one is to go under, in the place that is asked in. Only then does it say what a permission, a workflow or another workspace refuses.
- **One that may not be read is answered as one that isn't there,** with the same status and the same words. Under the Management
  API's contract that is 403 for someone with only part of the tree, as in "How an id is read". A list leaves it out.
- **An id is read as the kind asked for:** a page's id given where a Library item's is expected is not found.
- **Changing by a version's number** asks for the change: *Keep this version* asks *Update*, and restoring an item from the recycle
  bin to a chosen place asks *Create* there. Making a blueprint from a page asks *Read* on the page.
- **A blueprint** outside someone's start folder for blueprints is neither offered for a new page nor read for one. A group given
  no folder for blueprints still starts pages from any.
- **What can't be named is counted:** clearing the times of a page and those below is refused with how many pages are in the way, and
  emptying the recycle bin leaves what the person may not open in it, and says how many (`hidden`).
- **Deleting a page asks *Delete* of every page below it too** (story `1250`), as they go with it. That is so for moving it to the recycle bin and for deleting it, in Main and in a workspace, and is asked again of whoever publishes that workspace or
  undoes a change that made the page. Where one isn't theirs to delete, nothing goes and the refusal has a count and no names: *You may not delete 1 page below it, so nothing was deleted.*
  - One in the recycle bin is theirs to delete for good only where they may open and delete every page that went with it. *Empty*, and `crombolo recycle-bin empty`, leave the others and count them as staying.
- **A members-only page** is drawn from a visit's temporary store, or round a temporary order, only for a member who may see it, or for
  someone previewing who may read it.

`tests/ids-ask-what-opening-asks.test.ts` asks every route as somebody without the area, outside the start folder and without *Read*.
A new route that takes an id is walked there, or says in the test why not; otherwise the test fails.

### Copying a page with those below it

Story 990. A copy is a new page, and a permission set on the original doesn't hold on it. So *Duplicate* with the pages below asks *Read* and *Duplicate* of each,
and is refused if one lacks either, saying how many and not which. Nothing is copied. In a workspace the pages are those it has there, where it has them. The same holds for
`crombolo content copy --descendants`, its `--dry-run`, and MCP. The page alone is copied as before. Only pages are copied with what is below them. No command was added.

### Who may see a copy

Story 1010. A copy is for the people its original is for, whoever makes it, and publishing it asks nothing more. It is worked out in one place, as an item is made
(`packages/data/src/repositories/rule-of-copy.ts`):

- **A page with a members-only rule** gives its copy the same rule, wherever it goes. So does each page below it that has one.
- **A page that keeps to the rule of one above it** gives its copy that rule, unless the copy lands under one that lets in nobody else.
- **An open page** gives its copy none: the copy is for whoever may see where it goes.
- **In a workspace** it is the rule as the workspace has it. One the workspace moves out from under a rule keeps that rule on its copies, as the move may yet be dropped. The rule goes along when the
  copy is published or copied to another workspace, and needs no *Public access*, unless somebody changes it on the copy.
- **From the recycle bin,** the rule over where the page was counts.
- **A blueprint** keeps the rule of the page it was made from, and gives it to each page made from it. It is not shown on the blueprint and can't be changed there: make the blueprint again from an open page.
  A page it names as sign-in or no-access page can't be deleted before the blueprint is. It goes with the blueprint to another site. Whatever makes a page from a blueprint through the
  Management API sends the blueprint's key in `Crombolo-Blueprint` with `POST /document`, as the back office does; without it the page is open.
  A publishing request ([workspaces](workspaces.md), "One request for each publishing action") names it in its values instead, `blueprint: { id }`, which *Save as new workspace* and an extension's own button send by themselves
  (story `1135`). Either way, a page whose blueprint has been deleted meanwhile is refused.
- **Media** aren't copied by any screen or command. Code that does so through the repository keeps the item's rule, its own settings and who made it.

A copy goes to another site with its rule, and so does a page made for members and put in the bin by the same change (story 1077, [`changes.md`](changes.md)).

Opening a copy to more people is done on the copy, by somebody with *Public access*. No command was added.

### Going back to a version, and copying a change

Story 991. Both ask what saving the same thing would, and only of what differs: a field that stays as it is is never in the way.

- **Going back to a version,** and the plan of it, is refused where it would change a field the person may not (*Change a page's protected values*, or its own
  permission), naming each. Languages and fields every language shares are asked as before. The rest goes back without them: choose the fields in the
  history, or name them with `crombolo content rollback --property`.
- **Copying or moving a change to another workspace** is compared with the item as that workspace has it: the languages it changes, the fields every language shares, protected
  fields, and *Move*, *Delete*, *Publish*, *Unpublish* or *Public access* where the change is one of those. It is asked where the item is in Main and in that workspace.
  A page only the first workspace made asks *Create* where it goes, and the fields and languages it has, as making it does.

No command was added.

### Drafts and previews

Story 1003. A page's draft, its preview, a preview link, the Delivery API's preview with an editor's token, Page tools, sharing, analytics and the live
site's pages ask what opening the page asks, *Pages* included (`canReadDocumentAt`). E-mails about a page go only to people who may open it.

**One exception:** somebody without *Pages* may preview a page while it is in an open translation job shared with them or a group of theirs
([`translation.md`](translation.md), "Previewing a page you were sent"). The built-in *Translators* have no *Pages*. No command was added.

### How an id is read

Story 988. PostgreSQL reads an id in upper case, in braces, or with its dashes left out, as the same id.

- **Read once.** Every id the contract places in an address, a query or a body is put in the one form it is stored in before
  anybody's rights are asked (`withStoredIds`, `packages/api-management/src/stored-ids.ts`), so what is asked about is what is read.
  What is not an id is passed on as it came.
- **Without a place, refused.** An item that can't be found is *forbidden* (403) to someone with only part of that tree, or with
  permissions set on single pages, whether or not it exists. Someone given the whole tree is told it is *not found* (404).
- **In a list of ids,** one that can't be found is left out and the rest are answered.

### An id in use

Story 1007. Anything made with an id something else has is refused, *That id is already in use. Use another, or leave it out*, with 400
(409 for a user group, a webhook or a dictionary item in a workspace). Whoever asks gets the same words: they never say what holds
the id, nor whether that person may see it. The insert itself is what finds it (`refusingIdInUse`), and `refuseIdInUse` asks first
where no insert would fail, as a save writes over what is there (`packages/data/src/id-in-use.ts`).

- **What is in the recycle bin** holds its id until it is deleted for good.
- **A deleted type or data type** comes back when one of its kind is made with its id. Its id is refused for anything else while the type is kept.
- **In a workspace,** an id that Main or that workspace has is refused. One only another workspace has is free, in Main too: two that make
  the same item with one id have one item once both are published.
- **Taken in Main since by something of another kind,** the workspace's item can't be published, and the check before it says its id is in use.

### What a workspace holds, and who is shown it

Story 893:

- **A version a workspace saved** is there only for a request answered in that workspace, by someone who works in it or decides its
  request (`#mayReadEvent`, `DocumentRepository`). From Main, or another workspace, its number is *not found* to anyone, administrators
  included. What a publish writes is Main's own versions; the workspace's go as it is published or discarded.
- **Its changes** name everything in it to its members, and what was done to each. The values of an item, in the comparison, the
  conflicts and what publishing would do, are only for who may open the item there (`readsOf`, `packages/server/src/workspaces.ts`):
  its section, start folder and *Read* permission. For anyone else the item is marked `hidden` and carries none, and
  `GET /{key}/changes/diff` is refused. Administrators, and whoever decides its request, are given all of it.
- **What stops it being published** (story 1272) names the item to every member. Which field is empty or wrong, and why, is of its values, so
  only who may open the item there is told it. Anyone else reads `“Secret” isn’t ready to be published. Someone who may open it can see why.`
  (`blockersTold`, `packages/content/src/blockers-told.ts`). So it is with who may see the page, where that names a page Main no longer has; and an item the
  workspace doesn't hold is *a page you may not open*.
  A reason that is kept, as of a publish that failed at its time, is read by more than one person and says no more than that to any of them. It is the one
  place where somebody who may open the page reads the short sentence: checking the workspace gives them the rest.
- **Someone looking round** one shown to every editor is not told of an item they could not open both there and in Main, of any kind.
- **Files** are given to every member, but for people's details in a table's rows (story 855).
- **Settling a conflict** (story 902) needs what changing the item needs, both where the workspace has it and where Main does: the
  section, start folder and permission, the field's language, *shared fields* for one every language shares, and the property's own
  permission on a page (`mayNotChange`, `packages/server/src/workspaces.ts`). Only the fields
  answered have to be the person's to change: the others are still asked (story 907). It is the same for a conflict with
  a copy on another site, for the fields answered, and between two workspaces, for the one a value is written into.
- **A conflict between two workspaces,** in a release or beside a scheduled one, names an item the person may not open, marks it
  `hidden`, and gives neither value.
- **Taking a workspace away** is for administrators and members who may open all of it, there and in Main, people's details in a
  table's rows included (`closedIn`). Anyone else is refused before anything is read, with the names of up to five things
  they may not open. This holds for its export, a push or pull either way, what a linked pair agreed, and sending a staged one back.
- **What a recorded change says it touched** (story 1147) is judged as taking it is: a page, media item or Library item the reader
  may not open is left out, unless they may open it where it stands now. `pages` still counts them all (`hiddenInChange`). An undo they
  may not make names what they lack only of what they may open, and says that it holds something they may not.
- **Taking a recorded change, or the pages edited since a time,** is held to the same (story 908): *Pull* gives only what the person
  may open. Each item of a change is judged where it stands in Main now, and where the change found and left it, so a page moved
  or deleted since is no way round (`closedInChange`). One in the bin is judged by where it stood, where the change kept that.
  - *Since a time,* each is judged where it is now and where it was then (`closedSince`). One in the bin now is judged by where it was
    then alone, whether it was binned by itself or with what it was in, and in the change that made it or a later one.
  - *One that was in the bin,* then or before the change, is judged by what it had been in when it was binned, so taking it out of the
    bin into somebody's folder doesn't give it to them. The change that takes it out keeps that (`binnedFrom` in its place).
  - Where nothing says what it had been in, as in a change of before 0.117.0, only someone who may open the recycle bin is given it.
  - *Media, Library items and Library folders moved by hand* make no change, so the audit log says what each was moved from (story 1067). What is in a moved
    folder is judged by where the folder was. Where nothing says, as for a move made before 0.117.0 or a time the log no longer goes back to, only someone
    who may open all media, or the whole Library, is given it.

## What a person is told of

What someone may not open is not named to them where it is in use (stories 894 and 905), and is still counted, so nothing in use looks unused:

- **What uses a type being deleted:** *Something you may not open uses it*, with no count (story 972).
- **Used by,** for a page, media item or Library item, in Main and in a workspace: `total` counts all that uses it, and each one
  they may not open stands in the list as *An item you may not open*, after those they may. The same list is shown before
  something is deleted, and before a recycle bin is emptied.
- **The pages below one being deleted that are in use:** the same, as *A page you may not open*.
- **Unpublishing a page with those below it in a workspace** (story `1272`): each one they may not open is done like the rest, and stands in the answer as *A page you may not open*.
- **The relations of a type** (`relation/type/{id}`): each end they may not open is *An item you may not open*, and those with one come last.
- **A group's permissions on a page** (`crombolo users groups access`): the pages below that they may open, and how many more there are.
- **Where a form entry was sent from:** *A page you may not open*, in the entry and in the *Page* filter, which can still be chosen. A page
  is named to whoever reads the entries within their start folders, whether or not they have *Pages*.
- **What keeps a workspace from being discarded, a type's changes from being undone, or a type from being moved:** *Article is used by News and
  2 you may not open*. A page made in a workspace is named only to those who may use that workspace.
- **What a publish deletes or finds in the recycle bin** (story 913): what goes with a deletion is counted, and only the pages they may open
  are listed. Someone looking at a workspace they are not in reads *An item you may not open* for a deleted item itself.

The items sent for them carry an id of nothing (`packages/api-management/src/withheld.ts`), which `item/document` answers with the
same words. The commands say how many there are instead (`operations.md`, "What you may read").
Each is decided by `openableNodes` (`packages/server/src/openable.ts`).

Pickers and trees name what is in the start folders whatever a page's own permissions, as Umbraco's do.

**What was picked outside the start folders** (story 1274) is *A page you may not open*, or *An item you may not open* for media and the
Library, with a lock: in a picker, in the question when it is removed, in a block's label, and as a start folder or a page's permission on
the user and group screens. It can still be removed, and is kept as it was. What it is under, its address and its picture are not given
either. Something deleted for good is said the same way to somebody with start folders, and as *Not found* to everybody else, and something
in the recycle bin is outside every start folder. A link keeps the title it was saved with.

A picker set to ignore start folders shows the whole tree, so where a site has one, what is picked of its kind is named to everybody signed
in: pages for a page picker, media for a media picker, both for a link picker or the rich text editor. Turning the setting off ends that
(`packages/api-management/src/named-items.ts`).

## Each change, directly and at a publish

What a workspace holds, what changing it directly needs, and what publishing it needs: one
function per kind, used both ways (`mayChangeAt` and `mayChangeArea`,
`packages/api-management/src/authorization.ts`; a workspace's files by `areaOfFile`,
`packages/server/src/change-areas.ts`).

| What a workspace holds | Changed directly | At a publish |
| --- | --- | --- |
| Pages | Pages, the page permission at its place, start place, languages | The same |
| A field with a permission of its own, and one every language shares | Its own permission, or *Allow access to edit shared fields*, as it is saved, in Main or in the workspace | Not asked again (story `992`, `tests/publishes-what-was-saved.test.ts`) |
| Who may see a page | `pages:public-access` | The same |
| Media | Media, `media:update`, media start place, languages | The same |
| Library items | Library, `library:*`, Library start folder, languages | The same |
| Library and blueprint folders a staged change makes | Library, `library:create`, start folder | The same, where the folder is made |
| Blueprints | Code or Library, blueprint start place | The same |
| Types and data types | Code | The same |
| Member types | Members; a sensitive field the *Sensitive data* group too | Never in a workspace; the same in a staged change |
| Languages | Translation | The same |
| Dictionary | Translation | The same |
| Templates, shared code, server actions, routes, stylesheets, scripts | Code | The same (stories 723 and 769 for a workspace's actions and routes) |
| Middleware, and turning one off or on | Code | The same for its files; one off live may be turned on for the workspace alone, and a publish leaves it off (story 771) |
| Forms | Code | The same |
| Workflows | Settings and Code, in Main only (story 674) | Never in a workspace |
| Webhooks | Settings | The same |
| Settings: SEO, synonyms, extensions' settings, hand-made redirects | Settings | The same |
| Who may see media | Media | The same |
| The site's own table rows (`data/`) | An administrator | Apply changes in a staged change; otherwise an administrator |
| `site/` code, `schema/schema.ts`, user groups | An administrator | The same |

**Every page a workspace makes live needs Publish** (story 793), though nobody published it in the
workspace: one made there, a live one changed there, and one brought back. Someone who may only
update works there, and someone who may publish its pages publishes it. Refused, it names them: "You can’t
publish News or Events". A page that stays down needs Update alone.

**What others wrote needs Publish and not Create or Update** (story 1340), for the content of pages and Library items
alone: one they made, one they edited, and with Unpublish one they take down. Create or Update is still asked where
any version of it in the workspace is the person's own, or has no known writer, and where an import, another site or an
undo brought it. So nobody publishes what they wrote and couldn't save. Who may see a page, its languages, moves,
deletions, media, types and files ask what they did. In code: `writingAsked` and `othersWrote`
(`packages/server/src/written-by-others.ts`).

A workspace a workflow covers is not published: it is sent for approval
([workspaces](workspaces.md#sent-for-approval-story-664)).

## Sending a workspace for approval (story 665)

- **Anyone working in it may send it:** its owner, a member, someone in a group it is shared
  with. An editor it is only shown to may not, nor an administrator who is not in it.
- **The approval stands in for Publish** on each page a covering workflow approves: its
  publish needs no Publish of the sender. Its
  take-down needs no Unpublish where that workflow covers taking pages down (`unpublish`).
  Everything else is asked as at a publish: create, update, who may see it, move, sort,
  delete, its languages and the workspace's files. A page no workflow covers still needs
  Publish and Unpublish.
- **Checked as it is sent,** so a refusal comes before an approver's time is spent, and
  **again at the last approval**, as the sender: a permission lost while it waited sends it
  back, naming each change.
- **Inside a workspace, too:** bringing back or taking down a page a workflow
  covers needs Update rather than Publish or Unpublish of someone working in the workspace,
  since nothing goes live until its approvers decide; a take-down only where the workflow
  covers take-downs. A page no workflow covers still needs Publish and Unpublish, and in
  Main nothing changes. Languages are checked as before.
- **Rights taken away from an owner** (story 682): a change to a user, a group or a
  sign-in that would leave someone's open workspace with a refusal it did not have asks for
  a new owner who could make every change in all of them, and hands them over with it
  ([workspaces](workspaces.md#a-new-owner-when-rights-are-taken-away-story-682)). A change
  from sign-in sync or a directory is not asked; the last approval's check stands.
- In code: `mergeRefusals(…, { approved })` (`packages/server/src/workspaces.ts`), the
  pages and what is approved of each built by `approvedActs(workspaceCoverage(…))`
  (`workspace-requests.ts`), the same coverage that decides which workflows run. One page's
  is `workflowApproves` in the same file, by the same rule (`coveringPage`); both the
  Management API's early check (`NodeLookup.approvedHere`, `authorization.ts`) and the
  workspace's document operations (`approvedHere`, `packages/content/src/operations.ts`)
  ask it.

On the command line, `crombolo workspace publish` and its `--dry-run` are refused with the
same words, each change named.
