# Content transfer

Moving content between environments — a campaign built in development promoted
to production, or production content pulled down to develop against.

`schema-as-code.md` moved *structure* into files, which is what makes this
tractable: a deploy already guarantees both environments have the same document
types, so a content transfer never has to reconcile them. It carries content and
names what it needs.

## What this is not

`packaging-and-upgrades.md` says metadata flows development → test →
production and content lives where it is edited. That still holds: **a deploy
never moves content.** This is a separate, explicit act, run by a person or a
pipeline step of its own, with its own artifact and its own audit trail.

It is also not Umbraco Deploy. There is no connection between environments, no
service, and no credentials for one environment stored in another. A transfer
produces a **file**, and the file moves however files already move here — a CI
artifact, a commit, an object store.

## Three properties that make it cheap

1. **Structure is already files.** A bundle carries no type definitions. It
   names the content types, templates and languages it needs, and the
   destination proves it has them.
2. **Values are append-only and versions are events** (`data-model.md`). An
   import is another event, so there is no publish algorithm: it appears in the
   version history, and reverting it is the rollback path that already exists.
   Re-importing unchanged values appends nothing, so importing twice is a no-op.
3. **Everything is a `node` with a `unique_id`**, and `DocumentRepository`
   already handles documents, media, members, blueprints and elements through
   one map. One exporter covers every kind.

## The bundle

A bundle is an npm package ([`bundles.md`](bundles.md)), and an export is one
too: a **private** package, never published or depended on, applied from its
directory. Its `package.json` names it and declares the payload; the payload is
everything below.

```
bundles/campaign-x/
├── package.json             "private": true, and "crombolo": { "id", "name", "content": true }
├── bundle.json              manifest, including an integrity hash over everything below
├── nodes/<uuid>.json        one file per node, every kind: its place, name and rules
├── values/<uuid>.json       the node's values, sealed, with --include-content
├── media.json               every media file the content names, with a URI for each one carried
├── media/<key>              the media bytes, with --with-media (sealed with the values)
├── people/                  members, users and their groups, always sealed
├── schema/, components/, …  the sections, when the bundle carries structure
├── code/                    a site's own code, when it carries some (bundles.md)
└── resolutions.json         conflict decisions, once `--dry-run --save` has been run
```

`--name` and `--package-version` set the package's name and version; the name
defaults to the output directory's. A directory holding a `bundle.json` and no
`package.json` is refused by every reader, with a message describing the layout:
there is one kind of bundle, not two.

One file per node, so a bundle is reviewable in a diff and committable — the
same reasoning that puts schema in files. JSON rather than TypeScript because
TypeScript is for files a person edits by hand, and these are machine-produced and
hold arbitrary editor payloads.

The writer is canonical: fields in a declared order, collections sorted, so the
same content always serialises identically. A property's `value` is **passed
through untouched** — it is an editor's own payload, often JSON inside a string,
and reordering its keys would rewrite somebody's data to no purpose.

`integrity` is a hash over everything the bundle carries. `load` checks it
before checking shape, so a bundle that was copied half-way is refused as
incomplete rather than reported as a pile of confusing field errors.

### What is readable, and what is sealed

A bundle's metadata is readable, so it can be reviewed in a diff; anything
that can hold personal information is sealed (story 071). One passphrase per
export, from `CROMBOLO_BUNDLE_PASSPHRASE` or a prompt, stretched with scrypt
(N=2^17, r=8, p=1) and a 16-byte salt the manifest keeps; each sealed file is
AES-256-GCM with a nonce of its own and its path as additional data, so a file
cannot be swapped for another's. A check value in the manifest tells a wrong
passphrase apart from a damaged file. The key is never written anywhere.

| Readable | Sealed |
|---|---|
| The manifest, with the seal's salt and cost and the counts of people | Property values (`values/`) |
| Each node's key, kind, type, parent and order | Media files (`media/`) |
| Names, cultures and whether each was published | Usernames on a protected page's rules |
| Each value's property, culture, editor and the keys it refers to | `people/` |
| Schema, components, styles, scripts and dictionary | |
| Redirects, and protected pages by member group | |

`site export --subtree` leaves values and media files out unless `--include-content`
is given: such a bundle places and names pages and writes no value, and its
check says so. `--include-content` seals them; `--allow-content-unencrypted`
writes them readable, with a warning. People are never written readable.

A sealed bundle says so in `content: "sealed"`. Without the passphrase its check is one blocking
finding, `content-sealed`, because a check that compared values it cannot read
would report every one as cleared; an install is refused before anything is
backed up or written. A package for anyone to install is open: writing one
that carries people or sealed content is refused.

### Pages' rules

A node carries what is true of the page beyond its values: `access` (its
sign-in and no-access pages and the member groups it is for — the usernames
travel sealed with the values) and `redirects` (the routes it used to answer on, as
`tracked` rules). They are applied after every node exists. A protected page
whose sign-in page is in neither the bundle nor the site is blocking; a member
group that does not exist here is reported, and nobody can see the page until
it does. Usernames the file leaves out (story `1019`) keep those the page has here. A blueprint's rule, kept for the pages made from it, goes the same way, and a revert of the import puts it back (story `1137`). A change moved between sites carries a page's rule the same way where the change
set it (story `460`), with the usernames readable, as a change's values are
([`changes.md`](changes.md)). Neither carries a page's template: a page is drawn by
its type's (stories `498`, `505`).

A media node carries `mediaAccess` when it sets anything (story 196): `rule`
(whether anyone may see it, its member groups with whether each may see and
change, and what files added later get), its own `readPolicy` and
`writePolicy`, and `creator`, the key of the member who created it. They are
applied after every node exists, and the creator is kept as a key, which is
that member wherever one has it. An older bundle without it changes nothing.

**A rule the file doesn't mention stays** (story `978`). A site file leaves out a rule that isn't there and
content files never hold one, so silence is not taken for *open to everyone*: an import, staged or straight to
Main, never takes off who may see a page or a media item. A replace doesn't either, as opening a page is the
worse mistake. It names each one it leaves (`rule-left`, `TransferCheck.rulesLeft`), in the check before it,
its answer and the notes of its workspace. To open one, take its rule off on this site. Only a change says that a rule was
taken off: one sent between sites, or `changes stage`, which measures from what the source had before.
`packages/transfer/src/rules-left.ts` finds them for all of these. A media item's own setting that opens it to everyone is no
limit, and is taken back where the file has other settings for the item.

### People

A site file never carries people (story 478): no `people/`, and its manifest no people block.
Members and their groups move in a members file (story 477, "A members file", below) and
back-office users and user groups in a users file (story 479, "A users file"), each written and
applied by its own commands. A site file or extension written before that carries people is
refused by every import, apply and replace, saying to export the site again and move its people
with those commands; one that carries none is read as before.

The rules a members or users file is applied by:

- **The same key is the same person**: under `--update`, updated, keeping a password set or
  re-hashed here (an argon2id hash), otherwise taking the file's; without `--update`, left as
  they are.
