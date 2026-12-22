# 753 — Forms are tested end to end, documented and walked through

**Epic:** J — Forms · **Priority:** must · **Size:** M · **Release:** the one after 0.108.0
**Depends on:** 740, 741, 742, 743, 744, 745, 746, 747, 748, 749, 750, 751, 752

## Story

As a developer or an editor new to Crombolo, I want forms covered by tests of whole journeys and
explained in the docs and the demo site's walkthroughs, so that I can trust and learn them.

## Context

From the proposal
[`forms-through-actions.md`](../../proposals/forms-through-actions.md), rewritten and accepted
2026-12-23: a form is a type, a template and an action.
action.

The contact form walkthroughs exist in a command-line and a back-office way (story `737`) and
describe the forms of before. `docs/forms.md` is some 1,150 lines about them.

## Decisions

Open, each to be asked on its own when this story is planned:

1. **The walkthroughs:** "A contact form" rewritten both ways, and a new one, "A sign-up form
   from the member type" (proposed). Their copy is shown and approved before it is written.
2. **The integration scenarios:** a form built, sent, refused and accepted; three steps with one
   skipped; a form over the member type with a crafted field; an entry stored from a plain
   action; approval; a form changed in a workspace and sent from its site; an app's post
   (proposed).
3. **The Spanish pages** are translated with the English (story `737`).

## Acceptance criteria

- [ ] `tests/integration/forms.integration.ts` holds the scenarios decided, run in CI on both
      databases.
- [ ] `docs/forms.md` is rewritten for what exists; `docs/rendering.md`, `docs/workspaces.md`,
      `docs/delivery-api.md` and `docs/writing-components.md` agree with it.
- [ ] The walkthroughs, in both ways and both languages, follow the approved copy and pass the
      walkthroughs' own checks.
- [ ] The demo site's own forms are forms' types, and its For Developers and For Editors pages say
      nothing of the old forms.
- [ ] Every command the stories added is in the CLI reference with an example.
- [ ] Tests on SQLite and Postgres.
