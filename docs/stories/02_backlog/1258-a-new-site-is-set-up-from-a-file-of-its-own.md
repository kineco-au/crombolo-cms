# 1258 — A new site is set up from a file of its own

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** L · **Release:** 0.118.0
**Depends on:** 1098, 1255, 1256

## Story

As an administrator starting a site, or someone who hosts one, I want to give it its languages, groups, member types and workflows once from one file, so that content brought afterwards has what it needs and never brings any of them itself.

## Context

**Decided by the maintainer, 2026-12-31:**

- "nothing site level should come over in the packages, only things which can be edited per workspace". An empty site is no exception.
- A named set-up step brings those things once, in this order: environments and languages, how addresses are built, user groups, member types, member groups, workflows. An administrator or a host does it, and it is refused once the site has been used.
- **Where it is defined:** a separate file written for the purpose, "explicitly not part of the package structure but could be included as a file within the package". An import, a push and a deploy never read it. Only the set-up step does.

Nothing is built. What follows is proposed, from reading the code.

## The file

**`site-setup.ts`, at the root of the site's folder,** beside `domains.ts`. (`<back office>/setup` is something else: it makes the first administrator.) It may have another name when it is given to the step.

It is one file in the form the rest of a site's set-up has (`502`): imports and exported calls, read and never run. So the step can take a file from elsewhere without running code, the editor checks it, and a comment is kept.

```ts
import { language, memberGroup, siteSetup, userGroup } from '@crombolo/crombolo/schema'

export const setup = siteSetup({ urls: { hideTopLevel: false }, environments: ['staging', 'production'] })

export const enUS = language({ iso: 'en-US', name: 'English (US)', default: true, mandatory: true })
export const deDE = language({ iso: 'de-DE', name: 'German', fallback: enUS })

export const legal = userGroup({
  name: 'Legal',
  sections: ['content', 'pages'],
  permissions: ['Umb.Document.Read'],
  languages: 'all',
})

export const trade = memberGroup({ name: 'Trade customers' })
```

| Holds | Form |
| --- | --- |
| Environments, how addresses are built | `siteSetup({ … })`, new: `siteSettings` without a `version`, which is the site's own |
| Languages, user groups, member types, workflows | the calls there are, several to a file |
| Member groups | `memberGroup({ name })`, new: nothing writes one to a file today. A rule on a page names a group by its name |

**Never:** hostnames, secrets, users, members, webhooks, e-mail settings, or where a user group starts and who is in it. A file with one is refused, naming it.

**Rows of the site's own tables** don't belong. They are data, in amounts a definition file isn't made for, and `D6` of `1222` decides them.

**What a definition needs that isn't in the file.** Both have to be settled before building:

- *A member type's field needs a data type.* A data type can be edited in a workspace, so it comes in a package, and that comes after the set-up. Proposed: the file may hold the data types its member types use, written out with them. The step makes one where the site lacks it and leaves it where it is there.
- *A workflow may name page types, and pages by key.* An unused site may have neither yet. Proposed: the workflow is taken and works for them once they arrive, and the step names what isn't there yet. **To check first:** whether a stored workflow may name a type the site lacks.

**In a package.** `site export` and `site build` carry the file as they find it, unread and hashed as any other file, outside every section the package has. An import, a push, a pull and a deploy say one line, "This package has a set-up file. It wasn't used.", and write it nowhere.

## The act

| | |
| --- | --- |
| `crombolo setup apply <file>` | Sets the site up from it. `<file>` may be a package that has one, opened with its passphrase where it is sealed |
| `crombolo setup status` | Whether the site counts as used, and why |
| `crombolo setup export [file]` | Writes the file from this site |

All three take `--profile`. `apply` takes `--dry-run` and `--only languages,member-types,…`, and asks before it goes ahead unless `--yes`.

- **What it does to what is there.** It adds, and sets what the file names. It takes away nothing, but for the language a new site starts with, where the file has others and nothing is written in it. Applied twice, the second changes nothing.
- **Parts.** `--only` takes the parts named. A part that needs another which neither the site nor the parts chosen have, a workflow whose approvers are missing say, is refused, naming it.
- **Shown first:** each thing added or changed, and for each user group what its members may do. The file may be somebody else's, and that is how it would give rights away.
- **All or nothing:** one transaction under the schema lock, the definition files after the commit as a publish writes them (`1098`). Each server takes it up with no restart.
- **Who:** an administrator signed in as themselves; never CI, an API client or a tool acting for a person. One entry in the audit log, with the parts.
- **Remote:** `GET environments/{id}/setup` (used or not, and why), `POST environments/{id}/setup` (`check=true` for a dry run, `only=`), `GET environments/{id}/setup/file`. The capability is `site-setup`.
- **A site where `schemaWritable` is false** has its definitions in its own code, and refuses. A host's call in its own process is as in `1256`.
- **Undo:** none. Until the site is used, another file can be applied. After that each thing has its own commands.

**Used.** Proposed, with what people who host asked:

