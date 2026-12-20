# 694 — The demo site sells approvals per workspace

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S · **Release:** 0.106
**Depends on:** 686, 687, 691, 693

## Story

As someone looking at crombolo, I want the demo site to show approvals per workspace as a reason to
choose it, with pictures of it, so that I see what it does without trying it first.

## Context

Asked 2026-12-20, before the release. The demo's feature pages
(`sites/crombolo-demo/content/pages/home/features/`) and the home page's points still describe
approvals per page ("pages that need sign-off are sent for approval"). Each feature page has a
screenshot, taken from the demo at 1,600 by 1,000 pixels and credited in `CREDITS.md`.

## The copy (approved 2026-12-20)

**Home page point** "Nothing goes live by accident": *Your team works in workspaces, and the right
people approve each change before it goes live.*

**Publishing and approvals.** Summary: *Customizable workflows to support your team's processes.*
Body:

> Set up approvals to match how your team already works: editors check the words, legal checks the
> small print, marketing signs off the launch. Each person sees only what's theirs to decide.
>
> Writers make their changes together in a workspace and send them for approval as one piece of
> work, with a note for the reviewers. Reviewers see each change beside the live site, accept or
> reject it with a note, and talk it through with the writer, right next to the work.
>
> Nothing is lost along the way. A change sent back arrives with every note in place, ready to fix
> and send again, and when the last reviewer approves, it all goes live together, on the day you
> chose.

Picture `approvals-inbox.jpg`.

**Approval workflows** (new feature page, after Publishing and approvals). Summary: *Everyone knows
what's waiting, and can see their own pending requests at a glance.* Body:

> A workflow follows your team's own sign-off: one stage or several, the people who decide at each,
> and how many of them must agree. It can cover a section of the site, a type of page, or the
> media, the Library and the site's design.
>
> Managers see every piece of work in progress and where it stands, so nothing waits unnoticed.
> Reviewers find what needs them in their Inbox, and writers always know where their work has got
> to.

Picture `workflow-stages.jpg`.

**The Inbox**, body: *Everything waiting on you: your team's work to approve, form entries to check,
and comments that mention you. The number on its tab says how many are waiting.*

**Forms and workflows.** Summary: *Collect answers, and give each change the right reviewers.*
Second paragraph: *A workflow sets out the stages your team's changes pass through before they go
live, and who decides at each one.*

**History**, a sentence added: *Made a change you regret? Roll it back in your workspace, and it goes
through the same reviewers as any other change.*

## Screenshots

New, from the demo as built, 1,600 by 1,000, credited in `CREDITS.md` with the date taken:
`approvals-inbox.jpg`, `workflow-stages.jpg`, `workflow-in-progress.jpg`, `covered-prompt.jpg`,
`approvals-sent-back.jpg`. Each an image of the media library and the feature page it belongs to.

## Acceptance criteria

- [x] The approved copy on the pages it names, in English and Spanish; the new feature page in the
      features list and the home page's point.
- [x] The five screenshots taken from the demo with the built back office, credited.
- [x] `bun run build:template`; the demo's tests pass.

## Built

- The approved English is on the pages it names, word for word; the Spanish follows it as the
  demo's other Spanish pages do. The History sentence ends its first paragraph, after rolling a
  page back; the Inbox's and Publishing and approvals' bodies are replaced whole.
- **Approval workflows** is `features/approval-workflows.ts` (Spanish *Flujos de aprobación*,
  `/es/funciones/flujos-de-aprobacion`), an editors' feature in the Publish stage at `order: 8`,
  straight after Publishing and approvals; every feature after it moved down one place. The
  editors' path is 15 features long.
- **The pictures and their pages.** A feature has one picture, so each of the five pages the story
  names has one of the five: Publishing and approvals `approvals-inbox.jpg`, Approval workflows
  `workflow-stages.jpg`, Forms and workflows `workflow-in-progress.jpg`, History
  `covered-prompt.jpg` (the dialog a covered rollback in Main opens, as a covered Save does). The
  Inbox keeps `inbox.jpg`, which is not in the five; `approvals-sent-back.jpg` is the For editors
  page's Publish row, in place of `publish-options.jpg`. `form-entries.jpg` is still a blog post's;
  `page-history.jpg` and `publish-options.jpg` stay in the media library.
- **How the screenshots were taken.** On a throwaway copy of the demo (`bun run site demo/crombolo`
  with `CROMBOLO_SCAFFOLDS_DIR` under `.scaffolds/`, on its own port), people were invited and
  signed in to the command line by the device grant, as `tests/integration/workflows.integration.ts`
  does, and a workflow *Sign off* (Editors, then Legal with both approving, then Marketing) over
  the Blog and Features was set up with `crombolo workflows`; four workspaces were sent, approved,
  scheduled and sent back with `crombolo workspace send` and `crombolo approvals`. Playwright
  captured the back office at 1,280 by 800 (at twice the pixels), each signed in as the person
  whose view it is, and set it on the warm ground at 1,600 by 1,000 as the earlier ones are. The
  names are invented. Nothing of that copy is committed.
- Tests: `tests/crombolo-demo.test.ts` checks the home point, both feature pages in English and
  Spanish with their pictures, the other pages' new words and pictures, and Approval workflows
  listed after Publishing and approvals; the feature counts went from 21 to 22.
