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
their values to the form (story `749`). An extension's field becomes the field it
offers now (story `750`), once a release of the extension has one. Entries stay where they are, as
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
   - it has an extension's field, and no extension installed offers one of its name, or two do, or it has a
     setting that one does not take, or the extension cannot be asked;
   - it has an extension's handler, always. *Decided while building, 2026-12-23:* this read "and the extension
     installed offers no new one". What an extension offers now is a function, which takes whatever its author
     chose, so a call written for them could fail in the background with nobody told. Where an extension
     offers a function of the handler's name, the list says so and gives the call to write, with the settings the
     handler had, the value of one that may be a secret never shown.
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

- [x] `crombolo upgrade check` lists each form, the files it becomes, or why it is left and what to
      write, changing nothing, with the same in its JSON; `--fix` writes the files after a backup.
      Each in the CLI reference and run by a test.
- [x] A test of each reason for leaving a form: its files unchanged, the others converted, and the start
      refused naming it. `--fix` run again converts nothing twice.
- [x] A converted form is drawn with the markup it had, in one step and several, with groups, columns
      and conditions; takes the same answers and refuses the same ones; a test for every field type.
- [x] The class names that change with story `741`, a field's by its input (`--text`) and no longer by its
      field type (`--shortAnswer`), are found in the site's stylesheets and components and listed with
      what each becomes, by `crombolo upgrade check`.
- [x] Each built-in handler does on submit and on approval what it did, with the same recipients, words
      and template; a site's own handler runs from its job, is tried again, and is given what it was; a
      validator refuses as it did.
- [x] Each of the repository's own sites' forms is converted and sent by a test, the demo's own
      component among them, and the sites are converted in the repository. Those an app draws are sent
      from it.
- [x] Entries held before list, open, filter and export under the converted form, and one waiting for
      approval can be approved; a picker's stored value resolves.
- [x] A Library form becomes an element with the words it had, on every page showing it.
- [x] A form in several languages keeps its captions in each.
- [x] A post from a page drawn before the upgrade is answered as decided; a test with JavaScript's post
      and without.
- [x] A workspace that changed a form, and a waiting handler run, each stop the upgrade and are named;
      a workspace that changed none shows the converted form.
- [x] `crombolo jobs drop <id>` takes a waiting run out of the queue, here and with `--profile`, audited,
      in the CLI reference and run by a test; a running one is refused.
- [x] A bundle, an export and a change holding a `.form.ts` are refused by name.
- [x] The release notes say what an operator must do, and `docs/packaging-and-upgrades.md` walks through
      it.
- [x] Tests on SQLite.
- [ ] Postgres is run by CI on the push to `main`, with the release.

## Implementation