| Counts | Doesn't |
| --- | --- |
| A page, media item, Library item or blueprint somebody made, the bin included | What the site itself started with: a template's pages, untouched |
| An open workspace, or a request that waits | Users, user groups, API users |
| A change recorded, other than the site's own start | Visits, and form entries |
| For member types alone: a member | A member who signed up before first content, for every other part |

`setup status` and the refusal give the same reason. **To check first:** how to tell a template's pages from somebody's, by the run that brought them and any change since.

**The sentences, for the maintainer to approve:**

- "This package has a set-up file. It wasn't used."
- "This site can still be set up."
- "This site can't be set up any more: it has 12 pages. Change its languages, groups, member types and workflows one at a time."
- An older site: "<site> needs a newer crombolo to be set up from a file."

## For people who host Crombolo

What they asked for, 2026-12-31. From `@crombolo/crombolo/host`: `siteSetup(config, { file, only, check }, { vouchedBy: 'host' })`, `siteSetupStatus(config)` and `siteSetupExport(config)`.

- **Of the six things they asked for in `1256`,** these hold here: some parts alone, before content is brought, trusted with `runtimeInstalls` off, a sealed package's passphrase taken, every server without a restart, and saying that it is there. Counting what is lost doesn't apply, as nothing is taken away.
- **To ask whether a site counts as used,** with the reason and without running the step.
- **A live site made from a first site:** the file is written from the first and given to the second, for member types and member groups alone.
- **A site already in use** isn't this step's. Member types are `1256`'s function. Workflows are changed there by command alone. Languages are below.

## Languages, and `946`

`946` makes languages the whole site's. It was read again for this:

| `946` | Here |
| --- | --- |
| Content in a language the site lacks is refused, naming it | Stands. The set-up is how a new site has them first |
| `--languages` chooses which of the file's languages come in | Stands. It chooses among those the site has, and adds none |
| A change from another site leaves Main's languages alone and says so | Stands. Until `946` is built a publish still brings them |
| "An empty site still takes its languages from its first file" | **Overtaken** by the decision of 2026-12-31. Its first file is refused until the site has its languages |
| "`site deploy` changes them as now" | **To be decided,** question 6 |

**What stops working for people who host,** in the three ways they bring a language today:

1. *A move from another CMS,* `contentImport()` with `firstContent`. Into a new site: the set-up first. Into one that has content, the set-up refuses, and the language has to be added another way.
2. *A first site put over its live site,* `replace: 'replace'`, where the first gained a language. Refused until the live site has it.
3. *A publish that adds one.* It is added in Main instead, once `946` is built.

So they need **a way to add a language in their own process on a site in use,** and **the choice of `--languages` in `contentImport()`.** Neither was in a story. Both belong to `946`, which builds the commands they are the counterpart of. The maintainer decided for both, 2026-12-31.

## Questions for the maintainer

To be put one at a time. Each has a recommendation, and none is decided.

**1. What becomes of today's definition files for the same things?** `schema/schema.ts`, `schema/languages.ts`, `schema/user-groups/`, `schema/member-types/` and `components/workflows/` are read at every start of a site run from its own code, and the back office writes them.

- **A. They stay as they are, and the set-up file is what a site started with.** The step writes what it sets into them. *For:* nothing changes for a site there is, and somebody editing a group has one place for it. The set-up file says what a new site gets, not what this one has now, so the two may differ. *Against:* somebody may edit the set-up file and expect it to do something. `setup status` says when it was used.
- **B. The set-up file replaces them, at each start too.** *For:* one place. *Against:* every site is converted. The file is no longer only for starting: each start would set the whole site's things again from it, and the back office would rewrite one long file.
- **C. The set-up file is made from them,** each time a package is built. *For:* never out of date. *Against:* a package from a site in use then always has its groups and rights along, wanted or not, and the file isn't written for the purpose, which is what was chosen.
- **Recommended: A,** with `setup export` for whoever wants C's convenience once.

**2. How does somebody copy a site into a new folder,** with `crombolo start --from` or `crombolo pull`? Its content is refused for the languages the folder lacks.

- **A. The command offers it.** Where the package has a set-up file and the site is new, it shows what the file would set and asks; `--with-setup` says yes beforehand. Without either, nothing of it is used. *For:* one command, as today, and it is still a named step that a person agreed to. *Against:* two acts in one command.
- **B. Two commands always.** *For:* the plainest reading of the rule. *Against:* copying a site fails at first, wherever it has a language the folder lacks.
- **Recommended: A.**

**3. May a change alter `schema.ts`** (how addresses are built, the list of environments)? One can today, from another site.

- **A. No.** It is left out and named, and changed in *Settings*. *For:* the rule; a publish can't change every address of a site unseen. *Against:* somebody who tried it out on another site sets it again by hand. The back office changes only how addresses are built, so the list of environments needs a way of its own.
- **B. Yes,** as a line that the publish asks about. *For:* it can be tried and reviewed with the pages it affects. *Against:* an exception to the rule.
- **Recommended: A.**

