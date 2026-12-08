# 542 — Form entries reviewed in Approvals, from the site that holds them

**Epic:** J — Forms · **Priority:** should · **Size:** XL
**Depends on:** 028, 243, 444, 461, 524

## Story

As someone who reviews what visitors send, I want form entries in a place of their own,
set up for me separately from designing forms or approving pages, and on a working copy
of the live site I want them to be the live site's entries, so that I deal with them
where I work without signing in to the live site's back office.

## Context

- **Entries sit inside Components.** Forms → Entries is a tab on a form's design
  (Site → Components → Forms, `524`), and a view of the Forms section. Components is
  schema, and what a workspace holds. Entries are what visitors sent the live site.
- **One grant mixes designing and answering.** The Forms place (under Content) has the
  levels "See forms and answers" and "Manage forms", the second meaning both "design
  forms" and "change and delete answers", plus a sensitive-answers toggle. Page
  approvals are a separate grant (`Crombolo.Section.Workflow`, labelled Approvals), and
  workflows are already designed under Components.
- **A working copy sees only its own entries.** Visitors send entries to the live site,
  which keeps them (`form_entry`, `form_entry_value`, files in its media store). A staging
  site whose content is promoted to the live one shows only the entries its editors sent
  while testing.
- **Members held elsewhere (444) use the Management API** by Umbraco's vendored contract,
  plus one plugin route (`members/<key>/reset-link`, 448). The remote protocol already
  has member routes (`354`) and form-entry routes (`243`: list, CSV, delete; no approve or
  reject). It is crombolo's own, versioned and offered by capability.

## Decided (2026-12-08)

1. **Sites reach each other's members and entries over the remote protocol.** The
   members client from 444 moves off the Management API and the plugin route onto the
   remote protocol's member routes, filling what they lack (items by keys, search, a
   group renamed). Form entries are added there too. A source on a release without a
   capability says that it needs a newer release. The Management API stays exactly
   Umbraco's contract. Rejected: calling the back office's own routes (internal and
   unversioned), and adding crombolo operations to the Management API.
