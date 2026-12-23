# 753 — Forms are tested end to end, documented and walked through

**Epic:** J — Forms · **Priority:** must · **Size:** L · **Release:** 0.109.0
**Depends on:** 740, 741, 742, 743, 744, 745, 746, 747, 748, 749, 750, 751, 752, 764

## Story

As a developer or an editor new to Crombolo, I want forms covered by tests of whole journeys and
explained in the docs and the demo site's walkthroughs, so that I can trust and learn them.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-22: a form is a component over a type and an action.

The contact form walkthroughs exist in a command-line and a back-office way (story `737`) and
describe the forms of before. `docs/forms.md` is some 1,150 lines about them.

No integration test follows a form from making it to its entry today: `cli-site.integration.ts` follows
the walkthrough, and `no-interceptions.integration.ts` posts one.

## Decisions

Taken 2026-12-23, the first asked on its own:

1. **Four walkthroughs,** each in English and Spanish:
   - *A contact form* and *A contact form in the back office*, rewritten, a pair as now;
   - **An application form,** new, `way: command-line`: a trade account form in three steps, with
     questions only a business is asked, and an action that stores the entry and tells the team.
     Approving it in the Inbox makes the applicant a member and e-mails them how to set a password;
   - **A sign-up form,** new, `way: command-line`: a form over the member type with a password, whose
     action registers the member and refuses an address already in use. The member then signs in with
     the site's own form (signing in from the action is story `754`).

   Both new ones follow *Members-only pages*, in free places of the index's order.

Settled, told to the maintainer:

2. **All the copy is shown and approved in one batch before any is written into the site:** the
   walkthroughs, the demo's forms guide, and what changes on *Forms and workflows*, *For Developers*,
   *For Editors* and the pages naming a removed command. The blog post on forms is dated and stays.
3. **The Spanish is written with the English** (story `737`), and the release notes say if no Spanish
   speaker has read it.
4. **The journeys,** in `tests/integration/forms.integration.ts`, on a site run with `crombolo start`:
   - a form made with commands, sent, refused with its answers kept, sent again and accepted;
   - three steps, one skipped by a condition, with JavaScript's checks and without;
   - a form over the member type, a field it does not name added to the post, which is left out;
   - an entry stored by a plain action (story `743`);
   - an entry approved and one rejected, what each runs, and a failure tried again (story `745`);
   - a form's type, markup and action changed in a workspace and sent from its site, the live one still
     the old, then merged;
   - a form fetched and sent by an app (story `748`), and one with an extension's field and function
     (story `750`);
   - an entry deleted, and no copy of its answers anywhere (story `764`);
   - a 0.108.0 site with forms, entries and one waiting for approval, upgraded and sent again (story
     `751`).

## Acceptance criteria

- [ ] `tests/integration/forms.integration.ts` holds the journeys of decision 4, run in CI on both
      databases.
- [x] `docs/forms.md` is rewritten for what exists, each code example taken from a test or the demo.
      Every other doc that names the old forms agrees with it: `docs/rendering.md`,
      `docs/workspaces.md`, `docs/writing-components.md`, `docs/actions.md`, `docs/bundles.md`,
      `docs/extensions.md`, `docs/schema-as-code.md`, `docs/building-a-site-from-the-cli.md`,
      `docs/features.md`, `docs/operations.md` and the Delivery API's.
- [x] The copy of decision 2 is approved before it is written. (2026-12-23.)
- [x] The four walkthroughs, in both languages, follow it, are followed step by step on a new site, and
      pass the walkthroughs' own checks; the command-line ones are run by `cli-site.integration.ts`.
- [x] The demo site's own forms are the new kind, and its forms guide and pages say nothing of the old.
      `crombolo upgrade check` finds nothing in it. (The dated blog post on forms, and its picture, stay, by
      decision 2.)
- [x] Every command the stories added is in the CLI reference with an example.
- [x] The release notes for 0.109.0 open with what changed for forms, and what to do before upgrading.
- [ ] Tests on SQLite and Postgres.