Described in [`packaging-and-upgrades.md`](../../packaging-and-upgrades.md#forms-as-they-were-before), "Forms as they
were before". Where it is:

- **`packages/cli/src/support/upgrade-forms/`**: the conversion. `plan.ts` reads the site and plans every file, and
  `applyForms` writes all of them or none; `type.ts` and `conditions.ts` make the type, `markup.ts` the markup of a form
  without a component, `component.ts` that of one with its own, `action.ts` the action, `handlers.ts` the
  site's own code and its jobs, `library.ts` the type of the Library forms, `code.ts` what the site's pages say. A
  form that cannot be converted throws `FormLeft`, its reason and what to write.
- **`siteFormText`** (`new-site-form.ts`) takes a `key`, `values` and markup of its own; the type is `printDefinition`'s.
- **`packages/server/src/forms-before.ts`**: what a site still has, `refuseFormsBefore`, what the database holds of
  them (`readFormsBefore`), and the answer to a page open since before (`pageHasChanged`).
- **`packages/core/src/forms-before.ts`**: `formsBeforeIn`, for a bundle (`loadBundle`), a change (`unpackChange`) and an
  extension's package, and `mayHoldFormsBefore`, the switch the tests of the forms of before turn.
- **`adoptLibraryForms`** (`@crombolo/data`), run by `bootSchema` and `crombolo upgrade`.
- **`crombolo jobs drop`**, `dropJob` (`background-jobs.ts`), the remote protocol's `background-job-drops`.
- **`tests/upgrade-forms.test.ts`** (nothing lost, each reason), **`upgrade-forms-extensions.test.ts`** (extensions'
  fields and handlers), **`upgrade-forms-behaviour.test.ts`** (each field beside what it was) and **`upgrade-forms-sends.test.ts`** (handlers, entries, Library forms, languages, stops). No migration.

What a reader would not expect:

- **More reasons to leave a form than the decision lists,** each something that could not be said exactly:
  conditions that cannot be one, a sender with a name, `PUT`, `includeStandardFields: false`, the name of a choice from a
  source, an upload of a form that keeps nothing, a page to go to that is not published, a validator that
  reaches outside `components/`, a config whose `jobs` is not a plain list.
- **A number is asked by an input written out,** over a data type for decimals: the server took `4.5` for any number,
  and a browser took what `step` said, which the form's own field would join into one rule.
- **A page's frame and a group's are written out,** `<fieldset>` and `<div>` with their classes, as a site's stylesheet names
  them (Harbourstone's does).
- **A field of a hidden page or group is hidden itself,** and not `required`, where its frame alone was: its condition is
  the frame's too. A mandatory field a component leaves out is in a frame of its own (story `741`).
- **Every form is given `values` and an action where the site has any Library form,** since an editor may pick any form
  in the new element and set its button, thanks, addresses and page to go to, as they could.
- **Library elements are changed as the site starts, not by `--fix`,** since a deployed site's database is not where its
  code is converted. Their type is known by a key of its own (`LIBRARY_FORM_BLOCK_KEY`), whatever its alias.
- **A page's picker goes on holding a Library element's key.** `#formsIn` finds the form the element picks and
  `<Form>` draws the element whole (`shownBy`), so no template or stored value changes.
- **A handler's module goes under `components/`** where all it reaches is there: a validator and `onApproved` run
  from the views. `formHandler` and `formValidator` are the site's own then (`form-handler.ts`), so its code is unchanged.
- **Where more than one thing happens on approval** each stands alone: the site's own code is a job, as one that failed
  would hold back the e-mails.
- **Post by post, two answers differ** from before and are in the release notes: a number in a subject, and an answer not
  asked for.
- **An extension's field** is asked for by `offersForForms` (`plan.ts`), which starts the site's extensions, all of them as
  a form of before names no extension, and only where a form has a type that is not built in. `withOfferedFields`
  (`extensions.ts`) puts the field offered on the form's, or leaves the form with every reason; the call for a
  handler is `callOf` there, and `maybeSecret` what is not shown.
- **The upgrade's check and `--fix` read such a form too** (`loadWithFormsBefore`), or each would be "not built in", blocking,
  and the rest of the site's definitions not applied. `formTypesFor` goes on refusing it everywhere else.
- **An unticked box of an extension's is given to its check** (story `750`), so one that is not mandatory, but whose check
  refuses `false`, is refused.

For the stories after it:

- **`752`**: grep `withFormsBefore`, `allowFormsBefore` and `CROMBOLO_FORMS_BEFORE`: the tests that go or change, and
  `mayHoldFormsBefore` with them. Kept: `parse-forms.ts` and what reads a `.form.ts`, for the conversion alone;
  `formComponentScaffold`, whose text it knows one by; `form-library.ts`'s keys and `adoptLibraryForms`; the element half of
  `#formsIn` and `listFormElements`. `crombolo forms new` without `--type` and the designer still write a
  form that no site starts with.
- **`753`**: `crombolo forms new contact` in `building-a-site-from-the-cli.md` and both contact form walkthroughs make
  a form of before, so a site made by them does not start; their tests turn the refusal off.
