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
- [ ] `docs/forms.md` is rewritten for what exists, each code example taken from a test or the demo.
      Every other doc that names the old forms agrees with it: `docs/rendering.md`,
      `docs/workspaces.md`, `docs/writing-components.md`, `docs/actions.md`, `docs/bundles.md`,
      `docs/extensions.md`, `docs/schema-as-code.md`, `docs/building-a-site-from-the-cli.md`,
      `docs/features.md`, `docs/operations.md` and the Delivery API's.
- [ ] The copy of decision 2 is approved before it is written.
- [ ] The four walkthroughs, in both languages, follow it, are followed step by step on a new site, and
      pass the walkthroughs' own checks; the command-line ones are run by `cli-site.integration.ts`.
- [ ] The demo site's own forms are the new kind, and its forms guide and pages say nothing of the old.
      `crombolo upgrade check` finds nothing in it.
- [ ] Every command the stories added is in the CLI reference with an example.
- [ ] The release notes for 0.109.0 open with what changed for forms, and what to do before upgrading.
- [ ] Tests on SQLite and Postgres.