**4. May a change from another site bring a user group?** It was decided that no import, push or deploy does. A change still can, from an administrator alone.

- **A. No,** left out and named with `crombolo users groups`. *For:* one rule for everything that arrives, and nobody can edit a group in a workspace anyway. *Against:* a script that sends one has to use the command, which `1255` builds.
- **B. As now.** *For:* nothing breaks. *Against:* the one way left for rights to arrive with content.
- **Recommended: A,** in the same release as `1255`. It changes what was settled for a change the same day.

**5. What may a change's `crombolo.config.ts` set?** It is code, so a change holds it, and it can turn workflows on or off, say who may sign in and where members are kept.

- **A. Anything, but the site's own settings are named.** The review and the publish say in words which are changed ("Turns workflows off"), and an administrator alone may publish that. *For:* the config stays one file, and what can be read in it doesn't pass unseen. *Against:* an exception to the rule. A config can work a setting out as it runs, and then the review can only say that it can't tell.
- **B. Those settings are refused in a change.** *For:* the rule holds. *Against:* they could then be changed only on the server itself, and one worked out as it runs would still get through.
- **C. As now,** as code that somebody reviews. *For:* nothing to build. *Against:* a reviewer who doesn't read code isn't told.
- **Recommended: A.**

**6. Does `site deploy` change languages, once `946` is built?** `946` says that it does, as now.

- **A. No,** left out and named with `crombolo languages`. *For:* a deploy is a package, and it is the same answer as for groups, member types and workflows. *Against:* it changes a decision of 2026-12-28, and a pipeline that adds a language needs another step.
- **B. As decided then.** *For:* a pipeline goes on as it is. *Against:* the only kind of the whole site's things a deploy still brings.
- **Recommended: A.** A site run from its own code reads its own `languages.ts` at a start either way.

**7. May an extension bring member types, user groups or languages** in its `schema/`? No check was found that stops it.

- **A. Member types only,** named before it is installed. A member shop or a club needs one. Groups and languages are refused by `crombolo extension check` and at the install. *For:* such extensions go on working, and rights never arrive with one. *Against:* an exception, though an administrator installs it on the site itself and is told.
- **B. None.** *For:* the rule, whole. *Against:* such an extension can't work until somebody makes its member type by hand.
- **C. As now.** *For:* nothing breaks. *Against:* rights can arrive with an extension.
- **Recommended: A.**

**8. What becomes of the import in *Settings → Schema*?** It takes `schema.ts`, languages, member types and user groups, all of them the whole site's, on a site in use too.

- **A. It becomes the set-up.** The screen says whether the site can still be set up, takes a set-up file, shows what it would do and applies it, and *Export* gives the file. On a site in use there is only the export. *For:* one way, in the back office too. *Against:* an administrator loses a way to move member types without the command line. The screen changes, so it is drawn on a board first.
- **B. It stays beside the set-up.** *For:* nobody loses anything. *Against:* a second way to bring what nothing else may.
- **C. It goes,** and the set-up has only its command. *For:* the least to build. *Against:* no way without the command line.
- **Recommended: A.**

## Ruled out

- **Using a package's set-up file without being asked,** where the site is empty: decided against.
- **The existing definition files as the set-up,** or only a copy from a running site: decided against.
- **JSON or YAML:** a second form of the same definitions, without the editor's help.
- **An undo of its own:** nobody has used the site, so a second file does.

## The pairs of `938`

None. It is refused on a site with a page, a media item, a Library item or an open workspace, so nothing tried there can come before it. What can go wrong is tried as races of its own: two set-ups at once, and a set-up while the first page is made.

## Acceptance criteria

- [ ] One file sets up a new site with every part, from the command here and with `--profile`, and from a host's own process; content that names each of them is then taken with nothing missing.
- [ ] Refused once the site has been used, for each thing that counts, and not for each that doesn't. `setup status`, the remote and the host's function give the same reason.
- [ ] `--only` takes the parts named and nothing else, and refuses one whose needs are missing.
- [ ] A dry run changes nothing and shows what each user group may do.
- [ ] A server stopped at any point leaves the site set up or as it was. Two set-ups at once: one is done, the other refused or changes nothing. A page made meanwhile: the set-up is refused, or was first.
- [ ] Two servers, one with files of its own: both have it with no restart, and that one starts again in production.
- [ ] `import`, `apply`, `import --replace`, `push`, `pull`, `deploy` and a change from another site each leave a set-up file in the package unread and say so: a test for each.
- [ ] `setup export` of a site, applied to a new one, makes `setup export` there write the same file. It holds none of what is never in one: a test lists them.
- [ ] Refused for anyone but an administrator, for CI, an API client and a tool acting for a person. It is in the audit log.
- [ ] An older remote, and a site where `schemaWritable` is false, are each said in words that are true.
- [ ] The questions above are built as they are answered.
- [ ] On SQLite and Postgres; the guides, `docs/schema-as-code.md`, `docs/remote-protocol.md`, `docs/content-transfer.md`, `docs/api.md` and the release notes say it, with what somebody who copies a site must now do.