## Implementation

Built 2026-12-23 with stories `740`–`752` on `main`; the rest waits for `764`.

- **The copy** is `sites/crombolo-demo/docs/walkthroughs/` (`a-contact-form`, its pair in the back office,
  `a-sign-up-form` at order 16 and `an-application-form` at 24, both from *Members-only pages*) and
  `docs/guides/forms.md`, each with its Spanish in `es/`.
- ***Try it without sending anything*** has a new first stage, approved the same day after the rest: its sign-up sends
  with `site().email.send`, held back with nothing to wrap, and `interceptable` holds back the member. It no longer
  makes `components/lib/mail.ts`.
- **A guide may have Spanish of its own:** `docs/guides/es/<name>.md`, read by `inSpanish` in `scripts/docs-site.ts`, and
  refused with other headings, code or links than the English. The forms guide alone has one.
- **`tests/integration/cli-site.integration.ts`** follows the three new or rewritten command-line ones, and *Try it
  without sending anything* with its new stage. The service account and the approval of *An application form* are made
  over HTTP, as the back office makes them.
- **`tests/integration/forms.integration.ts`** has the journeys of decision 4 but one, nothing left of a deleted
  entry (`764`). It is in `test:integration:postgres`. The extension is `tests/support/forms-extension.ts`'s, turned off
  and on while the site runs. The site of 0.108.0 is made of files, its `.form.ts` and `handlers/`, and rows, an entry
  waiting for approval: its picker holds the form's key by way of a component taken away again, as nothing now picks a
  form of before.
- **Faults found by following the copy,** each fixed with a test: `components intercept` and `intercept()` run
  what runs on a decision as its job does, so with `members.actAs`; `members show` says "no password yet" of a
  member no provider has signed in; `logEmail` prints a message in full in development and leaves its text
  out of the log in production, as does a member's reset; the name box in `tests/browser/new-form.browser.ts`; the
  password page in `docs/rendering.md`; and a workspace's merge, refused for any component where a form or an action
  imports a member type (`componentProblems`, `workspace-schema.ts`).

- **`docs/forms.md`** keeps what 752 left and is made true where it was not: an e-mail template is named by
  `site().email.send`, a challenge such as Turnstile is said to be not built, and the examples that name their file are
  whole files. **`tests/docs-forms.test.ts`** writes those into a site with the few files they import and checks them as
  `crombolo types check` and `components check` do; it found the booking form's markup leaving out a mandatory field.
- **The CLI reference shows each command's examples,** those of its `--help` (`examplesOf`, `packages/cli/src/reference.ts`),
  in `docs/cli/commands.md` and on the demo's command line pages. `components check` and `upgrade check` had none, and have.
  `tests/cli-reference.test.ts` names the commands of these stories that must have one.
- **The release notes** open with what changed for forms and the five things to do before upgrading.

What a reader would not expect:

- **The view needs `/crombolo/forms.js`** for steps and conditions, which nothing adds or asks for: the walkthrough
  and the guide say so.
- **The sign-up form keeps no entry,** as its action answers what `register` did and never accepts.
- **An approved entry whose next step fails takes five tries over minutes,** so the journey brings its last try
  forward in the `job` table.

Left to do besides the copy below:

- The journey of story `764`, and Postgres, which CI runs.

## Still to write

Approved 2026-12-23 with the rest of the copy, and left out of the site until the story each waits for is on `main`.
The guide is `sites/crombolo-demo/docs/guides/forms.md`, and its Spanish `guides/es/forms.md`.

**Story `764`,** the guide, *What people sent* / *Lo que ha enviado la gente*, the last sentence, in place of "`entries delete` without `--dry-run` deletes them: the way to answer …":

- `entries delete` without `--dry-run` deletes them, with every copy of their answers: the way to answer someone who asks for their details to be erased.
- `entries delete` sin `--dry-run` las borra, con todas las copias de lo que contienen: es la forma de atender a quien pide que se borren sus datos.
