# 751 — Existing forms are converted at the upgrade

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 742, 743, 744, 745, 746, 747, 748, 749, 750

## Story

As a site's owner, I want my forms converted when I upgrade, with anything that cannot be converted
named beforehand, so that my forms, their entries and the pages showing them keep working.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

Each `components/forms/**/<alias>.form.ts` becomes:

- **a form's type,** `components/content-types/<alias>.type.ts`, its fields under the aliases they have;
- **a form** of the same key and alias, `components/forms/<alias>.tsx`, exported by its alias with a
  capital, `export const ContactUs` (story `741`), whose markup draws
  it as it is drawn now, from its own component where it has one;
- **an action,** `components/actions/forms/<alias>.ts`, where it had handlers, a validator or approval.

A site's Library forms become elements of a type written into its code, with a component that hands
their values to the form (story `749`). An extension's field and handler become its field and its
function (story `750`), once a release of the extension offers them. Entries stay where they are, as
the form keeps its key, and so does what a picker stored.

## Decisions

Taken 2026-12-23, the first three asked on their own:

1. **A form that cannot be converted whole is left alone:** its files are not touched, it is listed with
   the reason and what has to be written, and the rest are converted. (Converting it as far as it goes,
   with marked places to finish, was offered and not chosen.) The site does not start until none is
   left. A form is left where:
   - its own component uses `pages`, `form`, or `<FormPage>` and `<FormGroup>` other than as the
     scaffold writes them, or a page gives `<Form>` a `layout`, `layoutProps` or `components`;
   - a handler has a secret header, whose value is sealed in the database: an action reads one from the
     environment, and the list names the header and never its value;
   - it has an extension's field or handler, and the extension installed offers no new one.
2. **A page open across the upgrade is refused.** `/crombolo/forms/<key>` answers 410 with "This page has
   changed since you opened it. Load it again to send your form." and a link to the page, running and
   storing nothing. (Answering it for a release was offered and not chosen.) The release notes tell an
   operator to clear a CDN at the upgrade.
3. **A site's own handler becomes one of its background jobs,** its function's code unchanged:

   ```ts
   // jobs/forms.ts
   export async function tellCrm(entry: Entry, { job }: JobContext) {
     const result = await handOff(entry, { fetch, sendEmail, log, signal: job.signal, attempt: job.attempt })
     if (result && !result.ok) throw new Error(result.error)
   }
   // the action
   await site().jobs.enqueue('forms.tellCrm', …)
   ```

   It is added to the config's `jobs`. A job is tried five times, first after 30 seconds, and a failure
   that said not to try again is tried again: both are in the release notes. One that ran on approval
   goes in the form's `onApproved` instead (story `745`), which runs in the background already.

Settled, told to the maintainer:

4. **It is `crombolo upgrade check --fix`,** as a site's actions moved (story `646`), after its backup.
   `crombolo upgrade check` lists each form and changes nothing. A site that still has a `.form.ts` or
   a `handlers/` folder is refused at start, naming them and the command.
5. **A site whose code arrives by a deploy** is converted where its code is kept, and deployed.
6. **A workspace that changed a form,** its component or a handler is named, and the upgrade refused
   until it is merged or the change undone. Every other workspace follows Main's files (story `558`).
7. **Handler runs still waiting** are named, and the upgrade refused until they are done, or dropped
   with `crombolo jobs drop <id>`, which is new. Entries waiting for approval carry over.
8. **A validator** is a function the action calls, refusing with what it answers.
9. **The built-in handlers:** `sendEmail` is `site().email.send`, `sendToUrl` is `site().http.post`,
   `saveAsContent` is `site().content.create`, each on submit in the action or on approval in
   `onApproved`. A form that stored no entries has an action that does not store them.
10. **Views:** `<Form form={…} submission={submission} />` loses `submission` and is otherwise as it is.
11. **A bundle, a site export or a change made before** and holding a `.form.ts` is refused by a site of
    this release, saying to upgrade the site it came from first.

## Acceptance criteria

- [ ] `crombolo upgrade check` lists each form, the files it becomes, or why it is left and what to
      write, changing nothing, with the same in its JSON; `--fix` writes the files after a backup.
      Each in the CLI reference and run by a test.
- [ ] A test of each reason for leaving a form: its files unchanged, the others converted, and the start
      refused naming it. `--fix` run again converts nothing twice.
- [ ] A converted form is drawn with the markup it had, in one step and several, with groups, columns
      and conditions; takes the same answers and refuses the same ones; a test for every field type.
- [ ] The class names that change with story `741`, a field's by its input (`--text`) and no longer by its
      field type (`--shortAnswer`), are found in the site's stylesheets and components and listed with
      what each becomes, by `crombolo upgrade check`.
- [ ] Each built-in handler does on submit and on approval what it did, with the same recipients, words
      and template; a site's own handler runs from its job, is tried again, and is given what it was; a
      validator refuses as it did.
- [ ] Each of the repository's own sites' forms is converted and sent by a test, the demo's own
      component among them, and the sites are converted in the repository. Those an app draws are sent
      from it.
- [ ] Entries held before list, open, filter and export under the converted form, and one waiting for
      approval can be approved; a picker's stored value resolves.
- [ ] A Library form becomes an element with the words it had, on every page showing it.
- [ ] A form in several languages keeps its captions in each.
- [ ] A post from a page drawn before the upgrade is answered as decided; a test with JavaScript's post
      and without.
- [ ] A workspace that changed a form, and a waiting handler run, each stop the upgrade and are named;
      a workspace that changed none shows the converted form.
- [ ] `crombolo jobs drop <id>` takes a waiting run out of the queue, here and with `--profile`, audited,
      in the CLI reference and run by a test; a running one is refused.
- [ ] A bundle, an export and a change holding a `.form.ts` are refused by name.
- [ ] The release notes say what an operator must do, and `docs/packaging-and-upgrades.md` walks through
      it.
- [ ] Tests on SQLite and Postgres.