- **A different key whose e-mail or username is taken here** is a `person-conflict`, answered
  with `--resolve <key>=skip`, or `take-bundle` under `--update` (the person here takes the
  file's details and keeps their key and password). Findings name people by key only.
- **Groups**: a member group is matched by key, then by name; a user group by key, then by
  alias, and one that exists here keeps its permissions. Under `--update` a member group takes the
  file's name, here and wherever it is named (story 850); where another group here has that
  name it keeps its own (`member-group-name-taken`).
- **A member's sign-in links** (story 432), `externalLogins: [{ provider, subject }]`, travel
  with them, and a member the file carries ends with exactly those. One another member here
  holds is left out (`login-held`, naming both); one to a provider this site does not declare
  is kept (`login-provider-undeclared`); `login-links` counts what arrives. A file without them
  removes none, and an anonymised one carries none. `docs/operations.md`, "Signing in through
  an identity provider".
- **A user group the site does not have arrives as it was** (story 393): its sections, its
  verbs, the languages it may edit (`languages`, unless `hasAccessToAllLanguages`) and its
  verbs on single items (`granular`). A language, page, Library item, content type or field
  the site lacks is left out, with a `missing-language` or `missing-page` finding. Where it starts in the pages, in media
  and in the Library comes too (story 987): all of it, one place (`documentStartNodeKey`, `mediaStartNodeKey`, `elementStartNodeKey`) or
  none, told apart by `allDocuments`, `allMedia` and `allElements`. A place this site lacks gives no access, with a `missing-start` finding: bring
  the pages first, or choose another in Users. A file of a release before 0.117.0 can't tell all from none and names no place in the Library: where it
  names none, the group gets no access, with a `start-untold` finding for each section it has. One folder of the blueprints comes as they do (story 1038):
  `blueprintStartNodeKey`, beside `allBlueprints`. A file that says neither all nor which gives none, and says so. A retired
  verb is read as what replaced it; one the CMS does not know (`unknown-permission`) or an
  entry with no key (`invalid-permission`) holds the import up. `@crombolo/crombolo/transfer`
  exports the lists a file written elsewhere translates into: `SECTION_ALIASES`,
  `RETIRED_SECTIONS`, `KNOWN_PERMISSIONS`, `PRUNED_PERMISSIONS` and the permission levels.
- **A revert** removes the people the run created, members before groups. Those it updated
  keep the file's details, reported as `person-kept`.
- **A file never takes a password away** (story 477): a person here keeps theirs, in
  whatever form it is stored, when the file carries none for them.

A password hash travels as the source stored it. Umbraco's four formats verify
here (`packages/auth/src/umbraco-passwords.ts`) and are re-hashed to argon2id on
the next successful sign-in, so nobody resets a password.

### A users file

Story 479. Back-office users and user groups move the same way, in a file of their own,
with the same format (`bundleType: "users"`, users and user groups alone), the same check,
`--dry-run`, `--update`, `--with-passwords`, `--group` (by user group alias) and
`--anonymise` (e-mail, login and name replaced, no passwords), and their own runs:

```sh
crombolo users export --out users.tgz
crombolo users import users.tgz --dry-run
crombolo users import users.tgz --update --profile production
crombolo users runs
crombolo users revert <run>
```

What a users file can do to a site is held tighter than a members file:

- **A user group here keeps its rights,** with or without `--update`: its sections,
  languages and permissions stay, and it only gains members. A group this site lacks
  arrives with the file's sections, languages and granular permissions, as under "People".
- **The user running it is never changed:** over the remote protocol, the person signed in
  is left as they are, and the result says so (`importer-kept`). So is the person signed in
  to a local site's command line; where no sign-in is needed, a local import runs from the
  operator's shell, which is no user.
- **Only an administrator moves one** (story 485): `users export`, `import`, `runs` and
  `revert` are an administrator's on a local site that asks for a sign-in, as they are over
  the remote protocol. The Users section alone is not enough: a users file can make an
  administrator, and carry their password hashes.
- **Handles are carried** (story 869), and nobody's is taken: a file from an older release, with none, leaves the ones here,
  and one that somebody else has here stays theirs, the person in the file keeping their own or being given the next.
  `--anonymise` leaves them out.
- **An enabled administrator is always left.** An import that would leave the
  Administrators group with no enabled user is refused before anything is written
  (`no-administrator`).
- **The administrator `crombolo start` seeded is not adopted.** A user whose login or e-mail
  it has is a `person-conflict` like any other. It has the same key on every site, so a
  users file from another site carries it as the same person, left as it is unless
  `--update`.
- **A changed user is signed out.** Where `--update` changes a user's password, e-mail or
  disabled flag, their security stamp is renewed and every session they hold ends.
- **New users without a password** are counted; `crombolo users reset-password` sends each
  a link.
- **Where users or user groups are managed outside the site** (stories 404, 405), both
  commands refuse.
- **On a hosted site,** `--profile` uses the `users-file` routes: export, import, runs and
  revert for an administrator only, never by a CI or
  API-client token ([`remote-protocol.md`](remote-protocol.md), "Members files").

### A bundle that carries its own structure

Everything above describes a bundle that carries **content** and *names* the
structure it needs — which is the normal case, because a deploy has already put
the same definition files in both environments.

**How its paths are written (story 483).** Every path a bundle lists, a media key and a
public file's path among them, names one place: parts joined by `/`, none empty, `.` or
`..`, no backslash. One written any other way refuses the bundle, naming it; it is never
tidied and read. **What in it is code:** its `code/` files, its templates, a value
migration (`schema/migrations/`, whatever the case of the folder), and a stylesheet with
an `@plugin` or `@config` line together with any file such a line names, since the
stylesheet compiler imports it. Code needs install code asked for, and a site that
installs code while it runs.

A bundle may also carry that structure, and then it installs into a site that
has none of it. That is what the Bundle Editor in Settings → Extensions builds
([`bundles.md`](bundles.md)): the same format, with optional sections.

```
├── schema/…             types and languages
├── views/<alias>.tsx    templates
├── partials/, styles/, scripts/
└── dictionary.udt
```

The names are logical, not directory names: the importer maps each section onto
wherever this site keeps that kind of file, so a bundle is not tied to the
layout it was built from. A file the site already has is not replaced without
`--replace-files`, and what is replaced is copied aside so a revert can put it
back — these files are editable in the backoffice, and a site need not be a git
checkout ([`bundles.md`](bundles.md)). The manifest's `carries` declares every one, the
integrity hash covers them, and `site apply` applies them before the content
that needs them. A content-only bundle carries no `carries` key.

Every bundle is written as `formatVersion` 10, or 11 where it holds media in languages (story 581,
below), which an older release refuses rather than losing a language's file: `bundle.json`
at the package root (story 193), its media listed in `media.json` (story 195),
and the site's `public/` files in `public.json` (story 284). A reader refuses a newer format with "upgrade crombolo to import it", and
anything older than 5 with a message saying to rebuild it.

`label` is the bundle's own name, when it has one — a created package's name
travels in the artifact rather than being supplied at import time, so a
downloaded file still knows what it is.

### Identity

Everything travels by **uuid and alias**; no integer id ever appears in a bundle,
because ids differ between environments and keys do not.

| Thing | Travels as | Why |
| --- | --- | --- |
| A node | `unique_id` | stable everywhere |
| A content type | key **and** alias | keys are derived from aliases, or written into the type's file, so they are stable; the alias is what a person reads |
| A template | alias, its key derived from it | a template's definition *is* `components/<alias>.tsx`; its key is derived from its alias, the same everywhere (story 465) |
| A property | alias, culture, segment | the wire format the API already uses |
| A media file | the store key, with an etag | the blob itself moves separately |

### What the snapshot is

A bundle holds what the source site **serves**, not what an editor happens to
have half-written:

- a published node carries its **published** values;
- an unpublished node carries its draft, and the bundle records that it was not
  live, so an import does not publish it;
- `--drafts` takes the current draft throughout, for moving work in progress. A page live with a newer
  draft carries what is live beside it (`live`, story 793).

*Known imprecision:* a published snapshot takes names from the draft, so a page
renamed but not republished travels under its new name. The values are right.

### What never travels

Members and users unless asked for, and then only sealed (see "People").
Trashed nodes, and a selector rooted in a recycle bin is refused. And nothing
that is true of exactly one environment: domains, sessions, tokens, external
logins, per-user start nodes, notification subscriptions, log-viewer searches,
webhooks (story 708: neither the rows nor a file left in `schema/webhooks/`; a replace or a
pull leaves the target's as they were), `server`, `cache_instruction`, `schema_state`,
`migration_history`.
`tests/content-export.test.ts` asserts the whole list.

### Dependencies

Every bundle classifies what it needs:

| Class | Meaning | If the destination lacks it |
| --- | --- | --- |
| **carried** | in the bundle | — |
| **expected** | must already exist there, by uuid — a parent, a shared settings node | a blocking finding |
| **schema** | content types, templates, languages | a blocking finding: deploy the files first |

References are read out of the values themselves. A picker stores
`umb://document/<hex>` or a bare uuid, and block editors and rich text hold both
inside JSON, so the scan goes through structures and through JSON held in a
string.

An undashed 32-hex run is indistinguishable from any other 32 hex characters, so
extraction produces **candidates**, and each is resolved against a real
`node.unique_id` before it counts. A candidate that resolves to nothing was never
a reference and is dropped rather than demanded. Being wrong in that direction is
cheap; missing a reference is not.

### Provenance is recorded, never gated on

The manifest carries the source's schema `(version, revision)` and hash. It is
printed and kept for the audit trail, and **nothing is refused because of it.**
Development runs at revision 0 by design (`packaging-and-upgrades.md`), so a
rule like "refuse a bundle newer than this database" would refuse every transfer
out of production, and environment hashes legitimately differ. What the
destination must satisfy is checked element by element instead.

## Naming a node

To a hosted site (`--profile`), `site apply` refuses `--under`, `--no-schema`, `--no-files` and `--allow-missing-blobs`: they aren't sent there.

`site export --subtree` and `site apply --under` both take **either** a uuid
or a path by name, through one resolver, so the two cannot drift. A page in several
languages is found by its name in the default one, or, where no page there has that
name, by its name in any other.

```
crombolo site export --subtree /Campaigns/Autumn 2026 --out bundles/campaign-x
crombolo site export --subtree 9a1f3c2e-5d4f-4d3e-9d6d-2b7f8a1c9e10 --out …
```

A path is resolved at export time and the resolved **uuid** is what lands in the
manifest, with the text as given kept alongside for readability, so the artifact
is identity-stable however it was selected.

Three rules keep the convenience from becoming ambiguity:

- a uuid-shaped argument is always a uuid, never a path;
- a path matches case-insensitively by node name from the content root, leading
  slash optional;
- a path matching nothing, or more than one node, is an error that **names the
  candidates**. Guessing would place content somewhere nobody chose.

## Reading at the database's state

A tool that reads content takes the database's own schema state, rather than the
install baseline a repository defaults to.

This is not a detail. Reads are as-of the node's state: a repository left at the
baseline finds no `schema_state` row at or below it, so every value is filtered
out and the export **succeeds carrying nothing** — the worst kind of failure. A
CLI is not a node asserting a deployment, and `exportBundle` sets its state from
`currentSchemaState` for exactly this reason.

## The dry run

`site apply --dry-run` is read-only, and the same check runs **before every import** rather than
only when asked. Nothing is written until the conflicts have been named and
answered, so a transfer is never a surprise.

It reports a **plan** — how many nodes would be created, updated, left alone or
skipped — and findings in three kinds:

| Kind | Means | Answered by |
| --- | --- | --- |
| **blocking** | the destination cannot honour the bundle as it stands | deploying something, or re-rooting it; no resolution makes it importable |
| **person** | importable, but somebody has to choose | a resolution |
| **auto** | what the import will do, said out loud | nothing; it never holds an import up |

| Code | Kind | Meaning |
| --- | --- | --- |
| `missing-content-type` | blocking | no such type here — deploy `schema/` first |
| `language-missing` | blocking | the bundle has content in a culture this environment has no language for |
| `missing-parent` | blocking | the parent it names is absent; `--under` answers it |
| `place-in-bin` | blocking | what `--under`, or the package's own answers, name to import into is in the recycle bin, or inside something there (story `937`): nothing is staged or written, whatever the findings are answered. It is named to whoever may open it, never where the finding is listed for everyone |
| `place-in-workspace` | blocking | what `--under` names is only in a workspace, and the import goes straight to Main (story `1016`): it is refused naming the workspace |
| `place-not-here` | blocking | what `--under` names isn't in Main, nor in the workspace the import goes into (story `1052`): nothing is opened or written. The message says only that it isn't here, and nothing of who has it |
| `place-holds-none` | blocking | what `--under` names can hold nothing the package brings, as a page holds no media and a Library item holds nothing (story `1024`): the message says what to choose. Where the package also brings what the place can hold, that goes there and the rest goes where the file has it, each with a `not-under` finding |
| `missing-dependency` | blocking | a node a value refers to is absent and not carried. Not raised where only values an answer keeps, accepts or leaves out refer to it (story `979`) |
| `editor-mismatch` | blocking | the property's editor changed, so the value would be stored in the wrong shape. An editor Umbraco 19 split off counts as the one it came from, as both store the same values (story 634) |
| `local-trashed` | blocking | the target is in the recycle bin here, and importing would revive it silently. Not raised by a replace for a node of the same type, which it takes back out of the bin (story `476`) |
| `invalid-blocks` | blocking | the page would hold blocks a save refuses (story 456): one finding per problem, naming the page, the property and the path into its value, in Umbraco's words. Checked on what the page would hold once written — its values here with the bundle's laid over them — before anything is written ([`api-contract.md`](api-contract.md), "Blocks are validated as Umbraco's are") |
| `local-edit` | person | it is already here and one property differs; one finding per property (and culture) |
| `taken-down` | auto | live here and unpublished in the file a replace is given: it is taken down, whole or in the languages named (story `836`) |
| `draft-stays` | auto | where the import publishes, a page or Library item that isn't published, as a newer draft here would go live with it (story `981`) |
| `rule-left` | auto | a replace leaves who may see this page or media item as it is here, as the file doesn't say (story `978`) |
| `live-not-said` | auto | the replace is given a file of drafts that doesn't say what was live, so what it names stays live here |
| `name-collision` | auto for a page, person for the rest | a page takes a free name, "Team (1)", beside one here of its name that the bundle does not carry; two in the bundle keep theirs, and a replace keeps every name as the file has it (story 739). A media or Library item of a sibling's name asks a person |
| `missing-blob` | person | the media file is not in this environment's store |
| `unresolved-reference` | person | a value points at something that is neither here nor carried. Answering the node itself `take-bundle` brings it as it is |
| `answer-names-nothing` | blocking | an answer is for a key or a property the bundle doesn't have (story `979`) |
| `missing-property` | auto | the type here has no such property, retired or never had, so that value is left out and the rest of the page imported (story 563) |
| `new-node` | auto | created — a draft for documents, live for media |
| `misplaced` | auto | a new page or media item placed where its type is not allowed, by the types as the import leaves them: it is placed as the bundle has it (story 492) |
| `no-parent` | auto | what the item belongs under is neither here nor brought, as an answer leaves it out: it goes to the top level (story `984`) |
| `place-left` | auto | it is under something else here than in the bundle, and no import put it there: it stays. `--resolve <key>/@parent=take-bundle` moves it (story `984`) |
| `order-left` | auto | what is below one parent is in another order here, and no import put it so: it stays. `take-bundle` for each of them takes the bundle's (story `984`) |
| `access-group-missing` | auto | a rule on who may see a page names a member group there is none of: the rule goes in, and nobody can see the page until the group exists. Where the live site holds the members (`liveSite`), the group is looked for there and the finding names that site (story 494) |
| `access-groups-unchecked` | auto | the site that holds the members did not answer, so no rule's groups were looked up: one finding, naming the first five such pages and how many more (story 494) |
| `publish-refused` | auto | where the import publishes, the page that publish would refuse, and why |

**Re-importing a bundle exported from the same site is a no-op with nothing to
decide.** That is the identity case, and it is what tells you the comparison is
honest rather than reporting every node as changed.

### What only a workspace has

Story 1016. An import straight to Main is compared with Main alone. What a workspace made and hasn't published isn't in Main, so the same package goes in as new, for pages, media and Library items, however many workspaces hold it.
Each publishes afterwards as a change to what Main then has. No command was added.

### Resolutions

A `person` finding waits for one of three answers, for a node or for one of its
properties:

| | |
| --- | --- |
| `take-bundle` | the bundle wins |
| `keep-local` | keep what is here |
| `skip` | leave the node alone entirely — a whole node only |

```bash
crombolo site apply bundles/campaign-x --dry-run --resolve 9a1f…=take-bundle
crombolo site apply bundles/campaign-x --dry-run --resolve 9a1f…/title=keep-local
crombolo site apply bundles/campaign-x --dry-run --resolve 9a1f…/heading@da-DK=keep-local
crombolo site apply bundles/campaign-x --dry-run --resolve-all take-bundle --save
```

An answer holds straight to Main and into a workspace alike, for pages, media and Library items (story `979`). It decides
wherever the bundle and the site differ, whoever changed what since the last import, and in a replace too. What has no answer is
compared [three ways](#three-ways-what-the-last-import-applied).

The most specific answer wins: a property in one culture, then the property, then
the node (`"*"`), then `--resolve-all`. So `9a1f…=take-bundle` with
`9a1f…/title=keep-local` takes everything from the bundle except the title. A
mixed answer still writes **one** version holding each chosen value, and a revert
reverts it whole. Keeping every property that differs writes nothing.

- **A value for one environment** ([`environments.md`](environments.md)) is answered as `apiAddress@production` (story `982`). An answer for
  `apiAddress` covers the shared value and each environment's that has no answer of its own.
- **`@name`** answers a node's name, or `@name@da-DK` in one culture, and **`@parent`** where it is, with its order there.
- **A node kept whole** (`keep-local`) keeps its place, who may see it, its times and earlier addresses, and whether it is
  published. With one property answered `take-bundle`, that property arrives, and is published where the node is live here. The same
  goes for a node left out (`skip`) that is here.
- **A new node** arrives though everything is kept, as there is nothing here to keep. Answer it `skip` to leave it out.
- **One in the recycle bin here** and kept stays there, and is left out.
- **An answer that names nothing** refuses the import, naming it (`answer-names-nothing`): a key the bundle doesn't carry, or a
  property neither the bundle's node nor the one here has. An answer the back office kept from an earlier check of the
  bundle is dropped instead.

```json
{
  "bundleId": "…",
  "under": null,
  "all": null,
  "byNode": {
    "9a1f…": { "*": "take-bundle", "title": "keep-local" }
  }
}
```

Each node maps `"*"` or a property handle (`alias`, `alias@culture`, `alias@production` for one
environment's value, or `alias@production@culture`) to an answer. The earlier flat shape, a node key straight to an answer, is refused with
a message saying what is wanted.

`--save` writes `resolutions.json` beside the bundle, **by node key**, so the
decision is committed with the bundle and not worked out again in test and then
again in production — the argument
`packaging-and-upgrades.md` already makes for site-authored value migrations.
Keys rather than paths, because a path may mean something different in the next
environment. Answers belonging to a different bundle id are reported and
ignored rather than applied.

Suggestions are a function of the finding's `code`, so the table keeps its
stable shape and the CLI and the dashboard offer the same advice. A `person`
finding that suggests nothing is a dead end, and a test holds the two lists in
step.

`site apply --dry-run` exits non-zero while anything is outstanding, so it
drops straight into a pipeline.

## The import

`site apply` re-runs the check **inside the lock** and refuses while
anything is outstanding, so a decision made against a stale read cannot slip
through. Then it writes, in one transaction.

Four properties it is shaped around, in the order that getting them wrong would
hurt:

1. **Everything goes through `DocumentRepository`.** `is_current` is maintained
   on insert by the repository's own write path; a writer reaching into
   `property_value` would corrupt the flag every hot-path read depends on.
2. **Values are an overlay, never a replacement.** `#appendValues` treats what
   it is handed as the complete set and *clears* anything current that is absent
   from it. So the values given to `update` are the node's current values with
   the bundle's laid over them. Without this, importing a bundle that carries
   `title` would empty `summary` — silently, on content nobody was looking at.
   `tests/content-import.test.ts` pins it.
3. **One lock and one transaction for the whole run**, so a failure anywhere
   leaves nothing behind. Both dialects join an enclosing transaction, so an
   import nested in a larger one is reverted whole with it.
4. **Two passes.** Every node is created, with its name and no values, before
   any value is written. A page that links to a page that links back therefore
   needs no ordering cleverness — there is no order that would satisfy both in
   one pass.

**Idempotence.** A node whose plan is `unchanged` is not written at all, so a
second import of the same bundle adds no version and reports `unchanged`. A
whole-site replace still writes it, to clear what the bundle does not carry.

### What a workflow covers (story 695)

An import that carries a page, media or Library item or file a workflow covers is not written:
it is staged whole into a workspace, locked, and sent for approval, and Main is unchanged until
the last approval publishes it.

**Every import a command makes is staged, covered or not** (story 1120), but a new site's first content.
`site apply` and `site import` put it into the workspace `--workspace` or `CROMBOLO_WORKSPACE` names, or make a change with
no workspace, and end with the line that publishes it: `workspace publish <name>`, or `changes publish <id>`.

- **A workspace named** is one that is open and yours to work in, which stays open and is not sent for approval by the
  import. `--new` opens one where there is none of that name; without it an unknown name is refused.
- **A page the file has live** goes live with it. One that is down here stays down, and is named with the
  `content bring-back` line (`staysDown` in `-o json`).
- **`--keep-edits` into a name nobody has opened,** with `--new`, stays a change of that name until `changes edit` makes it a
  workspace, so that the next import can take its place. It is published by `changes publish <id>`.
- **It is reverted** by `crombolo revert <change>`, once published. `site revert` and `site runs` have only the imports written straight
  into Main: a new site's first content, and those of a release before 0.118.0. So `site revert --last` never reverts one of these.
- **What is named once it is published** is the running servers that wait for a restart, as for `workspace publish`.
- **The site's own code goes in the change** (story `1220`), all that a package carries: `crombolo.config.ts`, `package.json` and the
  lockfile, those of each extension's folder, what is in `routes/`, `jobs/`, `middleware/` and `handlers/`, and what `package.json`
  names in `crombolo.code`. A file that is the same here is not in it. Publishing it asks for *Install code on this site*, or an
  administrator, installs the packages it changes ([`workspaces.md`](workspaces.md)), and the site then waits for a restart.
- **Its public files go in the change** (story `1221`): one it adds, one it replaces, and one it removes where the import removes files. A hidden file
  (one that begins with a dot, outside `.well-known/`) is left out by name: the site never serves one. No package Crombolo writes has one.
- **What an import puts in no change** is named and left out: member types and workflows. Files of the site's code that aren't text (a package kept in
  `bundles/`, say) go in it by their bytes, as public files do (story `1259`).
- **Where the site installs nothing while it runs** (`runtimeInstalls` off), an import left in a workspace is taken with
  the code in it, and its publish weighs that. A deploy, or an import that publishes itself, is refused for any code or
  template it would change, at its check, with nothing sent. It isn't where `codeFromHost` is set.
- **Where the host delivers the site's code** (`codeFromHost`), an import and a deploy leave all of it out and name each file that
  differs here, and a change sent from another site that holds some is refused before it is staged
  ([`bundles.md`](bundles.md#where-the-host-delivers-the-code)).
- **`site deploy`** publishes its change at once, as whoever deploys, then writes the files an import puts in no change and restarts. Where a
  workflow covers it, or the publish is refused, the change waits, nothing is live or restarted, and it exits with an error that
  names the change. With a workspace named it goes into that and stops.
- **A deploy that is not all there is not published** (story `1119`). `missing-dependency`, `unresolved-reference`, `missing-blob`,
  `local-trashed` and `invalid-blocks` stop an import straight to Main, and are only named with an import into a change. For a deploy that
  nothing covers they stop the check, so `site deploy` exits with 21 and sends nothing. One sent without a check, or that meets one after it,
  is left as a change that waits: `notSent` lists each, and the command exits with 8. An answer lets it through as before (`--resolve
  <key>=take-bundle` for a reference, `=skip` to leave an item out, `--allow-missing-blobs`). `site deploy` has none of these flags, so
  there the source is mended. `heldFor` (`packages/server/src/import-held.ts`) decides.
- **A new language with content in it waits,** as a workspace can't write in a language that only it adds (story `897`). The answer
  says what to do: add the language first, then import again. `site deploy` stops at its check with that line, exit 21 and nothing sent,
  as it has always stopped there for a language the site lacks. A new site's first content (`crombolo start --bundle`) brings both.
- **A site before 0.118.0** has no `import-into-change` in its discovery. `site apply` and `site import` to it are refused, and
  `site deploy` deploys as that site does, so that it can be upgraded.
- **The server refuses** `toMain` in `Crombolo-Options`. What an older `crombolo` sends without `aside` is written as that
  release has it.

A sealed site file is staged as an open one, given its passphrase (story 710): the import
opens it and the stager is handed what it opened, its values and its media files' bytes, never
the passphrase, which goes no further than the import. A wrong or missing passphrase is refused
before anything is staged, as without the stager.
`--editable` makes the change of an import that names no workspace a workspace to work in. The command's text and `-o json` name the workspace and request (`workspace`,
`request`), the change it is where it has no workspace (`change: { id, name }`), and why it was not sent (`notSent`). Code
stages with `importStager` from `@crombolo/cli`, passed as `contentImport`'s `stage`; a host with a server passes it to both, as `contentImport`'s `server` and the stager's, so the import holds one database pool (story 707). The rules are in [workflows](workflows.md#imports-go-through-the-workflows-story-695).

### Files an import deletes (story 837)

An import deletes no file it lacks, unless it replaces the site. One into a workspace can be given a list of files to
delete, so that a route taken out of the repository goes with the deployment:

```sh
crombolo site apply site.tgz --profile live --workspace "Deploy 42" --new \
  --delete-file components/routes/old.ts=<sha256> --delete-file components/shared/card.tsx=<sha256>
```

The caller gives the list. Crombolo never works one out from an earlier import, as an import of part of a site would then
delete files by mistake. Each file is named with the SHA-256 of its text as the caller last sent it. Code gives
`deleteFiles: [{ path, text }]` or `{ path, hash }` to `contentImport`, and a remote takes the same in `Crombolo-Options`
([remote protocol](remote-protocol.md#applying-a-bundle-bundle-apply-optional)).
`packages/server/src/import-deletes.ts` weighs them.

- **Deleted** in the workspace as any file deleted there is: in its diff, checked for what it would break, put back by
  *Undo change*, and asked about as `file-removed` or `route-removed`. Main keeps the file until the workspace is
  published. The import does not accept the loss for anyone: whoever publishes it is asked.
- **Kept, and listed,** with the rest of the import staged:
  - one changed here since it was sent, in Main or in the workspace;
  - one named with neither text nor hash, unless its last change here was an import's own: written by an import to Main,
    or published from an import's workspace that nobody opened to work in. Any other may hold someone's work, and a file
    that was only ever on the disk has no change to go by, so it is kept too;
  - a template that pages or Library items use, with how many pages and how many are live: Main's, the workspace's and the
    import's own. One whose type is drawn by another file afterwards, as when it moved folder, is deleted.
- **Passed over** where it has gone already.
- **Refused, the whole import with it,** where a name is no file an import deletes: outside `components/` and `public/` (story `1221`, by its hash alone), a page's, data or
  other type's definition, a workflow or a member type, a file the import also brings, a link or a file reached through one,
  or another spelling of a file here (`..`, `//`, a backslash, other letter case). So is one that another file imports,
  naming that file. The files are read as they would be after the import, so one importer deleted, or changed to import it
  no longer, does not count; one that is kept does. The site's own code outside `components/` counts too. A file named only
  in a string, such as an island by its name, is not seen.
- **The rights** are those of an import of code: "Install code on this site", and runtime installs on.
- **The answer** has `deletes`: `{ deleted, kept, gone }`, each of `kept` as `{ path, why, says, pages, livePages }`, `why`
  being `changed`, `unknown` or `pages`. A dry run answers the same.
- **`crombolo site import`** with `--workspace` and `--delete-file` stages the file into the workspace and replaces nothing,
  here or with `--profile`. A replace deletes everything its file lacks and takes no list. An agent's `site_apply` and
  `site_import` take `delete_file`.
- **An older site** is told apart by `import-deletes-files` in its discovery, and is sent nothing.

### An import into the same workspace again (story 877)

A pipeline that imports a site into one workspace on each run can keep what people changed there in between:

```sh
crombolo site apply site.tgz --profile live --workspace "Deploy" --new --keep-edits
```

With `--keep-edits` the import updates the open workspace `--workspace` names, or stages nothing. Code gives `keepEdits: true` to
`contentImport` and names the workspace to `importStager`; a remote takes `keepEdits` in `Crombolo-Options`. Without it an import
does as it did: a workspace somebody has opened is refused, and one nobody has opened takes it beside what is there.
`packages/server/src/staging-again.ts` compares them, as it does a [source staged again](changes.md#keeping-edits-as-a-source-is-staged-again-story-834).

- **Three things are compared,** file by file and field by field: what the last import staged there, what this one brings, and the
  workspace as it is. What people changed is kept where the import didn't change the same thing, and each is listed.
- **Import everything each time.** What the last import brought and this one doesn't goes back to Main's, and is listed: a page it
  added goes, a page it changed is as Main has it. It stays where someone edited it, or something there needs it.
- **One conflict refuses the whole import,** each page and field, or file, named. The workspace is as it was.
- **Each import is measured from Main as it is now,** as a new one is. Where Main changed after the last import, what this one brings
  stands over Main's, and shows as a change to Main's in the workspace. What someone edited there is still asked about in the
  workspace's conflicts where Main changed it too.
- **What an import staged is remembered with its workspace,** not by its file, as a pipeline may give each file an id of its own. One
  imported into before 0.116.0 remembers nothing: it is replaced while nobody has opened it, and refused after.
- **Updating a workspace someone has opened never sends it** for approval: its people send it when
  they have finished, and the answer says so.
- **One nobody has opened is replaced** by a new one of its name, only by its owner or an administrator, and sent as any import's is.
  An import that changes nothing leaves no workspace. One that was sent for approval before, has comments, is in a release or
  holds other changes is refused until it is opened.
- **Refused, saying which:** one waiting for approval, approved, scheduled, published or somebody else's. Whoever may work in a
  workspace may update it.
- **It always goes into a workspace,** whether or not a workflow covers what it brings.
- **`--delete-file`** keeps and lists a file people changed or put back in the workspace. Name each file every time: one the last
  import deleted and this one doesn't name is Main's again.
- **`crombolo site import`** with `--workspace` and `--keep-edits` replaces nothing, here or with `--profile`. With `--replace` or
  `--replace-all`, here only, what the file lacks is deleted in the workspace, and a page edited there is then a conflict.
- **The answer** adds `opened`, `replaced`, `kept` and `backToMain`, the last two lists of `{ kind, key, name }`. A dry run answers the same.
- **The back office** has no part in it: an import there opens a workspace of its own.
- **With no workspace named,** each import has one of its own: a second of the same file that day is named with *(2)* (story `1022`).
- **An older site** is told apart by `import-keeps-edits` in its discovery, and is sent nothing.

### Three ways: what the last import applied

Each run records, per node, what it applied (story 163): the bundle's values by
property, culture, segment and environment, its names, its parent, and its order (the
bundle's, and the one the node had here afterwards). They live in
`content_applied` (migration 049), written in the run's transaction, with the
state each row replaced so that `site revert` puts it back too.

The next check compares each field three ways:

| The site and the record | The bundle and the record | Result |
| --- | --- | --- |
| the same | different | taken: `bundle-changed`, automatic |
| different | the same | kept: `local-kept`, automatic |
| different | different, and not equal | `local-edit`, for a person |
| no record | — | `local-edit` wherever they differ, as before |
| any | a content file with one text, for a block that has text in several languages here | `local-edit`, naming the block and the languages it would lose (story 1038) |

- **Names, order and place:** a node's names follow this rule, answered with
  the handle `@name`, and so does its place, answered with `@parent`.
- **A move** goes through the placement rule (story 165). Where the new parent
  does not allow the type, it is `move-refused`, which blocks. The rule is asked of the
  types as the import leaves them where the bundle brings types, pages' and media's
  alike, as a new page's place is, and of the site's own otherwise (story 651).
- **Order** is the bundle's among the siblings it carries, unless the site
  reordered the node since: pages, media and Library items alike (story `947`), in the places those it
  carries hold, so the others keep theirs. A replace takes the bundle's order whoever reordered them.
  Library folders and blueprints have none: they are listed by name. The run records each parent's
  children as they stood (`orders/<parent>`), and its revert puts them back unless they were put in
  another order since.
- **A new item** goes below its parent wherever that is: in the bundle, or here (story `984`). One whose parent is nowhere goes to
  the top level, and is named first as `no-parent`. It stands among its siblings where the bundle has it.
- **One an earlier release misplaced:** before 0.117.0 a new item went to the top level where its parent was here and not in the
  bundle. The next import puts it in its place, unless somebody has moved it since. Where the audit log no longer reaches back to
  when it was made, it stays, and is named.
- **Into a workspace** (stories `709`, `947`, `984`) the same is done, for pages, media and Library items: places and orders are the
  bundle's, and a bundle that changes only an order changes it there. A place or an order somebody changed in Main since the last
  import is kept. An item in the recycle bin stays there and is named, unless this is a replace. Imported again into the
  same workspace, an order made there is kept, or is a conflict where the bundle has another.
- **A value for each environment** is compared by itself (story `982`): an edit to production's is kept, or asked about as
  `apiAddress@production`, whatever became of the shared one. A record from before 0.117.0 kept one value for such a property and
  doesn't say whose, so it counts as no record of it. The next import that writes the node records each.
- **Into a workspace** an import remembers and compares as one straight to Main does (story `980`): see
  [below](#what-a-staged-import-remembers-story-980).
- **No record:** without one (a node no import has written), names are taken, except of an item an import made that was reverted since: a name
  that differs is asked about (story `1022`), as somebody may have given it since. Straight to Main its place and order stay, and are named
  (`place-left`, `order-left`), unless it is answered `take-bundle`. Into a workspace they are the bundle's.
- **A replace** puts every item where the bundle has it, in the bundle's order, whatever was imported before.
- **Told where to go** with `--under`, what is here already keeps its place.

Pulls, pushes, `start --bundle` and a site's content files
([`bundles.md`](bundles.md#content-files)) all compare this way.

#### What a staged import remembers (story 980)

An import staged into a workspace makes the same comparison, before anything is staged, whoever asked for the workspace: a command,
a workflow, `--delete-file` or `--keep-edits`, or nobody, as every import to a site with content is staged.

- **What only an editor changed in Main since the last import is kept,** and named in the answer. What only the file changed is
  staged. What both changed stops the import, with nothing staged, as `local-edit`: a value, a name, a place, or an order.
  `--resolve` answers one, and `--resolve-all take-bundle` has the file win, as a pipeline may want.
- **An order** is asked about here where both sides changed it, by item, answered with `@parent`. Each side's order is compared
  with the one it had at the last import, so an item somebody adds beside them is no change of order. Straight to Main an
  order somebody changed is kept, whatever the file has.
- **What it brought is remembered once its workspace is published,** by the change that makes: `content_applied` as above. Until then
  it is held with the workspace (`change_source_staged`), and goes with it when it is discarded. Reverting the publish forgets it,
  straight to Main or through a workspace of its own, and reverting that remembers it again. What people changed in the workspace
  before they published it is theirs, and is kept by the next import.
- **An import that finds nothing to change** opens no workspace. It is remembered at once, so an edit made after it is kept.
- **With nothing remembered,** as for the first import, or the first after upgrading to 0.117.0, the file's side is taken. Each value,
  name, place or order it puts in place of one here is listed (`replaced-here`): in the dry run, in the answer's `notes`, and in the
  workspace as it is published.
- **What stops an import straight to Main and not a staged one** is listed there too: something it refers to that is not here, a media
  file that is missing, or blocks a save would refuse.
- **An unfinished draft in Main** leaves the whole item out, and nothing is asked about it.
- **An import in a workspace opened before 0.117.0** is not remembered when it is published.

### Drafts, and what publishing an import means

This is an import straight to Main, as a new site's first content is. One a command makes is staged, as below.

Documents and elements arrive as **drafts**: a save event, so they show as
edited in the backoffice and a person publishes when ready. Media has no
published state and is live as soon as it lands.

`publish: true` publishes **what the bundle says was live at the source**, not
everything — a page that was only a draft where the bundle was made stays a
draft here. Publishing runs last and parents first, because an unpublished
ancestor makes a published descendant unreachable and the repository refuses it.
A refusal is reported per node rather than failing the run.

**A draft nobody has finished is never published by an import** (story `981`), here or at the source:

- **Here.** Publishing takes a page's whole draft. So a page or Library item whose draft here has something
  that is neither live here nor in the file, and that the import doesn't replace, is not published: what is live
  stays as it is, or it stays down, the draft is kept with what the file brought in it, and the check and the
  answer name it (`draft-stays`, `NodePlan.draftStays`). An edit the import keeps counts, and so does a field the
  file doesn't mention. A draft that is only what the file has is published. A replace takes the file's place for
  all of it, so nothing here holds it back.
- **At the source.** A file made with `--drafts` says what is live beside a newer draft (`node.live`). With `publish`
  or a replace, what was live there is published here first, and the draft is written over it as a draft
  (`NodePlan.liveFirst`). Without it only the draft arrives. A file from before 0.111.0 doesn't say which of its pages
  have a newer draft (`manifest.saysLive`), so those are still published as they are in it: make the file again.

`packages/transfer/src/go-live.ts` decides it for an import into Main and one into a workspace.

**A time in a file** (story `1122`), which only a file written before 0.118.0 has, is left out, whether it has passed or not, and the import says which with their pages: among the notes
of the workspace it goes into, `notes` in `-o json`, and in the back office's answer to an import. The page comes in as it would without it.

**An import staged into a workspace** (stories 695, 793) has no drafts to leave: a page live at the
source goes live with the workspace, and one that was not arrives down and is
named, never dropped, a replace of the whole site included. A page down here stays down unless
a replace brings it back. One live there with a newer draft arrives as it was live. A replace from a bundle of drafts
of an earlier release is refused before anything is taken out: "It carries drafts, not what was
live". An import written straight into Main is as above.

A page with an unfinished draft in Main is left out of the workspace altogether (story `981`), and named in its notes: publishing the
workspace would take the draft live too. The import says so also where nothing else is left to stage. Import it again once the draft is
published or dropped, or answer with the file's (`--resolve-all take-bundle`, or `--resolve <page>=take-bundle`), which gives up
what the draft has in the fields the file holds.

**What the file doesn't mention stays, staged as straight to Main** (story `978`): fields, languages and times
to publish or unpublish, of pages, media and Library items. A language that is live here and not in the file stays live.
A replace clears them, but for [who may see a page](#pages-rules).

**A replace takes down what its file has unpublished** (story `836`): a page, a Library item, or
one language of either that is live here and not in the file. A language the file does not name
counts as not live in it, and a mandatory one takes the whole page with it, as unpublishing does.
It is done after the content and the rules are in and before anything is published, in the
import's transaction, and only for what the check named (`taken-down`, `NodePlan.takeDown`).
Pages beneath one taken down stay published as the file has them, and are not reached. One that
is kept as it is here, or is left for approval, is not taken down. Nor is anything by an import
that replaces nothing, or a replace with `publish: false`. A bundle of drafts from before 0.111.0 does
not say what was live: it takes nothing down, and the check names what stays live (`live-not-said`,
`TransferCheck.staysLive`).

**Times to publish and unpublish** become the file's in a replace, with none where it has none, so
nothing taken down goes live again by a time set here. A Library item's travel in the file from
0.117.0 (`manifest.saysLibraryTimes`); a file from before leaves them, but for an item it takes
down. The run records the times it found, and its revert puts back those still to come, unless
they were changed since.

An import's check says which pages would be refused, before anything is
written. It does this by **rehearsing** the import — running it with `publish`
in a transaction that is always rolled back — so the rules, and their wording, are
publish's own rather than a second copy that could drift: an unpublished
ancestor, an unpublished mandatory language, an empty mandatory property. A page
whose parent goes live earlier in the same run is not refused, because in the
rehearsal it has. Each refusal is an `auto` finding, `publish-refused`: it never
holds an import up. The rehearsal runs only once nothing is outstanding, since
the import would stop before publishing anything, and media files are not placed.

### The lock

Six writes in `DocumentRepository` take the content-tree lock, and neither lock
manager survives re-entry: the SQLite one is a promise queue that would wait on
itself for ever, and the Postgres one acquires inside its own `transaction`.
Transactions *do* nest — both implementations join an enclosing one — so this is
only ever about the lock.

`DocumentRepositoryOptions.inTreeLock` says "the caller already holds it", and
one `#withTree` helper honours it in one place rather than six. That is what
lets an import hold a single lock across many documents instead of taking one
per node.

### What a run records

`content_transfer_run` and `content_transfer_change` (migration 019) record, per
node, the event it was at before the run and the published event it was serving.
That is precisely "the previously-live state", and it is recorded as the run
happens because it cannot be recovered afterwards: nothing distinguishes one
run's `save` events from an editor's concurrent save in the same second, and
once a node exists there is no way to tell that the import created it.
`change_published_before` (migration 123, story 594) holds the same for each language.

`site runs` lists them, newest first. Every import ends by naming the command
that would put it back.

`EventKind` is left alone — `'save'`, `'publish'`, `'rollback'`, `'migrate'`.
Adding a `'transfer'` kind would surface an unknown value in the vendored
Umbraco client's version list, so provenance lives in
`content_transfer_change.event_id` instead. A deliberate divergence.

### Backups

Before an import that writes to Main, which is a site replaced whole and an extension's own
content ([`workspaces.md`](workspaces.md), "What may write to Main"),
`backupBefore` runs first, exactly as `upgrade` does: a backup into `backups/`
named "before site import", which `crombolo restore` puts back (story 637); on
Postgres without `pg_dump` here or in Docker, a refusal without `--backup-taken`
or a configured `CROMBOLO_PG_DUMP`. That is the coarse layer underneath the fine-grained revert,
for the case where somebody wants the whole database back rather than one run
reverted.

Any other import goes into a change, and takes and asks for no backup, on SQLite or on
Postgres (story 1119): Main is as it was until the change is published, and reverting
that change takes it back.

## The revert

`site revert <run-id>` is the existing rollback path driven in bulk.
`DocumentRepository.rollback` already appends the values as of a given event
under a *new* event — history is never rewritten — so putting a run back is:
for each node it touched, bring back and publish what each language was serving, then
roll back to the event it was at beforehand, left unpublished where the two differ
(story 594).

The promise is **the site serves what it served**, not merely that the drafts
match. So a node that was live is republished with the restored values, and a
node that was a draft stays a draft.

Nodes the run **created** are unpublished and moved to the recycle bin, never
deleted — `document.original_parent_id` is set, so a restore puts them back
where they were.

Order matters in three steps, and each for its own reason:

1. anything a *previous revert* recycled comes back out of the bin first, so
   there is a node in the tree to work on;
2. values, then published state **parents before children**, because a published
   node under an unpublished one is unreachable and the repository refuses it;
3. what the run created goes to the bin last, **shallowest first**: the bin takes
   a whole branch, so a deeper node is already gone by the time it is reached.

### Its own dry run

Reverting blindly would discard work, so it checks first and refuses on anything
outstanding:

| Code | Kind | Meaning |
| --- | --- | --- |
| `run-not-applied` | blocking | no such run, or it is already reverted |
| `later-run` | blocking | a later run touched the same content; revert that first, or `--force` |
| `edited-since` | person | somebody saved after the import, or in the recycle bin after the revert that moved it there (story `1017`); reverting discards it. `discard` / `skip` |
| `children-added` | person | nodes were added under one the revert will recycle, and go with it |
| `parent-in-bin` | person | it goes back under a page or folder that is in the recycle bin now. Take that out first, or `skip` |
| `type-gone` | person | it would come out of the recycle bin with a type that is gone, and that the revert doesn't bring back (story `1041`). Bring the type back first, or `skip` to leave it there |
| `moved-since` | person | a media item, Library item or folder it made or moved was moved elsewhere since (stories `1022`, `1018`). `discard` moves it to the bin, or back where it was, and `skip` leaves it there, with what is in it |
| `place-left` | auto | what it moved stays where it is, as what it was in has been deleted or is in the recycle bin (story `1018`). A blueprint made again goes to the top level where its folder is gone |
| `dictionary-changed-since` | person | words of the dictionary were changed since, which are named (story `985`). `--resolve dictionary=discard` puts them back, `--resolve dictionary=skip` leaves those items as they are |
| `media-file-changed-since` | person | a media item has another file, under the address the import put its own at (story `1140`). `--resolve <key>=discard` puts the earlier one back, and `skip` leaves the item and its file. Answered with `edited-since` where both are asked |
| `file-changed-since` | person | a file of the site the import wrote was changed, deleted or made again since (story `1139`). `--resolve <path>=discard` puts back what was there before the import, `--resolve <path>=skip` leaves it as it is |
| `types-not-taken` | blocking | the site can't take the types as the revert would leave their files, for instance as a type made since needs one it takes away (story `1139`). `--resolve <path>=skip` keeps a file that is needed |
| `type-used-since` | blocking | a type the import brought, and never got to the site's files, is used by something made since (story `1284`). It names up to three. Delete those, then try the revert again |
| `node-gone` | auto | the node has since been deleted outright; nothing to put back |

A Library folder the run made goes to the recycle bin with all that is in it, as one item there, and comes back so (story `1017`). One with something
else in it stays, and what the run put in it goes by itself.

**A type the run removed** comes back with the files, which are put back after the content. So the definitions the revert will put back
are first tried in a transaction that is not kept (`typesReverted` in `packages/server/src/bundle-install.ts`), and `type-gone` is asked
of the types they leave. Where the site can't take them, the revert is refused with nothing changed. They go back whatever
their version while the site's files are the definitions the database has, or those are still what the run left. Without the files, as for a change of people, it is asked of
the types there now.

`children-added` counts only what *somebody else* put there. The run's own
children are going to the bin anyway, and counting them would make reverting any
multi-node import ask for a decision about nothing.

**The dictionary** goes back as a whole, so what was changed in it since is asked about (story `985`). The run's folder keeps the
dictionary as the import left it (`dictionary-left.udt`), to tell what was changed since. A run of a release before 0.117.0 kept
none: every item that differs from what goes back is then asked about. On a hosted site `--force` puts them back, as it takes no
other answer. Uninstalling an extension asks nothing, and leaves the words changed since.
Where words are kept, one changed since stays in what it is in now. If that would go back into the one kept, it stays where it is too, so neither is lost (story `1134`).

**A media file** goes with its item (story `1140`): one told to `skip` keeps its file as well as its fields, and reverting that revert leaves both alone. The run's folder says whose each replaced file is and the
hash of what the import, or the last revert of it, put there (`media.json`), to tell what came since. A run of a release before 0.118.0 has none. It takes the files the item names now for its own, asks nothing, and
otherwise puts its file back. On a hosted site `--force` puts it back. Uninstalling an extension asks nothing, and leaves a file that came since.

### Files changed since

A revert puts back the files its run wrote and removes those it made. Every other file of the site stays as it is, one saved or made
since among them (story `1139`; `packages/server/src/written-files.ts` and `revert-files.ts`).

- **The run's folder says what it wrote** (`written.json`): each file by its path in the site, with the hash of what was there and of what
  the run left, the site's folders and its code apart. A revert writes there what it put back, so reverting that goes by the same rules.
- **A file that is as the run left it** goes back without a question. One that isn't is asked about (`file-changed-since`), by its path:
  `components/blog/card.tsx`, `stylesheets/site.css`, `public/logo.png`. `package.json` and its `bun.lock` are one question, under `package.json`.
- **`--resolve-all`** answers for those asked about. A file named with `--resolve <path>=skip` stays even where it wasn't. A hosted site takes the
  same answers, and `--force` discards what nothing else answers for.
- **`schema/schema.ts`** whose version alone was raised since, as saving a type does, stays without a question.
- **A type is retired only with its file.** The file of a type the import brought stays where an item made since uses it, in a page or a block, with the
  definitions it imports. The revert names them.
- **Where the types can't be taken in at the end,** as when a type file was broken meanwhile, the revert says so and isn't finished. It is finished as one cut short is.
- **Removing an extension with its content** asks nothing. It leaves what was changed since, and names it.

**An import made before 0.118.0** kept no hashes. What it left of a file is read from its change, where that holds the file: types, templates, styles and scripts.
A file its change lists by name alone, a public file or code, is asked about whenever it differs from what was there before the import, and removing an extension puts those back.

### Changed while an import runs

An import lays its files over a copy of each folder it carries, and puts the copy in the folder's place once its content is in. What
was saved to the folder since it was copied stays (story `1284`; `packages/server/src/since-copied.ts` decides, file by file).

| Since the import copied it | An import | A whole replace |
| --- | --- | --- |
| Not changed | the package's | the package's, or gone |
| Changed, added or deleted, and the package has it otherwise | as it is now, and named | the same |
| Changed, added or deleted, and the package has nothing to say of it | as it is now | as it is now, and named |

- **The import notes the hash of each file as it copied it,** in its folder (`importing.json`), so whichever server finishes it can tell.
- **Before its content goes in** it looks at the folders again, under the schema lock, so the database takes in the definitions that will be in the files. Folders that are never still refuse it
  after five tries, with nothing imported.
- **What stayed is named** in the import's answer, in the log and on its change: `crombolo changes <id>` says `left`.
- **Reverting the import** leaves it too, as it does any file changed since.

### Cut short

The content goes back in one transaction, and the files, types, dictionary, code and media files after it. A server or a command
stopped between the two leaves items out of the bin whose types are still gone, which `crombolo content check` names. Such a revert is
finished (story `1064`) by the site's next start, or by reverting the same run again, which says so and reverts nothing else. `site revert --last`
does that too, before it looks for a run to revert.

- **The database says that a revert is to be finished,** in a note written in the content's own transaction (`packages/server/src/revert-progress.ts`)
  and deleted once all of it is back.
- **The folder of the import says how far it got** (`reverting.json`). Each step can be done twice, so one that was done and not noted
  is done again. The answers a revert goes by, such as which words to keep, are kept there too, as they can't be told once some of it is back.
- **What was changed after the revert asked stays,** whatever the answer was, as nobody was asked of it (story `1140`). The dictionary and the hash of each file as they were then are in the folder
  (`asked-<id>.json`, named by the note), and what differs once the revert gets there is left as it is. Its answer names each, as `wordsKept`, `mediaKept` and `filesKept`, and so does the log of a server that finishes it as it starts.
  One cut short by 0.117.0 kept none of that. It finishes as it did where it had begun to move the site's folders, and else leaves the files changed since.
- **The schema lock is held** from before the content goes back until the types and words are, so a server that starts meanwhile waits and then
  finds nothing to finish. Code and media files follow without it, as installing the site's packages can take minutes.
- **Where the import's folder isn't on a server,** as on one of several with its own disk, that server says so in its log and leaves it for the one that has it.
- **One that is still being done is left alone.** Whoever does it writes its host, process and start time in the folder, as SQLite's locks hold within one
  process. A process that is gone, or one of another host after an hour, is taken for stopped.

**An import or a replace** (story `952`) is the same: its content goes in in one transaction, and its files, code, site data and domains after it.

- **A plan of all of that is in the import's folder first** (`importing.json`, and `site-data.sealed` for the site data, encrypted with the site's secret key),
  and the content's transaction notes that there is one (`packages/server/src/import-finish.ts`).
- **Stopped before the content is in,** nothing of it stays: the next start deletes the media files it had placed, puts back those it had replaced, and removes its folder.
- **Stopped after,** the next start finishes it. A server that is running does the same within a minute, for a command that was stopped beside it.
- **Its folder is needed for that.** An import run in a container of its own has to keep `.crombolo/transfer` of the site's folder until it has ended. Killed before that, with the
  folder gone, it can't be finished.
- **It is finished before anybody reads the site's definitions** (story `1284`): its types are in the database and not in the files until then. A publish, a save of a type, a language or a file, and
  `crombolo types sync` put its files in first, where its folder is on that server. `packages/server/src/import-first.ts` decides.
- **With its folder gone, what would change the definitions is refused,** and says that the import was cut short and what to do. Pages, and workspaces without definitions, are published as before.
  Importing the same package again, or reverting the import, ends that. It does so too on a running server that holds its files back because the import raised the version of the types, where they are otherwise as they were before the import.
- **Reverting one whose types never got to the files** takes those types out of the database. Where something made since uses one, the revert is refused and names it: delete that, then try again.
  A page of the import that the revert is told to leave (`skip`) keeps its type too. The revert's answer says so (`typesKept`), that its file is missing, and that importing the same package again puts it back.
- **An import that replaces the whole site clears what it left** (story `1295`). So does the same bundle again, where that goes straight into Main as a site's first content does. An ordinary import goes into a workspace since 0.118.0, and publishing that clears nothing. Its files are in with the later import's, so the
  later one ends the earlier, and names it in its answer and the log. One that is refused, or cut short itself, clears nothing. An import made without the
  code, the files or the schema doesn't clear one that had them.
- **One stopped while the site's folders were being swapped is swapped through first** (story `1322`), before another import looks at the site's files: until then the site's own are in its folder alone.
- **An older import never puts its files over those of a later one that clears it,** though its folder comes back. It waits while the later one is still to finish.
- **An import so cleared can still be reverted,** once the later one is. Its content goes back. Its files never went in, so none are put back, and no file that another import put in is changed.
- **Reverting an import that isn't finished ends it** (story `1322`), in the transaction that puts its content back. No server puts its files in after that, though its folder comes back,
  and the next start takes out of the folder what was staged there. A revert that is refused leaves the import to be finished.
  - **The revert looks at the files under the schema lock** then, not before it, as a server may be putting them in. One stopped while the site's folders were being swapped is swapped through first, and then taken out.
  - **Whoever is still installing its code** is waited for, outside the lock and as long as a write waits for one. After that the revert is answered as busy, with nothing reverted. A process of another host is taken to be at it for an hour, as above, where its folder is on both.
  - **Reverting that revert** brings the content back and not the files, as they are gone by then. Its answer says so (`filesMissing`), and importing the package again puts them in.
  - **One that 0.117 reverted** is ended by the next start. It is told by its run, which says in the revert's own transaction whether the import stands. One whose revert was reverted since stands, and is finished.
- **Another site can take one that was ended so as a change** (story `1322`), and it names only the files that it put in: one the later import put in is the later one's. Components and definitions that went in before the site listed them are in a change between the two, as files changed outside the back office are. How far it got is told by the
  site's list of its files and by the import's folder. Where that folder is gone and only some of the code may have been in, each code file that the site has is named, to be moved with the site's files.
- **Until then `crombolo health` says so,** under “Work cut short”, for an import and for a revert, and names the folder that a server needs to finish it.

### A revert is itself a run

It is recorded like any other, so it can be reverted in turn — and that is more
than restoring values: the run records `recycle` as the action for a node it put
in the bin, so reverting the revert knows to bring it back out rather than only
rolling its values forward. What it takes *out* of the bin it records as `unrecycle`, so that goes back in.

It can go on, there and back, any number of times (story `957`, [changes](changes.md#reverting-a-revert-story-957)). The folder of the import keeps both sides: what the import
replaced, and what its revert took out (`reverted/`, `dictionary-reverted.udt`, `media-reverted/`, `code-reverted/`). So a revert of the revert puts back the files, types, dictionary,
media files and code of the import as well as its content, and asks the rights the first revert asked. Before 0.117.0 it put back the content alone.
Of an import reverted by such a release only the site's folders were kept, so its dictionary, media files and code stay as they are.

## The dictionary

`schema-as-code.md` leaves the dictionary in the database — translators work
in production, where `schema/` is read-only — and promised these two commands as
how a lower environment gets the translations:

```
crombolo dictionary export --out <file.udt|file.ts> [--key <name|uuid>]
crombolo dictionary import <file.udt|file.ts> [--dry-run]
```

A `.udt` is Umbraco's own, so a file exported from an Umbraco site imports here
and the other way round. Items **upsert by key**, so running an import twice is a
no-op, and an item translated here keeps any language the file does not carry.
A translation for a language this environment has not got is **skipped rather
than refused** — Umbraco's behaviour — but the command says which, instead of
dropping it silently.

The implementation is shared with the Management API endpoint rather than
duplicated: `importDictionaryUdt` in `@crombolo/server`, which the adapter now
calls too.

### Where translators work

A translator works in Main, as before, or in a workspace (story 392): there the
dictionary is the workspace's own until its publish, and its site shows the translations
it holds. An item translated on both sides is a conflict, settled by choosing one. On a
site that takes its content by change (`CROMBOLO_CONTENT=locked`), the dictionary is
read-only: it is translated where the content is made and arrives with the change
([`changes.md`](changes.md), "Between sites"). The commands below still carry it between
sites outside a change.

### The dictionary as a file

`.udt` is for carrying a dictionary between sites, and nobody writes it by hand.
A `.ts` file is for that (stories 168, 504), chosen by its extension, read and never
run. An object is an item, and inside it a string is a translation and an object is a
child:

```ts
import { dictionary } from '@crombolo/crombolo/content'

export default dictionary({
  Nav: { 'en-US': 'Navigation', 'fr-FR': 'Navigation', 'Nav.Home': { 'en-US': 'Home', 'fr-FR': 'Accueil' } },
})
```

- **A name is the item's whole name,** not a path: names are unique across the
  dictionary, so `Nav.Home` above is one name, quoted for its dot.
- **Items match by name.** A new item's key comes from its name, so two sites
  built from one file share keys. Renaming a key in the file makes a new item
  and leaves the old one, and the output says what it created.
- **It adds and changes, and never deletes.** A language the file does not name
  is kept. An item the file places under another parent moves, so a top-level
  item in the file moves that item to the top; `--dry-run` shows moves.
- **A file with a problem applies nothing.**

One translation at a time, and finding what is left:

```
crombolo dictionary set <key> --culture <iso> <value> [--parent <name>] [--dry-run]
crombolo dictionary list [--missing <iso>]
crombolo dictionary rename <name> <new-name> [--dry-run]
crombolo dictionary move <name> --parent <name> | --top [--dry-run]
crombolo dictionary remove <name> [--children] [--dry-run]
```

An import never deletes, so these do what it leaves (story 591). `rename` keeps the
item's translations and refuses a name another item has; a template naming the old
name shows it as written until it is changed too. `move` takes the items below with
it, and refuses a place below itself. `remove` refuses an item with items below it
unless `--children` says they go too, and names each one it removes.

`set` makes an item that does not exist, under `--parent` or at the top, and
leaves one that does where it is. It refuses a language the site has not got,
where an import skips one. `--missing` lists items with no translation in that
language, or an empty one.

Each change is listed by `crombolo changes` and reverted with `crombolo revert <change>`, here and with `--profile`
(story 864, [changes](changes.md#direct-edits)). `-o json` gives its id as `change`.

Every command here tells running servers in the transaction that writes, so a
change shows without a restart. A dry run is the write itself, undone, so it
reports exactly what would happen.

`content/dictionary.ts` is the same format among a site's content files
(`docs/bundles.md`, "Content files"), and so is a checkout's `dictionary.ts`. A
language the site has not got is a finding there.

## Findings

Transfer findings share the `change_report` table, endpoint and dashboard with
the pre-upgrade check, in the same three kinds — `blocking`, `person`, `auto`.

The table was `upgrade_report` until migration 018. Sharing it needed two more
columns, because **a run resolves whatever it no longer reports**: without
`source` (`upgrade` | `transfer`) a content check would resolve every open
upgrade finding, and a development boot — which writes its own check at startup —
would silently wipe a transfer report on every restart. `scope` narrows it again
to one bundle, so two campaigns can be checked side by side.

The renaming of a table is not an expand step, and the lint that says so is right
in general: the rule keeps the previous release's code able to read an upgraded
database. At 0.x there is no deployed node to protect and `upgrade_report`
shipped in the same pre-release line, so the exception was taken deliberately
and comes off at 1.0.

### In the backoffice

A check records the import as **pending** (migration 036, `transfer_pending`):
where the bundle was found — a package the site depends on, or a directory on
this server — and what the check was asked to do, such as placing it under a
node or publishing. An install from the Packages section that the check refuses
is recorded the same way. The Upgrades and imports dashboard lists each pending import under
its bundle's name, and offers each finding the answers its code allows
(`choicesFor`, beside `resolutionsFor`, so the two lists stay in step):

| Finding | Offered |
| --- | --- |
| `local-edit` | use the incoming version, or keep this site's, for that property; or leave the item out |
| `local-trashed`, `name-collision`, `missing-blob` | leave the item out |
| `unresolved-reference` | use the incoming version, or leave the item out |
| `move-refused` | keep it where it is, or leave the item out |
| `missing-blob` | also: import even where a media file is missing, for the whole bundle |

A blocking finding offers nothing to choose: it needs a deployment or a change
to the site, and the dashboard says so. Choosing records the answer in
`transfer_answer` against the node and property handle, exactly as
`--resolve <key>/<handle>=<choice>` would, and re-checks at once, so the finding
resolves and the counts move. An answer can be taken back. **Import** is offered
once nothing is outstanding; it runs the same `installBundleContent` the CLI
does, re-checking inside the lock, and shows what it created, updated and
published, and anything publish refused. It goes into a change, so no backup is taken
or asked for. A successful import clears what was pending.

The answers are stored in the database, not written beside the bundle: an
installed bundle lives in `node_modules`, which a redeploy replaces and which
other nodes do not share. At import they sit between the bundle's own
`resolutions.json` and anything given on the command line. **Download answers**
returns the `resolutions.json` that `--save` would write for the same choices,
to commit with the bundle so the next environment needs no answers.

The actions, and the answers offered, are for users with the Packages section,
as installing a bundle is; everyone with Settings still sees the findings.
`tests/transfer-dashboard.test.ts`.

## Commands

```
crombolo site export --subtree <path|uuid> [--root …] --out <dir>
                        [--only] [--drafts] [--with-blueprints]
                        [--include-content [--with-media] [--allow-content-unencrypted]]

crombolo site export --subtree … [--name <npm name>] [--package-version <version>]

crombolo site apply [<pkg>]         a package directory, a .tgz, a bundle this site depends on,
                                      or `.` (the default) for this site's own content files
                        [--under <path|uuid>] [--resolve <key>[/<alias>[@<culture>]]=<choice>]
                        [--resolve-all <choice>] [--allow-missing-blobs]
                        [--workspace <name> [--new]] [--label <text>]
                        [--no-schema] [--no-files]  decline a section the bundle carries
                        [--replace-files]           allow replacing files this site has
                        [--dry-run [--save]]        the check alone; --save writes the answers
                        [--profile <name> [--env <id>] [--structure]]  apply it on another site
crombolo site runs    [--limit N] [--profile <name> [--env <id>]]
crombolo site revert <run-id>
                        [--resolve <key>=discard|skip] [--resolve-all <choice>]
                        [--force] [--backup-taken] [--profile <name> [--env <id>]]

crombolo dictionary export --out <file.udt|file.ts> [--key <name|uuid>]
crombolo dictionary import <file.udt|file.ts> [--dry-run]
crombolo dictionary set <key> --culture <iso> <value> [--parent <name>] [--dry-run]
crombolo dictionary list [--missing <iso>]
crombolo dictionary rename|move|remove <name> …

crombolo content publish <path|uuid>
                        [--workspace <name> [--new]] [--descendants] [--culture <iso>]...
crombolo content unpublish <path|uuid>
                        [--descendants] [--culture <iso>]...

crombolo start --bundle <pkg>
                        [--owner <user>] [--workspace <name> [--new]] [--label <text>] + the check flags
```

`--only` takes the named nodes without their descendants.

`content publish` is the other half of a drafts-first import: the content lands
in one step and goes live in another, which is what a cut-over wants. A publish
can be refused per node — an unpublished ancestor, an unpublished mandatory
language, an empty mandatory property — so the whole selection is checked before
anything is written and refused together, rather than leaving half a branch
live. A node the same run is about to publish does not count against its own
children. A page has no time of its own (story `1122`): `crombolo workspace publish
<name> --at <when>` publishes a workspace at a time.
`content show` says the language, segment and environment of each value (story 1038). Each of these, and the `dictionary` commands, acts on a hosted site with
`--profile` (story 831), as the person signed in there.

`start --bundle` applies a bundle before the site serves anything, which is how a
container can bring its own content with it, and how a bare site becomes a whole
site from `crombolo site build` (story 164): a bundle that carries schema and
views is installed as `site apply` installs it, and the server boots again
to load them. A starter template's content is its content files, applied by
`start --bundle .` ([`bundles.md`](bundles.md#content-files)), and by a plain `start` on a new
site's first boot (story 537). It imports **once per bundle** —
an import run still standing here means this site has that content already, so a
restart is a query and a line in the banner — and a refusal stops the boot rather
than serving a site missing the content the command line asked for. The import
runs after the schema sync, which is what gives the bundle its content types.

### What travels, and what did not

Two things a bundle carries were being dropped on import, and are not any more:

- **Sort order.** Nodes arrived in the order the run happened to create them, so
  a site's navigation came out shuffled. The nodes a run creates are now placed
  among their siblings where the bundle has them, and those already there keep
  their order among themselves (stories `947`, `984`).
- **Media types.** A media node's type is a different object type, and both the
  check and the importer resolved content types only among content types — so
  any bundle carrying real media was refused with `missing-content-type` for a
  type the destination had all along. Both now ask the media repository too.

### Media

`--with-media` carries the bytes. Each media file is written to `media/<key>`,
the integrity hash covers it, and the import puts it into the destination's
store under the same key — through the `MediaStore` interface, so it lands on a
disk, in a bucket or in a container according to what that environment uses, and
the value that already names `/media/<key>` finds its file.

**`media.json`** lists every media file the content names, carried or not: key,
size, etag, owning node and, for a carried file, its URI,
`bundle://<bundle id>/media/<key>` (key segments percent-encoded). It sits at
the package root and the integrity hash covers it. `bundle.json` cannot list
the files, because it holds the hash, so it only names `media.json`. The URI
names the bundle, so it means the same wherever the package is copied, and the
reader refuses one that points anywhere else: another bundle, or a scheme such
as `https:` (fetching from outside the package is a later story). A file under
`media/` that `media.json` does not list is refused too, so a file added after
the export is caught as surely as one edited.

**A file belongs to an item the bundle carries** (story 490). Each entry's owning node
must be one the bundle holds, and that node's values must name the key; otherwise the
bundle is refused as it is read (a sealed one once its values are open). At the
destination, before anything is written, each carried file is compared with what the
store holds under its key:

- a key the store has not got is placed;
- the same bytes are left alone;
- other bytes are **replaced** only when the same item, by its key, names that file
  here already. The dry run lists each (`REPLACED media/<key>`), and the file as it was
  is kept in the run's backup folder (`media/<key>`) first;
- other bytes that belong to another item, or to none, refuse the install, naming the
  files. No flag allows it.

**Staged, a file with other bytes is never put over the one here** (story 1120). It takes an address made from
its own bytes, so its item changes with it: what is live stays until the change is published, and reverting the change
brings the old file back. `mediaApart` in `packages/server/src/bundle-media-files.ts`.

**Media in languages** (story 581). Each language's file is at its own `media/<key>`, and its entry
in `media.json` has its `culture`; an entry without one is the item's only file. Fitted to the site
it arrives at, before anything is written:

- media in no language, as every release before 0.113.0 wrote it, is the default language's where
  the type here varies;
- media in one language alone is the item's own where the type here does not vary; in several, it is
  refused, naming them;
- a language this site lacks is refused, and so is a property in each language that is shared here. One
  shared there and by language here is given to each language the item has;
- another default language changes nothing: each file stays its language's.

An import adds and replaces languages and takes none away; a replace of the whole site does. Reverting
one takes away the languages it added.

An import that is refused or fails after its files landed removes the ones it placed
and puts the replaced ones back. `site revert` puts back the files its run replaced,
from the run's folder, for as long as that folder is kept, and reverting that revert
replaces them again (story `957`).

Media permissions travel with their files: public/private policies, selected
member groups and individual-member UUID grants (story 204). Member keys stay
the same even when people are omitted; an absent member gains no access.
Imports preserve these restrictions rather than applying the site's defaults.

Whether a file is carried is decided by the writer, from the bytes the exporter
managed to read, not by the flag: a key the source store has not got is reported
and listed without a URI, so the manifest says what is true. At the
destination, a carried file needs no check, and one that is *not* carried is
looked up in the local store — `missing-blob`, a person's decision, which
`--allow-missing-blobs` answers.

Without the flag the bundle carries no media file, and the export says so
rather than leaving it to be discovered at the other end. `--with-media` needs
`--include-content`: a media file is content, and is sealed with the values.

### Still open

- **The down direction.** `crombolo clone --anonymise` (story `100`) is `site
  export --anonymise` fetched from a remote (`107`, `108`); the sanitising it needs is
  the one below. `pull --anonymised` already brings a hosted site's content anonymised
  (story 478).

## A whole site in one file

Stories `104`–`106`. A bundle with **every** section and every node is a whole
site, and moving one is two commands:

```bash
bunx crombolo site export --out site.tgz     # [--with-media] [--drafts] [--with-site-data] [--anonymise]
bunx @crombolo/cli@latest start --from site.tgz  # in an empty folder: scaffold, bun install, import, serve
bunx crombolo site import site.tgz --replace        # or replace a site that already exists
```

**The file** is the bundle format — a private npm package, `.tgz` — with three
manifest fields beyond the usual:

| Field | Means |
| --- | --- |
| `scope: "site"` | a whole site: `import` replaces with it, and refuses to replace with anything else |
| `media: "omitted"` | written without `--with-media`, the default since story 195: importing it needs `--allow-missing-media`, so arriving without the files is a decision |
| `requires` | the server bundles the site wires, by package name and version, leaving out the packages the installation lists as `hostProvided` (story 177); an import refuses while one is missing or older here |
| `changesManifest` | `changes.json` (story 731): `{ "held": [keys] }`, every change the site holds, sorted, inside the hash; an import holds them too ([`changes.md`](changes.md), "Between sites"). A file from before 0.108.0 has none: it imports holding none, and the import's `bundle.changes` is `null` |

`provenance.cmsVersion` records the CMS that wrote it, and the package's peer range
(`>=` that version) is what makes an older CMS refuse it with the version named.

**What it carries:** the schema directory as it stands (every definition, member
types and forms included), every component, stylesheet and script, the whole
dictionary, every document, media item, element and blueprint with their values
(published by default, `--drafts` for the latest), and the media files. It never
carries domains, the secret key, sessions, tokens, external logins, form entries
or anything in the recycle bin. A bundle picked in Packages → Created carries
only what was picked, forms, approval workflows and user groups among it, with
what they need ([`bundles.md`](bundles.md), "The Bundle Editor"). Content travels in the open, and the
site's own tables only with `--with-site-data`, sealed under a passphrase. People never do (story
478): members and users move in their own files.

**The changes it holds** travel with it, anonymised or sealed: `site export` says how many
(`changes` in its `-o json`), and `site import`, `start --from` and `pull --from` into a folder
say "changes  holds the N change(s) <site> held", or "changes  not known" for a file from an
earlier release, which they import as before. An older CMS refuses a newer file by its
package's peer range, as for any other change to the file.

**It streams.** `exportSite` (`packages/server/src/site-file.ts`) writes the
tarball as it goes (`TarballWriter`, `tar.ts`): each media file streams from the
store (`StoredFile.stream()`, implemented by the file system, S3 and Azure stores)
into the gzip, and the integrity hash is computed as files pass in the path order
`bundleIntegrity` defines, so it matches what the reader recomputes. Only the small
files are held. The file is written to `<out>.partial` and renamed once complete.
`extractTarball` reads one back the same way, and `site apply` (with or
without `--dry-run`) accepts a `.tgz` too, unpacked under `.crombolo/transfer/incoming/`.

**`--anonymise`** runs `sanitise` (`packages/transfer/src/sanitise.ts`) over what
was gathered, before anything is written: back-office users are removed (the
destination makes one fresh administrator), members become placeholders — type,
groups and approval kept, name, username and email replaced, password and values
gone — and every email address in content, people and the dictionary is replaced,
the same address by the same `person-N@example.invalid` each time. Code and schema
are left alone.

### Site data

Story `189`. The site's own tables and each wired bundle's
([`data-model.md`](data-model.md#custom-tables)) travel in a whole-site file
only with **`--with-site-data`**, and like people they travel sealed, so the
flag needs a passphrase, under `--anonymise` too.

- **The files** are `data/<owner>/<table>.json`, a JSON array of rows read
  through the owner's handle (timestamps as ISO text), each sealed. The
  manifest's `siteData` block lists every table with its row count and path,
  never its contents; a public package may not carry `data/`. Only owners
  already set up are read.
- **`--anonymise` is default-deny.** The site's `database.anonymise` and a
  bundle's `crombolo.anonymise` in its `package.json` name, table by table,
  what may travel:

  | Rule | What travels |
  | --- | --- |
  | `'keep'` | the table as it is |
  | `{ column: 'member' }` | a member's key, only when that member travels as a placeholder; otherwise null |
  | `{ column: 'email' }` | the stand-in the same address gets everywhere else in the file |
  | `{ column: 'scrub' }` | null, or for a column that cannot be, its type's empty value (`''`, `0`, `false`, `{}`) |
  | no rule | nothing: the table travels empty, and the export names it |

  A table with column rules keeps its other columns. A rule naming a table or
  column that does not exist, `member` on a column that cannot be null or hold
  a key, `email` on one that is not text, or `scrub` on a required uuid or
  timestamp, refuses the boot (the site's) or the bundle's validation.
- **The import** writes it back after the content commits, owner by owner, in a
  transaction on each owner's handle: every table the owner has here is
  emptied, children first, and the file's rows go in, parents first and one
  row at a time. Owners, tables and columns this site does not have are skipped
  and listed; an owner that fails is rolled back and reported without undoing
  the content. `site revert` does not bring site data back: the
  pre-import backup has it, and the command says so.
- **A pull** carries site data as it is, or anonymised under the rules with `--anonymised`
  (story 478); a pull carries no members, so an anonymised one leaves every `member` column
  empty. A push does not carry it, as it carries no members.
- **Limits.** Every table is held in memory while it is exported, so tables of
  millions of rows want a streaming follow-up; rows within a table go in in no
  particular order, so a table that references itself may refuse them; a SQL
  step's identity columns are not moved past the imported rows.

### Replacing a site

`crombolo site import <file>` first prints what would change — what the file brings,
what this site has that the file does not, and the files that would go — and
changes nothing without a mode:

| | Content and media the file lacks | Files the file lacks |
| --- | --- | --- |
| `--replace` | recycled, so a revert brings them back | removed, kept for the revert |
| `--replace-all` | deleted | removed, kept for the revert |

**What the file keeps is never recycled or deleted on the way** (story `985`). A page, media item, Library item or folder
the file has, below something it lacks, is moved out of that first, to where the file has it, so its history stays. The
revert moves it back once what it was in is out of the recycle bin. After `--replace-all` that is gone, so it stays where
the file put it.

**Folders of the Library and of blueprints go too**, and are counted with the rest (`leaving`, `element-folder` and
`blueprint-folder`). A Library folder goes to the recycle bin with what is in it. Blueprints and their folders have no
recycle bin: `--replace` keeps each whole with the run, and its revert makes them again.

Two media or Library items of one name don't stop a replace, and a value it is about to clear isn't checked for faults.

Neither touches this site's members, users or their groups (story 478), and `--replace-all`
no longer asks that the file carries an administrator.

**Member types, user groups and workflows** belong to the whole site, so a replace of a site in
use leaves them as they are, with the answers members gave (story `1222`): the file's don't come
in, and the site's are not among the files that would go (`replacingWith`, `site-replace.ts`).
Those the file has otherwise are in the answer as `left`, by kind, name and how they differ:
`differs`, `only-here` or `only-in-file`. Two files that say the same but are written otherwise count
as differing.

- **In use** means that it has a member, or a page. A site's first content, on one with no member,
  still brings the file's, and keeps the workflows here that the file lacks.
- **Where one of them needs what the file lacks,** a workflow a page type say, or a member type a
  data type, the replace is refused and nothing is changed. The check says it first, in its `problems`,
  and is not `clean`. Each is named by its own name, with the name and path of what it uses
  (`neededHere`, `sites-own.ts`).
- An import laid over the site still brings them. A workflow it changes is synced into Main as it
  applies, so its `onChange` reaches the requests waiting under it, a workspace's included (`674`).

A file's schema is the site's schema files as they stand. Where the site has none, an export
writes them from its database (story `427`): content, media and member types, data types,
languages and approval workflows, at the database's version, the manifest saying so
(`provenance.schemaFrom`). The site is given the same files, in its schema folder and store,
and its schema state is marked with their hash, so a node starting from them applies
nothing. It is not where its schema is not writable, where its store holds files, or where
its database was last synced from files this node lacks (`site-schema.ts`); the export then
carries the schema and says why. The site's own files under `components/` stand for the
database's: a workflow file the site has is carried as it is, and the database's workflows
only where the site has none of its own (`besideOwnFiles`, story `689`). A bundle carrying
any file twice is refused as it is written, since it would be listed and hashed twice.

Both take the file's schema whatever its version (story `424`): older than the site's, or
the same version with other definitions, as well as newer. The types the file lacks are
retired and the site's schema version becomes the file's, lower though it may be. An
import that is not a replace still refuses both. The check before a replace says so
(`summary.schema`: `from`, `to`, `retiredTypes`), and `crombolo site import` prints it. A
file with no schema at all is held to the version rules as before: it is taken where the
site has no schema files either, and refused, saying the file carries no schema, where
the site is at a schema version of its own, since it would retire every type. A replace stays only where the site's schema is kept: in its schema
store, which the replace publishes to, or in a folder that outlives the node. A node that
starts again from newer schema files of its own, as one with its schema in its image
does, applies those over the replace; deploy it with the replaced schema.

`--replace-all` asks for the site's name typed back (or `--yes`), and refuses
outright when the file carries no enabled back-office administrator. Both take the
file's side of every difference, make each node's values exactly the file's, and
publish what the file says was live. Neither touches domains: `domains.ts`, when
the site has one, is re-applied afterwards; a domain bound only in the backoffice
to a page the file does not carry goes with that page. A site that others are copied
onto should declare its hostnames in `domains.ts` for that reason
(`tests/site-replace.test.ts` › "hostnames").

**What the file carries comes back out of the recycle bin** (story `476`). A replace
recycles what its file lacks, so a site replaced with another's file and then with its
own earlier one finds its pages in its own recycle bin. A replace takes each one the file
carries back out, parents first, to the parent the file gives it, and then writes it as
any other node; an ordinary import still refuses it (`local-trashed`). A page of another
type under the same key is still refused, since the replace is about to retire its type.
The check before a replace counts them (`summary.restoring`, by kind), and `crombolo site
import` prints them. The run records each as `unrecycle`, so `site revert` puts it back
in the bin, and reverting that revert takes it out again.

**What the file has unpublished is taken down** (story `836`), with its times to publish: see
[above](#drafts-and-what-publishing-an-import-means). The check counts what is live here and would come down
(`summary.takesDown`), and `crombolo site import`, `pull` and `push` print the count and up to 20 by name,
with the languages where it is some of them; `-o json` has them all. What stays for the people it is for is printed the same way (`rulesLeft`, story `978`),
and so is what it leaves of the whole site (`left`, story `1222`): each member type, user group and workflow that the file has otherwise. A `push` to a hosted site asks it (`push-check`).
One on a release before 0.117.0 leaves them live, and the command says so before it sends anything.

**A page the file keeps is never left without its sign-in or no-access page** (story `816`). It is
asked once the file's pages and their rules are in, so the file may give a page another; otherwise
the replace is refused, naming the page, and nothing is changed.

**All or nothing.** Every import — a replace or an ordinary `site apply` — now
runs in three phases (`installBundleContent`):

1. **Stage.** Each carried section is written into a copy under
   `.crombolo/transfer/pending-…/next/` — overlaid onto the site's directory for an
   ordinary import, the file's alone for a replace — and the media files are placed
   under their own keys.
2. **One transaction:** the prune, the schema sync against the staged copy, the
   dictionary and the content. A refusal anywhere rolls all of it back.
3. **Swap.** Once committed, each staged folder's contents move into place, and
   what they replace is kept under the run (`previous/`). Contents move rather than
   folders, since a site folder can be a mount point.

**Whether it moved the schema** (story `453`). The result's `schema` is `{ before, after }`,
the id of the current schema state (`currentSchemaState`) as the import began and as it
left it, or `null` where there is none. They differ when the import changed a document,
media or data type, and are equal when it changed only content or files: nodes running
before an import that moved it serve the old schema until they take the new one, so a host
can restart them when, and only when, the two differ. The field is optional; a refused
import answers it too, with the two equal.

A failure before the swap leaves the site's files untouched and deletes the media
files it placed. A schema type the file names by a key this site has never had,
for an alias it has, is that same type: the sync keeps the row's key and writes it
into the file, as it already did for properties, so two sites whose types were
created separately can replace one another.

**Reverting** (`site revert <run>`) puts the content back as for any import —
recycled nodes come out of the bin — then puts back the files it changed
("Files changed since"), re-syncs the schema and
restores the dictionary as the run found it (`revertSections`). What
`--replace-all` deleted is not in a run; it is in the backup taken first.

**Starting from a file.** `start --from <file>` refuses in a folder that already
holds a site. Otherwise it scaffolds one as `init` does (named from the file),
runs `bun install` (`--no-install` skips it), creates the database — printing the
new administrator's password once — imports the file as a replace, and serves
without resetting that password. A file carrying people asks for their passphrase.

## Hosting

Story 319. A platform that runs sites, and authenticates every site bundle it
accepts itself (deploy tokens, its own sessions, moves and copies between
environments), applies one without a signer the site trusts by vouching for it:

```ts
import { contentImport } from '@crombolo/crombolo/host'

await contentImport(config, { bundle: dir, backupTaken: true }, { vouchedBy: 'host' })
```

- **What it skips:** the signer check. A production site takes the bundle unsigned,
  and its result's provenance is `vouched`.
- **What it keeps:**
  - the downgrade check, with the host as the signer: a version older than one
    already vouched for under the same package name is refused unless
    `allowDowngrade` is given;
  - the value-migration gate;
  - every other check an import runs.
- **What it records:** the run's `signed_by` is `host`, and `site runs` lists it
  as vouched for by the host.
- **Only from code in the process.** Vouching is an argument, never part of the
  input. The remote protocol, the transfer dashboard and the back office's install
  never pass it, and `tests/vouch-boundary.test.ts` fails if one does. A request
  carrying `provenance` or `vouchedBy` is weighed for its signer like any other.
- **The host's responsibility:** a host vouches only for a bundle it authenticated
  itself. Vouching for one it took from a request it did not check gives that
  request the signer check's place.

The site's own content files are applied with `{ vouchedBy: 'site' }`: they are built
here, so they skip the downgrade check and the value-migration gate as well.

## Moving content between environments

A deploy promotes files, never content. Moving content is a separate, explicit
act producing a **bundle**: a private npm package holding one JSON file per node
plus a manifest, reviewable in a diff, committable, and carrying no integer ids —
only keys and aliases (`docs/content-transfer.md`). There is no connection between environments and
no credentials for one stored in another; the bundle travels as a file does.

```bash
# where the content is
bunx crombolo site export --subtree "/Campaigns/Autumn 2026" --out bundles/campaign-x
bunx crombolo site export --subtree 9a1f3c2e-… --only --drafts --out bundles/one-page
bunx crombolo site export --subtree "/Campaigns" --include-content --with-media --out bundles/campaign-x
                                      # values and media bytes, sealed: the bundle is self-contained

# where it is going: read-only, and non-zero while anything is outstanding
bunx crombolo site apply bundles/campaign-x --dry-run
bunx crombolo site apply bundles/campaign-x --dry-run --under "/Campaigns"
bunx crombolo site apply bundles/campaign-x --dry-run --resolve-all take-bundle --save

# apply it: re-checks, backs up, then writes in one transaction
bunx crombolo site apply bundles/campaign-x
bunx crombolo site apply bundles/campaign-x --label "autumn campaign"
bunx crombolo site runs

# going live, separately from landing the content
bunx crombolo content publish "/Campaigns/Autumn 2026" --descendants --workspace "My changes" --new
bunx crombolo content unpublish "/Campaigns/Autumn 2026" --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

`--root` and `--under` both take a path by name or a uuid (`--under` also the path something
in the recycle bin had, to say so), and the resolved uuid
is what lands in the manifest, so the artifact is identity-stable either way. A
published node carries its **published** values — what the site actually serves —
and an unpublished one carries its draft and says so. Each page also carries its
rules: who may see it, and the tracked redirects from the
URLs it used to answer on, which the import re-creates once every node exists.
Redirect rules declared in `crombolo.config.ts` or added by hand in Settings stay
where they are. Members and users never travel in a site file (story 478); nothing true of
exactly one environment travels at all:
domains, tokens, sessions, external logins, webhooks (story 708).

`--dry-run` is the check alone, and the check runs before every import too: nothing is written
until the conflicts have been named and answered. It sorts each one into
**blocking** (the destination cannot honour the bundle — deploy `schema/`, or
re-root it), **needs a person** (importable once somebody picks `take-bundle`,
`keep-local` or `skip`) or **automatic** (what will happen, said out loud).
`--save` commits the answers to `resolutions.json` beside the bundle, by node
key and property, so a decision made once promotes with it rather than being worked out again
in every environment. Findings land in the **Upgrades and imports** dashboard under the
bundle's own scope, so two bundles in flight do not resolve each other's.

`site apply` re-runs the check inside the content-tree lock, backs up as `upgrade`
does, and then writes in **one transaction** — so a failure anywhere leaves
nothing behind. Documents and elements arrive as **drafts** for a person to
publish; media is live as soon as it lands. `publish` publishes what the
bundle says was live at the source, parents first. A command's import is staged instead
([above](#what-a-workflow-covers-story-695)). Values are applied as an
**overlay**, so a bundle carrying `title` cannot empty `summary`, and importing
the same bundle twice writes nothing the second time.

Each run is recorded with, per node, the event it was at and the event it was
serving, so `site revert <run-id>` can put the site back: values restored,
the published state restored (a page that was live goes live again with the old
values; one that was a draft stays a draft), and nodes the run created
unpublished and moved to the recycle bin rather than deleted. It refuses to
discard an edit somebody made since, or to revert a run a later one built on,
until told to; and to leave a page without its sign-in or no-access page (`access-page-used`,
story `816`; `access-page-gone` where they were deleted for good), or to show what it puts back to more people than before the import (`opened-since`, story `955`,
[changes](changes.md#who-may-see-what-comes-back)), whatever it is told. `--resolve <key>=skip` leaves that one page as it is and reverts the rest. The revert is itself a run, so it can be reverted in turn. Two imports of one page are reverted one after the other, last first, with no `--force` (story `956`).

```bash
bunx crombolo site runs
bunx crombolo site revert 5192ca80-…
bunx crombolo site revert 5192ca80-… --resolve-all discard   # over later edits

# the dictionary stays in the database, so it moves on its own
bunx crombolo dictionary export --out dictionary.udt
bunx crombolo dictionary import dictionary.udt
```

Site-authored value migrations live in `schema/migrations/*.ts`:

```ts
import { defineValueMigration } from "@crombolo/schema";

export default defineValueMigration({
    from: { type: "article", property: "summary" },
    to: { property: "intro" },
    convert: (summary) => `Intro: ${String(summary)}`,
});
```