2. **Entries live in the Approvals section** (design: the "Form entries: where they
   live" canvas, option C). The header section stays **Approvals**. Its sidebar:
   - **Approvals:** For you to review, Changes to approve, **Entries to review**;
   - **Form entries:** each form with its count, and **Sent here** where a source is
     set;
   - **Approvals' own items** (requests, Workflows) as today.

   Rejected: a section of their own; a Visitors section with Members.
3. **"Entries to review" holds the submitted entries of forms that require approval**
   (`requiresApproval`). Entries of other forms are listed only under their form.
   Rejected: an unread mark, which needs new data written to the live site; and
   changes alone.
4. **The permissions: two rows under Approvals in the group editor.**
   - **Page approvals:** None, or Approve pages. This is the workflow grant, unchanged:
     which pages comes from the workflows naming the group.
   - **Form entries:** None, Read, or Review (approve, reject, delete), with **See
     sensitive answers** beside it.
   - **Designing forms is Components',** with content types and workflows. The Forms
     place goes.
   - The section shows to whoever holds either row, and each part only to who may open
     it.
5. **One story,** members' move to the remote protocol included.

## Shape

### Permissions

- **A new grant, Form entries,** carrying the levels Read (`Crombolo.FormEntry.Read`)
  and Review (`Crombolo.FormEntry.Manage`), and the sensitive toggle
  (`Crombolo.FormEntry.Sensitive`, and the `sensitiveData` group alias as today).
- **The Forms place is retired** (`Crombolo.Section.Forms`), read and dropped as
  `RETIRED_SECTIONS` does. `Crombolo.Form.Read` and `Crombolo.Form.Manage` give way to
  Components: holding Components is seeing and designing forms, under the same rule
  as the other rows (`527`: read-only without Code, saying why).
- **A migration** maps each group: "See forms and answers" to Form entries Read, "Manage
  forms" to Review, the sensitive toggle kept. A group that held Manage forms without
  Components no longer designs forms. The upgrade notes say so and name such groups.
- **Service accounts and API scopes** (`bundle-api.ts`): `formEntries.read` and
  `formEntries.write` reach the entry routes under the new grant; `forms.*` stays the
  design routes.

### The Approvals section

- **Entries to review** lists submitted entries of forms that require approval, newest
  first, with Approve and Reject on each. **For you to review** lists those and the
  changes to approve together, and its count is the header's badge.
- **Each form** opens its entries as Forms → Entries does today: the state, language,
  Library form and search filters, spam, Export CSV, and an entry opened in full with
  its files.
- **A form's design** loses its Entries tab, and gets a link to the form's entries in
  Approvals. The Forms section's Entries view goes. Old addresses open the same place
  in Approvals.

### Entries held by another site

- **`forms.entriesSource`** (`CROMBOLO_FORM_ENTRIES_SOURCE`): the address of the site
  that holds the entries. It signs in with the members client (`members.client`) where
  both are set; a site setting only this one gives `forms.client` the same way.
  Malformed settings refuse to boot, saying which, as 444's do.
- **With it set, the form lists are the source's,** read live over the remote protocol:
  listed, filtered, opened, approved, rejected, deleted and exported. **Sent here** lists
  the site's own entries, so a form and its handlers can be tested end to end. Entries
  to review and For you to review count the source's.
- **This site's own permissions** decide what a person sees and does in both. The
  client on the source needs those permissions too; a value it may not read stays
  hidden.
- **Writes carry `Crombolo-Acting-For`.** The source takes them from the clients
  `forms.actorsFrom` names, or `members.actorsFrom` where the client is the same, so
  its audit names the person.
- **Approving runs the source's approve handlers,** as approving there does.
- **A file sent with an entry** is read through the source and is never copied here.
- **A source not answering** within the time limit (461) shows its lists as
  unavailable, saying why where known, with Try again. Sent here still shows. Nothing is
  cached.

### On every site

- **Approving and rejecting an entry is audited,** as deleting already is, so the
  source's audit can name the person.
- **The remote protocol's form-entry routes** gain opening one entry, approve and
  reject, and reading an entry's file. The command line gains `crombolo form-entries
  approve` and `reject`.

## Acceptance criteria

- [x] **The section:** Approvals holds Entries to review, For you to review, each form's
      entries and, with a source, Sent here. The counts are in the tree: Umbraco's header has
      no badge ("Built" below).
- [x] **Entries to review** lists only submitted entries of forms that require approval;
      approving one runs its approve handlers.
- [x] **A form's design** has no Entries tab, and links to its entries; old addresses
      open the same place.
- [x] **The group editor** shows Page approvals and Form entries under Approvals, and no
      Forms place. Designing forms needs Components.
- [x] **The migration** gives each group the Form entries level its Forms level held,
      and the upgrade notes name groups that lose form design.
- [x] **Members held elsewhere** work as 444 built them, over the remote protocol; a
      source on an older release says it needs a newer one.
- [x] **With `forms.entriesSource` set,** the lists are the source's, and Sent here
      lists the site's own, each with its state, values and files.
- [x] **Approving, rejecting, deleting and exporting a source entry** does it on the
      source, and the source's audit names the person who acted.
- [x] **A person sees and does only what their permissions here allow;** sensitive
      values stay hidden without the sensitive toggle.
- [x] **A file sent with a source entry** opens from this site, read through the source.
- [x] **A source that doesn't answer** shows its lists as unavailable and Sent here as
      usual.
- [x] **Without the setting,** entries are the site's own, in Approvals.
- [x] **Tests:**
  - two sites, one the other's source, through the back office's routes;
  - members against a second site, as 444's tests do, over the remote protocol;
  - the migration on both dialects;
  - the browser suite's journeys for Approvals and the Forms addresses, updated (run in CI).
- [x] **Docs:** `docs/forms.md`, `docs/configuration.md`, `docs/remote-protocol.md`,
      `docs/workflows.md`, the release notes and the upgrade notes updated. Check and
      tests are clean.

## Built

- **Members over the remote protocol.** `members-remote.ts` signs in by client credentials
  and calls the source's `members-held/…` routes (`remote-members-held.ts`), found by
  discovery; a source without the capability "needs a newer release", one with its remote
  off says so. The plugin routes for a member's reset link and `members link` went with it.
- **Entries** are served by `form-entries-routes.ts`: in the back office at
  `<backoffice>/crombolo/api/form-entries/…`, and to another site at the remote's
  `form-entries-held/…`. With `forms.entriesSource`, `form-entries-remote.ts` passes each
  request to the source as the person (`Crombolo-Acting-For` on writes, `sensitive=false`
  when they lack sensitive answers here), and the overview adds `sentHere` and `unavailable`.
- **Approvals' tree** (`approvals-tree.js`): For you to review, Entries to review and
  Changes to approve, then a Form entries group with each form and Sent here. The landing
  view (`workflow-requests.js`) opens on For you to review. The entries view is
  `form-entries-view.js`, the sectionView `entries`.
- **Permissions:** the `forms` section and `Crombolo.Form.Read` / `Manage` are retired
  (`RETIRED_SECTIONS`, `PRUNED_PERMISSIONS`, migration 119); designing a form needs
  Structure, and Code to save. `user/current` shows Approvals to an entry reader
  (`shownSections` in `ports.ts`).
- **CLI:** `crombolo forms entries approve|reject --id …`, through the remote's
  `form-entries/state` (capability `form-entry-decisions`).
- **Not built:** a count on the header's Approvals tab. Umbraco's header offers no badge on
  a section, so the counts are in the tree, beside For you to review and each form.
- **Not built:** naming in the upgrade the groups that lose form design: a migration only
  runs statements, so the upgrade notes say which groups those are.
