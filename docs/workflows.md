# Approval workflows

A change a workflow covers is not made onto Main: it is made in a workspace, and the
workspace is sent for approval as one request. Each workflow covering anything in it runs
its own stages, side by side, and the last approval publishes the workspace, publishing and
taking down what it holds ([A workspace sent for approval](#a-workspace-sent-for-approval-story-664)).
Umbraco leaves this to Umbraco Workflow, a paid add-on; here it is in core. Stories `028`,
`664`–`676`.

## What a workflow is

An acyclic graph of **stages**, drawn on a canvas on the *Workflows* card in Settings
(story 674) and kept as code, a file in `components/workflows/` (story 527).

- **A stage** is approved by named **user groups**: ordinary user groups, so
  who approves changes with group membership and needs no deploy. Declare the
  groups a workflow names in `schema/user-groups/` beside it, so every
  environment has them ([`schema-as-code.md`](schema-as-code.md#user-groups),
  story `228`). It needs one
  approval, a majority, all of them, or a number (`required`); a number larger
  than the groups hold is capped at what they hold, so a stage can always finish.
- **Arrows** run from a stage to the stages that follow it. A stage with several
  arrows out starts all of them at once; a stage with several arrows in waits
  until every one of them has approved. When every last stage has approved, the
  workflow has approved; once every covering workflow has, the workspace publishes. A loop is refused, in the designer as it is drawn and in
  the file on load.
- **Sending back** from a stage goes where the stage says: to the editor, which
  sends the whole workspace back, or to an earlier stage on its path, which runs again — and so
  does every stage after it; their approvals are discarded.

```ts
// components/workflows/policySignOff.ts
import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../content-types/policy.type.ts'

export const policySignOff = workflow({
  name: 'Policy sign-off',
  appliesTo: { branches: ['8a1e…'], contentTypes: [policy] },
  publishersMaySkip: false,
  selfApproval: 'refused', // refused | allowed | automatic
  comments: 'on-send-back', // optional | on-send-back | always
  unpublish: true,
  onChange: 'restart', // keep | restart | withdraw
  scheduling: true, // a request may say when; left out when off
  stages: [
    {
      alias: 'legal',
      approvers: ['legal'], // user groups, by alias
      required: 'one', // one | majority | all | a number
      next: ['brand', 'compliance'],
      sendBack: 'editor',
      position: { x: 0, y: 0 }, // where the canvas drew it
    },
    { alias: 'brand', approvers: ['brand'] },
    { alias: 'compliance', approvers: ['compliance'] },
  ],
})
```

A workflow is found by its `key` where it has one, else by its alias, so a
file needs no key (story 161). `crombolo workflows new <alias> [--content-type
<alias>…] [--kind <kind>…] [--approver <group>…]` writes one with a single stage;
`workflows update --kind|--remove-kind` changes its kinds, and `workflows show` names them
under *everything in* (story 673). `workflows update --branch|--remove-branch` take the branch's
root page by its path or key, and write its key (story 686).

## What it covers

`appliesTo` names branch roots by key and imports the content types. The nearest
branch root above a page (or the page itself) wins; only then a workflow naming
its content type. One workflow per branch root and per content type. A page no
workflow covers publishes as it always has.

**Everything of a kind** (story 673): `appliesTo: { kinds: ['media'] }` names kinds beside
the pages it covers, any of `media`, `library`, `types` (*Types and code*) and `settings`.
A workflow covers everything of a kind it names, in a workspace: a workspace changing it
needs that workflow's approval even with no page in it. **Several workflows may name the
same kind,** and a workspace changing it then needs each of their approvals. A file is of
the kind a publish's permissions put it in (`areaOfFile`, [permissions](permissions.md)):

| Kind | What a workspace changes |
| --- | --- |
| Media | Media items |
| Library | Library items |
| Types and code | Types, member types, data types, forms, templates, shared code, server actions, stylesheets, scripts |
| Settings | The Settings cards' values: SEO, synonyms, extensions' settings, hand-made redirects, who may see media |

Languages, the dictionary, the site's own code and its table rows are of no kind. A webhook is
the environment's own (story 708): no workspace holds one, and no workflow covers it. What no
workflow covers rides along, shown to the approvers of what is covered. A workflow's kinds
have no publisher's skip (story 671). A change of a covered kind is refused in Main as a
covered page's is ([Kinds in Main](#kinds-in-main-story-684)).

A server action a workspace changes (`components/actions/`) is of *Types and code*, as a
template is (stories 722, 723; [`actions.md`](actions.md#changing-one-in-a-workspace)): a workflow covering that kind stops a workspace holding only an
action change and sends it for approval, one covering only pages lets it ride along, and an
administrator's *Save without approval* with a reason (story 672) carries it.

```ts
export const mediaReview = workflow({
  name: 'Media review',
  appliesTo: { kinds: ['media'] },
  stages: [{ alias: 'media', name: 'Media team', approvers: ['mediaTeam'] }],
})
```

## Its settings

| Setting | What it decides |
|---|---|
| `publishersMaySkip` | Whether a publisher may choose to skip it, each time (story 671): off unless the file says `true`. Where it is on, someone who may publish every page it covers may skip it alone, on the send or in Main's prompt; it is never assumed. A workflow covering a kind has no publisher's skip |
| `onEdit` | No longer read (story 692): a waiting workspace is read only, so nothing is saved into it. A file still carrying it is accepted and the key ignored, and no workflow's version changes for it |
| `selfApproval` | Whether the person who sent it may approve it: `refused`, `allowed`, or `automatic` — a stage they belong to counts their approval as given |
| `comments` | When a decision needs a comment: `optional`, `on-send-back`, `always` |
| `unpublish` | Whether a workspace taking a covered page down needs this workflow's approval too |
| `onChange` | What a workspace's request in flight does when the workflow changes (story 674): `keep` the version it started under, `restart` from the first stage of the new one, or be `withdrawn`. A workflow deleted, from the designer or by a deploy, withdraws its requests whatever this says: it covers nothing any more, so approving one would only publish a page its author may publish already |
| `scheduling` | Whether a workspace's request may say when the workspace goes live. Off unless set; the file carries it only when it is on, so workflows from before it keep their version |
| `enabled` | Whether it is on (story 687). `false` turns it off on its own: it covers nothing, refuses nothing and has no part in a new request. On unless the file says `false`; turning it off or on is not a change to its version |

A workflow's version is a hash of its file without the canvas positions, so
moving a box is not a change. The designer names the requests a change affects,
and what `onChange` will do to them, before it saves; a change that arrives as
a file (a deploy, a bundle) applies `onChange` when the schema syncs, and the
request's history says so.

## Where workflows are set (story 674)

A workspace cannot change the workflow that judges it, so **workflows leave workspaces**: they
are edited only in Main and take effect at once. A waiting workspace is judged by Main's
workflows as they are when each decision is made. **They stay files** in
`components/workflows/`, so they deploy with the code, travel in bundles and are read only
where code is locked. A whole-site file carries them once, as the site wrote them; a replace
writes those it carries and keeps the site's it does not, and the import syncs them into
Main's store, applying `onChange` (story `689`, `docs/content-transfer.md`, "Replacing a site").

- **The *Workflows* card in Settings** (`Crombolo.Dashboard.Workflows`,
  `workflow-designer.js`) lists each workflow with what it covers, its stages and its *On*
  switch, with *Edit* and *Delete* on each row and *Create workflow* above the list, whether
  workflows are on or off; the switch for them all sits beside *Create workflow*, and
  *Workflows are off.* above the list says when they are (story 687). *Create workflow* and
  *Edit* open the workflow as a page of its own. It replaces the node in the Components tab; the old addresses
  (`section/content/structure/workflows`, `section/content/forms/view/workflows`,
  `section/settings/workflows`) lead to it, the workflow named in the address kept.
- **Settings to read, Code as well to change** (`mayChangeWorkflows` in `approvals-api.ts`;
  the area `workflow` in `CHANGE_NEEDS`). Without Code the card is read only and says *You
  don't have permissions to edit this page*; where the code is locked, or the site's files are
  not writable, it says so as before.
- **The routes** (`<backoffice>/crombolo/api/approvals/workflows…`) need Settings, and ignore
  the `Crombolo-Workspace` header. Saving needs Settings and Code, the code not locked and the
  site writable. A save in Main is not recorded as a person's change: a workflow is not a
  change, and a change never carries one ([workspaces](workspaces.md#workflows-are-set-in-main-story-674)).
- **A site in production starts again after a save** (story 1224): the hash of the site's
  definitions, which its workflows are part of, is recorded as one is saved, turned on or off
  or deleted (`syncWorkflowFiles`), so the next start finds nothing changed. Not where another
  definition was changed by hand since: the start still refuses that without a new version.
- **Files from before the save start the site too,** deployed at the same version and revision, as
  from CI. The workflow in Settings stands, or its deletion does, and what waits under it still
  waits. The log warns at each such start, naming the file to bring into the site's code: a
  deployment with a new version and without it removes the workflow. Bring it in before another
  workflow is changed in Settings too, as a save there reads them all from the files.
  Only the files the site was last synced from are taken so (`Crombolo.SchemaOlderFiles` in
  `key_value`, `startsOnOlderFiles` in `packages/schema/src/older-files.ts`); any other are
  refused. A start on the newer files, a restart of the site in place among them, forgets the older
  ones, which are then refused as they are for a type or a language. Servers started together
  read this one at a time, under the definitions' lock, and older files change nothing in it.
- **Deleting one with requests waiting** raises, as it is saved, the finding a publish raised
  while workflows were a workspace's: `workflow-requests-withdrawn`, a `409` naming how many
  are withdrawn, until the delete accepts it (`{ accept: ['workflow-requests-withdrawn'] }`;
  the card's confirmation, which lists them, does).
- **`onChange` applies to a workspace's request** as to a page's: each workflow's part of it
  is kept on its version, restarted from the first stage of the new one, or withdrawn. A part
  withdrawn, or its workflow deleted, withdraws the whole request, its other parts with it
  (*Withdrawn: the workflow "<name>" changed.*, or *was removed*), and the workspace may be
  sent again. The designer's list of what a change affects names such workspaces too.
- **The command line:** `crombolo workflows list|show` need Settings; `workflows
  new|update|remove` and `workflows stage add|update|remove` need Code as well, and refuse
  `--workspace`: *Workflows are set in Main, in Settings, never in a workspace: nothing was
  changed.*

## Turning workflows off (story 687)

**Workflows can be turned off for the whole site,** even with workflows set up and workspaces
waiting, and the site then works as if they had never been set up: Main takes every change, a
workspace publishes directly with no send, no request reaches the Inbox, and nothing of
approvals is shown — no gate in Main for pages or kinds, no import sent for approval, no
review in `workspace status`, no approvals in `inbox`, no workflow lines in `upgrade check`,
and story 682's check on rights asks what it asks on a site without workflows: a new owner only
where someone could no longer make their workspace's changes themselves, with no approval to
stand in for Publish. Webhooks for approvals stay silent,
since nothing is sent. **Each workflow can be turned off on its own** too: it covers nothing
until turned on again.

- **The switch** is a toggle at the top of the *Workflows* card, for administrators, kept as
  a site setting (`key_value` `crombolo:workflows-switch`, `{ toggle }`). `crombolo.config.ts`
  (`workflows: false`) or `CROMBOLO_WORKFLOWS` wins over it: the server writes what the
  configuration says beside the toggle as it starts (`fixed`), so every node and command
  agrees, and the toggle shows it, read only. `crombolo workflows off|on` turn it.
- **One workflow** is turned off by the *On* switch on its row, by `enabled: false` written in
  its file (absent means on), or by `crombolo workflows off|on <workflow>`. It needs what
  changing a workflow needs: Settings and Code, the code not locked and the site's files
  writable. Turning it off or on is not a change to its version, so `onChange` does nothing.
- **What reads them:** `readWorkflows` (`@crombolo/data`) answers none while the switch is
  off, and never one whose file says `enabled: false`; every gate, coverage, refusal and check
  reads it. `readAllWorkflows` reads them all, for the card's list, a sync and a schema
  export. The Inbox's approvals, a workspace's review and `approvals/active` answer nothing
  while the switch is off.

**Each waiting workspace is decided first.** Turning off lists every workspace waiting, or
sent back, on what is turned off, in one view (artboards 24 and 25: *Turn off workflows*, or
*Turn off <workflow>*), each with *Accept* and *Reject*; turning them all off also asks what
becomes of the *Workflow configuration*: *Keep it* (the files stay and are ignored; turned on
again, they apply as they were) or *Remove it* (every workflow file is deleted). *Turn off* is
enabled once all are chosen. A workflow turned off alone with nothing waiting on it is turned
off at once.

- **Accept** ends the workflows turned off as passed over: a workspace with no workflow left
  waiting publishes, as an administrator's publish without approval (story 672's *Not approved*
  record, the switch-off its reason, the approvers told); one still waiting on another
  workflow carries on, the part turned off ended `not-approved` (audit *Passed over*), and the
  last approval of the rest publishes it. A workspace sent back publishes likewise where nothing else
  covers it, and is left with its owner where something does.
- **Reject** sends a waiting workspace back whole (*Sent back by <name>: Workflows were turned
  off.*); one sent back already stays as it is.
- **One operation:** the server refuses while any listed workspace is not named (409, naming
  them), rehearses every accepted publish before changing anything, and a publish that cannot go
  ahead stops it, naming the workspace (*"<name>" cannot be published as it is, so nothing was
  turned off.*), with its blockers. Then each is decided, the switch turns or the file is
  written, and the audit log says so (*Workflows turned off*, *Workflow turned off*, *… turned
  on*).
- **On again,** kept workflows apply from then on; nothing decided is revived. A workspace sent
  back is listed again the next time its workflow is turned off.
- **Routes:** `<backoffice>/crombolo/api/approvals/switch` and `…/switch/{workflow}` (GET: the
  switch and the workspaces to decide; POST `{ on: true }`, or `{ on: false, accept, reject,
  configuration }`); the remote protocol's `workflows-switch` and `workflows-switch/{workflow}`,
  offered as `workflows-switch` (`packages/server/src/workflows-switch.ts`).
- **Command line:** `crombolo workflows off --accept <workspace>… --reject <workspace>…
  --keep|--remove`, `crombolo workflows off <workflow> --accept … --reject …`, and `crombolo
  workflows on [<workflow>]`; refused while a waiting workspace is not named. `workflows list`
  says `off` beside a workflow turned off.

## The workspaces in a workflow (story 693)

**An administrator follows a workflow's work from its own page,** without opening the Inbox as
an approver. Read only: nothing is decided from here.

- **The *In progress* tab** on the workflow's page (artboard 30) lists each workspace waiting at
  a stage of it, sent back by it, or approved and scheduled: *Workspace*, *Sent by*, *Stage*
  (each stage waiting, with how many of how many have approved; the stage that sent it back;
  *Approved* for one scheduled), *State* (*Waiting*, *Sent back*, *Scheduled · <when>*) and
  *Sent*, filtered by *All*, *Waiting*, *Sent back* and *Scheduled*, each with its count.
- **A workspace under two workflows is listed on each,** with its stage in that one. One sent
  back is listed only on the workflow that sent it back; the others' parts were withdrawn with
  it. One scheduled is approved and waits for its time (story 788); one published on its last approval by
  an earlier release, its pages waiting, is listed until their time passes.
- ***Open*** switches the tab to the workspace, read only, as an approver's look round does
  (story 667): an administrator looks round any workspace whose latest request waits or was
  sent back (`inAWorkflow`, `packages/server/src/workspace-approvers.ts`). A scheduled one's row has no *Open*.
- **The *Workflows* card's list** has an *In progress* column for administrators (artboard 23):
  the count, linking to the tab (`?workflow=<alias>&tab=in-progress`).
- **Routes:** `<backoffice>/crombolo/api/approvals/workflows` carries `inProgress`, the count,
  on each workflow for an administrator, and `…/workflows/{alias}/workspaces` lists them (403
  for anyone else); the remote protocol's `workflows/{workflow}` (by alias or name, offered as
  `workflow-workspaces`) answers the workflow, with `inProgress` for an administrator's
  credential. One place works them out: `WorkspaceRequests.inProgress`.
- **Command line:** `crombolo workflows show <workflow>` lists them under *In progress*, and in
  `--json` as `workspaces`, when the person asking is an administrator.

## The gate

**A covered change is made in a workspace, never onto Main** (story 669). The document
operations (`@crombolo/content`, story 170) refuse a write to Main of a page a workflow covers
— making, saving, publishing, scheduling, taking down, moving, copying, sorting, deleting,
rolling back, publishing a branch, and who may see it — with the kind `covered`, naming the
workflow: *<workflow> covers "<page>": make the change in a workspace.* Coverage is
`workspaceCoverage`'s rule (story 664, `coveredInMain` in
`packages/server/src/workspace-requests.ts`): the nearest branch root above the page, where it
stands and, moved, where it goes, else its content type; a take-down only by a workflow covering
unpublishing. A publisher every covering workflow lets skip it may still make a save or a
publish there, when they ask: [Skipping a workflow](#skipping-a-workflow-story-671).

Being in one place, it holds wherever a write starts: the Management API (a `409` problem with
`operationStatus: "Covered"` and `covered: { workflow, page, key }`), the plugin's routes, the
remote protocol, site code (`site().content`, a `400` in those words), the command line and API
clients alike. Who is acting decides only whether it applies:

- **A person, a command-line run or an API client** is refused, administrators included,
  unless they ask to skip it and may (story 671), or an administrator publishes without
  approval, with a reason (story 672): [Publishing without approval](#publishing-without-approval-story-672).
- **The site itself** — the schedule, an approved request — acts on what was
  already decided and is not gated.
- **Not gated:** the recycle bin, kept in Main alone (restoring, emptying, deleting from it), and
  a page's domains.
- **Rolling back** a covered page or Library item is refused in Main as any covered change, and
  made in a workspace (story 691,
  [docs/workspaces.md](workspaces.md#rolling-back-in-a-workspace-story-691)): the back office's
  prompt opens one holding the rollback, and `crombolo content rollback` names `--workspace`.

`tests/covered-in-main.test.ts` walks every Management API document write
(`DOCUMENT_WRITE_OPERATIONS`), refusing each for a covered page or naming why it is exempt, and
fails if Main's document operations are made anywhere but `node-operations.ts`, with the
workflows asked.

**In the back office** a Save or Publish refused so asks, in a dialog titled *<workflow> covers
this page*, for a *Workspace* name, starting as the page's; *Create workspace* opens it, sends
the same request there, so nothing typed is lost, and switches to it, a toast saying *Saved in
<workspace>* (story 792); *Cancel* leaves the
refusal as it was (`covered-prompt.js`, its decisions in `covered-prompt-model.js`). Where the
refusal says `maySkip`, it offers *Publish without approval* too (story 671), which sends the
same request to Main again with `Crombolo-Without-Approval`, as it does the publish that
follows a save, and stays in Main.

### A covered page's bottom bar (story 716)

A page a workflow covers, open in Main, says on its buttons that its change is saved to a
workspace, so the dialog above no longer follows a button that promised something else:

- **Save** and **Save and preview** each hold *Save as new workspace* and *Save into
  workspace*. For anyone but an administrator a click opens the menu, so nothing is done that was
  not chosen. *Save as new workspace* asks for its *Name*, starting as the page's, opens it,
  saves the change there and switches to it; a page's is one publishing request, a `save-draft`
  `into` the new workspace with what is typed (story 785). *Save into workspace* lists the workspaces the person
  may change (open, theirs or shared with them, not waiting for approval), each with whose it is
  and how many changes it holds, and is not offered where there is none; choosing one already
  changing the page says *<workspace> already changes this page.*, with *Open it there* (the
  page in that workspace, in a new tab), and saves nothing. *Save and preview* then opens the
  preview, as Umbraco's does, of the workspace's draft (story 721,
  [workspaces](workspaces.md#previews-in-a-workspace-story-721)). A save that is cancelled,
  refused or fails leaves the page as typed in Main, and a new workspace it opened is discarded.
- **An administrator** keeps a plain click: *Save* keeps the draft in Main, with no dialog and no
  reason, and publishes nothing; *Save and preview* saves it so and previews it. This alone
  changes the gate's rule: the save carries `Crombolo-Draft-In-Main: true`, and the document
  operations let it past (`draftOrCovered`, asking `mayDraftInMain` in
  `packages/server/src/without-approval.ts`: an administrator signed in for themselves, never CI,
  an API client or a sign-in through a provider), noting the workflow; the audit log's entry says
  *Saved as a draft in Main, which "<workflow>" covers*. Only making and saving a page take it;
  anyone else's save with it, and a publish, meet the covered refusal.
- **Publish without approval** takes the place of *Save and publish*, with *Schedule publish*,
  *Publish with descendants* and *Unpublish* in its menu, only for those who may use it: a
  publisher every covering workflow lets skip it (story 671), and an administrator, who is asked a
  *Reason* first (story 672). Nobody else sees a publish button.
- **Where Main takes changes only from a workspace**, every page's *Save* is the menu, an
  administrator's too, and the publish button is story 703's.
- **A site's own code, the command line and *Publish to Main*** publish through one request that
  keeps the same rules (story 785, [`workspaces.md`](workspaces.md), "One request for each
  publishing action"): what a workflow covers is sent for approval, kept in its workspace (*Publish
  to Main*) or refused (`--to-main`), never published past it.
- **The server's answer.** `GET <backoffice>/crombolo/api/workspaces/save-choices?page=<key>`, or
  `?parent=<key>&type=<key>&name=<name>` for a page being made, answers `{ covered, saveInMain,
  publish, offered, into }`: `publish` is `keep` (the bar as it is), `skip`, `reason` or `none`, and
  `into` whether there is a workspace to save into. With `&workspaces=true`, asked once *Save into
  workspace* is chosen, it lists them as `workspaces`, each `{ key, name, mine, owner, changes,
  changesThis }` (story 777: reading what each holds is too much for every item opened). A save into a workspace from
  Main carries `Crombolo-Saved-From-Main: true`, and the workspace scope refuses it (`409`, titled
  *<workspace> already changes this page.*) where the workspace already changes the page; one
  waiting for approval, or not the person's, is refused as any write to it is.
- **Asked as the page opens**, a new page beneath a covered one included. A page that becomes
  covered while it is open keeps the bar it opened with, and the server's refusal still opens
  the dialog above. A page no workflow covers, or one whose workflow is turned off, keeps
  Umbraco's bar with the two choices added ([below](#save-where-nothing-covers-the-item-story-777));
  any page in a workspace keeps Umbraco's bar.
- **Built as story 703's button is:** plugin workspace actions overwriting Umbraco's *Save*,
  *Save and preview* and *Save and publish* while a condition holds, with their own menu items
  and an element that opens the menu on a click (`covered-save.js`); its decisions are in
  `covered-save-model.js`, tested in `tests/covered-save-backoffice.test.ts`;
  `tests/covered-save.test.ts` holds the server and `tests/browser/covered-save.browser.ts`
  each journey.
- **Media, Library items, and the types, code and settings** a workflow covers by kind say the
  same ([below](#an-item-of-a-kinds-save-story-720)).

### An item of a kind's Save (story 720)

Media, a Library item, and a type, template, file or setting a workflow covers by kind (story
684), open in Main, say on their *Save* that it saves to a workspace, as a covered page does:

| | Anyone | An administrator, besides |
|---|---|---|
| A Library item | *Save as new workspace*, *Save into workspace*; no publish button | A plain *Save* keeping the draft in Main; *Publish without approval*, asking a *Reason*, with *Schedule publish* and *Unpublish* |
| Media, *Types and code*, *Settings* | *Save as new workspace*, *Save into workspace* | *Save without approval*, asking a *Reason* |

- **Only a Library item has a draft.** Saving media, a type or a setting makes it live at once,
  so a plain *Save* there would publish without approval: an administrator has *Save without
  approval* in the menu instead, which opens 716's reason dialog and goes through story 672's
  reason path (the audit log's `Without approval`, the approvers passed over told once). As
  before, a reason lets a make or a change through, not a move, sort or delete.
- **The plain Save of a Library item** carries `Crombolo-Draft-In-Main: true`; the Library's kind
  gate lets an administrator's make or save past (`kindCoveredInMain`, asking `mayDraftInMain`;
  the element operations' `create` and `save` mark their write `draft`), and the audit log says
  *Saved as a draft in Main, which "<workflow>" covers*. A publish, anyone else's, and the same
  header on media, a file or a setting meet the covered refusal.
- **Which workspaces.** `GET <backoffice>/crombolo/api/workspaces/save-choices?kind=<media |
  library | types | settings>&item=<name>` answers `{ covered, saveInMain, withoutApproval,
  publish, offered, into }`, and `workspaces` as above: covered where any workflow names the kind (or
  Main is workspace-only), and each workspace's `changesThis` read from its marks by the name the item's tree knows it by (a
  key, a file's path as `%2Fsite%dot%css`, `form:<alias>`, and a setting by the file a workspace
  keeps it in, story 544's `settings/seo.jsonl`, `settings/media-access.jsonl` or
  `settings/synonyms.jsonl`: `SETTINGS_FILES` in `covered-save-model.js`). A save into a workspace from Main
  carries `Crombolo-Saved-Item: <name>` beside `Crombolo-Saved-From-Main`, on its first write
  only (a type's save is several), and the workspace scope refuses it (`409`, *<workspace>
  already changes this item.*) where its marks hold the item.
- **Built on 716's pieces.** Umbraco's workspaces (`Umb.Workspace.Media`, `.Element`,
  `.DocumentType`, `.MediaType`, `.MemberType`, `.DataType`, `.Template`, `.PartialView`,
  `.Script`, `.Stylesheet`) get buttons overwriting their Save (and the plugin's own type Save,
  story 501), listed in `KIND_BARS` in `covered-save-model.js`, each taking on the conditions of
  the button it stands in for, with the condition `Crombolo.Condition.CoveredKindSave`. The
  plugin's own screens use `crombolo-covered-save` (`covered-save-button.js`), or `covered` on a
  `dialog-actions.js` action: *SEO & sharing*, the not-found page, synonyms and who may see media.
- **As 716's:** any item in a workspace keeps its buttons, and one no workflow covers has the two
  choices beside its Save ([below](#save-where-nothing-covers-the-item-story-777)); one
  covered while it is open is still caught by the server, with the dialog above. An extension's
  settings, which that dialog does not reach either, keep their *Save*. Tested in
  `tests/covered-save-kinds.test.ts`, `tests/covered-save-backoffice.test.ts` and
  `tests/browser/covered-save-kinds.browser.ts`.

### Save where nothing covers the item (story 777)

On an item no workflow covers, open in Main where Main can be changed directly, *Save* does what it
did, and a menu beside it holds *Save as new workspace* and *Save into workspace*, with story 716's
dialogs and refusals: pages (a new one too, and on *Save and preview*), media, Library items,
*Types and code* and Settings. *Save and publish* and its menu are as they were.

- **Umbraco's own buttons stay.** The two choices are `workspaceActionMenuItem`s for Umbraco's *Save*
  and *Save and preview* (and the plugin's type Save), so a click, its permission and its look are
  untouched, and it sends no `Crombolo-Draft-In-Main`. `crombolo-covered-save` draws the same on the
  plugin's own screens.
- **Whether they show:** `save-choices` answers `offered`, false on a site whose content is locked,
  and `into`, without which *Save into workspace* is left out.
- **What counts as saved** in a workspace is a write that changes something: an upload or a
  validation the server took is not one, so a save refused after it leaves the page as typed in Main.
- ***Open it there*** opens the item at its own address, whatever its kind.
- Tested in `tests/covered-save.test.ts`, `tests/covered-save-kinds.test.ts`,
  `tests/covered-save-backoffice.test.ts`, `tests/covered-cli.test.ts` (`--workspace` on such a
  page) and `tests/browser/save-choices.browser.ts`.

**A publish** that publishes or takes down a covered page without its workspace's approval (a
staged change applied as it came) is refused, naming the workflow. On a locked site a change a
workflow let through where it was made is not asked again
([below](#a-locked-site-takes-what-was-let-through-stories-598-676)).

**Bundles and imports** carrying what a workflow covers go through it whole
([below](#imports-go-through-the-workflows-story-695)).

### Imports go through the workflows (story 695)

An import that carries a page, media or Library item or file a workflow covers is staged **whole**
into a workspace, uncovered changes included, and sent for approval; Main is unchanged until the
last approval publishes it. Every import comes this way: `crombolo site import`, `site apply` (here
and `--profile`), the Changes dashboard's import, `start --bundle` on a site that is not starting
for the first time, and a change applied as it came (`PUT changes`) that a workflow here covers
and none let through where it was made. One that carries nothing covered is written to Main as
before.

- **One way in.** `installBundleContent` decides (`coveredInSet` and its kinds, as stories 669
  and 684 read them, or `mainWorkspaceOnly`) and hands the import to `import-staging.ts`, which
  stages it as story 399 stages a site (`stageSite` with `asImport`, measured from Main now),
  sends it (story 664) and answers `{ workspace, request }`. The command line's paths reach it
  through a server in their own process (`localStager`), the remote's and the dashboard's
  through their own; `start --bundle`'s content-only bundles ask the same, and `PUT changes`
  sends through `sendStaged`. What the import's answers keep or leave out is honoured
  (`leftByAnswers`); a page live where it came from goes live with the workspace, one that was not
  arrives down, and one down here comes back with `--publish` alone (story 793). A
  publish's findings are accepted as it is sent: an import writes what it brings.
- **Covered as approval reads it.** Once staged, the workspace's coverage (`workspaceCoverage`)
  is asked; where no workflow would approve any of it after all (a draft no workflow covers the
  publishing of), it is set aside and the import written to Main as one nothing covers.
- **Locked by default.** Nothing is edited in it, so what is approved is what the import
  brought. `--editable` (*Editable* on the dashboard), or *Make editable* afterwards, opens it to
  work in, after which story 665's rules apply to its sender.
- **The import's rights stand in.** While it is locked, whoever may run the import ("Apply
  changes", and "Install code on this site" where it carries code) may send it and have it
  published at the last approval, rather than holding each change's own permission (`mayStage`,
  asked by `sendable` and `checkedMerge`). A send-back returns it still locked, to be sent again.
- **Its workspace** is named by `--workspace <name>` (the dashboard's *Workspace*), or after the
  import and the day ("replace from site.tgz, 20 Dec 2026"), owned by whoever ran it. Naming one
  that exists stages into it only where it is theirs and still staged. With `--keep-edits` (story 877) it updates one opened to
  work in, which is not sent again ([content transfer](content-transfer.md#an-import-into-the-same-workspace-again-story-877)).
- **The request** goes at once, its note "Imported from <the import>", to the Inbox as any other.
  Where sending is refused (a stage nobody can approve), the workspace waits and the refusal is
  said (`notSent`).
- **`start --bundle`** with covered items needs `--owner <user>`, who owns and sends the
  workspace; without it the start refuses, naming `--owner` and `--skip-workflows`. A bundle
  staged and waiting, or staged and published, is not staged again at the next start. A site's
  first start writes its content whole: nothing is in Main yet for a workflow to keep.
- **An administrator writes it to Main instead,** never by default: *Skip the workflows* on the
  dashboard (the workspace fields go, "Everything is written to Main without approval.", and the
  button reads *Import*), or `--skip-workflows` on every command (an administrator's sign-in or a
  CI deploy; no reason asked). Each is in the audit log as *Workflows skipped*, naming the items
  and their workflows. Never past Main workspace-only.
- **Unchanged:** syncing files on disk, pushes, the site's own code and workflow files (a staged
  replace never deletes a workflow or member type), member types, and a change a workflow let
  through where it was made applied on a locked site (stories 598, 676). What no change carries
  (the site's own code, public files) is named as not staged.
- **`leftOut` is gone**: the command line's text and `-o json` name the workspace and request
  (`workspace`, `request`). The workflows read are those already here, not ones the bundle
  brings.

#### An unattended import under Main workspace-only (story 700)

A deploy nobody watches (`crombolo site import|apply --to-main`, here or `--profile`; `toMain: true`
in `Crombolo-Options` on the remote's `bundles` route; `toMain: true` to `importStager` in code) is
staged as above, then, when nothing in its workspace is covered, published at once as its importer,
with *Publish* in the audit log
("as it was imported"). When anything is covered it is sent for approval exactly as without
`--to-main`. Off workspace-only `--to-main` is taken and ignored. The Changes dashboard does not offer it.

- **The import's rights.** The publish needs what staging needed (decision 4 above): "Apply
  changes", and "Install code on this site" where it carries code; no administrator. It is
  `WorkspaceRequests.mergeImported`, made while the workspace is locked, so `checkedMerge` asks
  `mayStage` (`importRights`) in place of each change's own permission. Refused, or blocked by
  Main, it is left in its workspace as without `--to-main`, and `notSent` says why ("You may not
  make every change it holds.", with the refusal in `items`). `--editable` opens it only then.
- **What happened** is in the answer: `publishedToMain: { changeId }`, or `request` (sent), or `notSent`
  (left), on the command line's `-o json`, `contentImport`'s `staged` and the remote's answer.
- **From code:** `importStager(config, { workspace?, owner?, editable?, toMain?, server? })`
  from `@crombolo/cli` returns `{ stage, server, close }`, passed as `contentImport`'s `stage`; it
  makes a server in the process only when an import has to be staged, and stages as `owner`, the
  person signed in, or the site's administrator. The command line's `localStager` is built on it.
- **One database pool (story 707).** `contentImport(config, { ...input, server })` does the whole
  import on that server's database, opens none of its own and leaves the server open; the stager
  stages through the same server. Given only a stager, under workspace-only `contentImport` borrows
  the stager's server, made up front (`stager.server()`), rather than opening a database beside
  it; off workspace-only it borrows one only where the stager already has one. `close()` closes only
  the server the stager made. The command line passes the stager's server to the import under
  workspace-only. The stage function is tied to its stager by a `WeakMap` in `stager-server.ts`, so a
  host passing `stage: stager.stage` changes nothing.

### Main takes changes only from a workspace

A site setting `CROMBOLO_MAIN_WORKSPACE_ONLY=true` (`mainWorkspaceOnly`) treats every write to Main as
covered, pages and every kind alike, whether or not a workflow covers it. It is the same gate
in the same places — `coveredBy` in `node-operations.ts` answers `mergeOnlyInMain`
(`workspace-requests.ts`) in place of `coveredInMain`, and `kindCoveredInMain` refuses every
item when given `workspaceOnly` — so every path meets it, administrators included. The refusal is
the kind `covered` with `covered: { workspaceOnly: true, page, key, kind? }` and no workflow:
*Main takes changes only from a workspace: make this change in one.*, titled *Main takes
changes only from a workspace*. It comes before the workflows: no skip (671) and no reason (672)
gets a write past it, so the prompt offers only *Create workspace*. What is exempt from the
gate above is exempt from it (the recycle bin, domains, workflow files, syncing files on
disk, pushes, the site itself). Every import is staged (story 695): one nothing covers is left
in its workspace for its owner to publish, not sent, or with `--to-main` published at once (story 700). The publish is
unchanged: a workspace no workflow covers publishes directly; one a workflow covers waits for
its approval. `tests/main-merge-only.test.ts` walks every write route with it on.

### What Main takes all the same (story 906)

`KindItem` says two things of a write that the gate reads. The whole list of which place takes what is
in [`workspaces.md`](workspaces.md#which-place-takes-what-story-906).

- **`arranges`**: a folder, or a type moved in its tree. It is let through by the setting and
  by every workflow.
- **`mainOnly`**: a member type, which no workspace holds. The setting lets it through. A workflow covering
  types refuses it, with `mainOnly: true` in `covered`, and an administrator goes ahead with
  a reason for any act, where other kinds take one for making and changing alone. The refusal says
  *Give a reason to publish without approval*, or why nobody may, and the prompt offers no workspace.
  An import in *Settings → Schema* that brings one is asked as that member type's change.

## A stage nobody can approve (stories 229, 676)

Who could approve a stage is the enabled people in its groups: not a service account, not
a disabled or locked account, and not the sender where `self-approval = "refused"`. The
same count sets what `required = "majority"` and `"all"` need, so a disabled member holds
nothing up.

- **Sending a workspace is refused** while any stage of a workflow it would be sent to has
  nobody who could approve it, naming the stage and its groups ("Nobody can approve "Legal
  review": Legal has nobody who can approve"), a group that is not there included, and who to
  ask. A workflow the sender skips is not asked, so not checked.
- **`crombolo workflows check`** names each such stage of the site's workflows, with its
  groups and how many requests wait there, and exits 20 when there is one. It reads who could
  approve from the site's database; with none yet it says so.
- **The Content status check**, "Approval workflows", names each such stage and how many
  workspaces wait at it. A workspace waiting there, its approver disabled or gone from the
  group since, says so on its stage (`nobody`). Nothing moves by itself: someone is added to
  the group, or the workspace is withdrawn.
- **The designer** marks a stage naming a group that is not here, from the site's files or
  deleted since, and offers to remove it.

## Webhooks for approvals (stories 441, 676)

Each step of a workspace's request raises a webhook another system can hear, once for the
request, naming the workspace, every workflow its request runs and the pages it touches:
`Crombolo.ApprovalSent`, `ApprovalStageReached`, `ApprovalApproved`, `ApprovalSentBack`,
`ApprovalWithdrawn`, `ApprovalSkipped` (a workflow its sender skipped, story 671),
`ApprovalReady` (approved and waiting to be published, story 787),
`PublishedWithoutApproval` (an administrator's, story 672) and `ApprovalFinished` (published at the
last approval, or with every workflow skipped). Each carries the facts and never a note, a
comment or a reason ([`webhooks.md`](webhooks.md)). A webhook may be narrowed to some
workflows, and by the types of the pages in it. `ApprovalStalled` stays in the catalog, raised
by nothing since story 692; story 619 decides whether it goes.

## A page's own request is gone (stories 669, 692)

No page is sent for approval on its own: a covered change is made in a workspace and the
workspace is sent. Story 669 stopped new ones; story 692 removed the rest of the path. Its
routes answer as any path nothing serves does (`page/:key`, `page/:key/send`, `request/:key`
and its decisions, `waiting`, `in-flight`, `history` and `requests` under
`<backoffice>/crombolo/api/approvals/`, and `approvals/pages/:page/:verb` on the remote
protocol); the bottom bar's *Send for approval* and *Request unpublish*, the page's *Workflow*
tab, the schedules job's sweeps of a page's requests and the per-page Inbox items went with
them.

- **Migration 152** (`RemoveRequestsForOnePage`, release 0.108.0) deletes every request with
  no workspace, with its stages and history; a workspace's are left as they were. The audit
  log keeps who sent and decided each, when and at which stage; the notes are gone with them.
- **It refuses while one is open,** waiting or approved and waiting for its time, naming each
  and where it waits: *A page's own request is still open: "Terms" waits at Legal review in
  Sign-off. Approve, send back or withdraw each on the release before, then upgrade.*
  `crombolo upgrade check` names them first (`perPageRequests`, each with its `stages`),
  whether workflows are on or off, and exits 21 while any is open.
- **The tables stay**: `approval_request`, `approval_step` and `approval_history` hold a
  workspace's parts. The columns only a page's request used (`node_key`, `cultures`,
  `event_id`, `schedule`, `action`, and the index on `node_key`) go with story 619.
- **A page's Info tab** shows the workflow covering it instead (below).

## A locked site takes what was let through (stories 598, 676)

A site whose content is locked (`CROMBOLO_CONTENT=locked`, [`changes.md`](changes.md)) takes
a change a workflow let through where it was made: its own copy of the workflow doesn't ask
again, so a change published there publishes, takes down and schedules as it says to.

- **The change carries who let it through** (`approvals` in its bundle): each workflow that
  approved its workspace, with who approved; each its sender skipped (`skippedBy`); each an
  administrator published it without (`notApproved`, who and why). The locked site's publish records
  them on its own change, so a change passed on again carries them too.
- **It names the pages they cover** (`covered`), as it is sent: the pages a workflow covers
  where it was made, and for a change that carries `approvals`, only those a workflow among
  them covers. A staged change is not asked again for those.
- Everything else is still asked about on the locked site: a page no such workflow covers; a
  workspace sent before it was published, page edits since a point, and a whole site staged as a
  change; a change opened to work in, which is sent for approval there; any change sent by a
  site older than 0.100.1.

A site that is edited itself sends what a publish brings for approval, as a workspace.

## A workspace sent for approval (story 664)

A workspace is sent for approval as one request (`crombolo workspace send`, the routes in
[workspaces](workspaces.md#sent-for-approval-story-664)), rather than each page it publishes
being sent on its own at its publish.

- **Which workflows.** `workspaceCoverage` (`packages/server/src/workspace-requests.ts`)
  finds every workflow covering anything the workspace makes, changes, publishes, takes
  down, moves or deletes, by a page's rules: the nearest branch root above it (where it
  stands and, moved, where it goes), else its content type. A take-down asks only a workflow
  covering unpublishing. Media, Library items and the files of types and code and of
  settings are covered by each workflow naming their kind (story 673; a file item is keyed
  by its path, of kind `types` or `settings`). The Inbox (666), the bar (668) and the
  permission to send (665) use the same function.
- **Side by side.** Each covering workflow gets its own part, an `approval_request` with
  `workspace_request_id` and no page (migration 141), with its own stages, `required`,
  `selfApproval` and `sendBack` as for a page. Sent back to an earlier stage, that part
  waits there and the workspace stays read only. Sent back to its editor by any workflow,
  all of it goes back: the other parts end, and the workspace opens again with the note.
- **Branching runs as for a page** (story 697, tested in `tests/workspace-requests.test.ts` on
  both databases): a stage with several arrows out starts them all; one with several in waits
  for each; a send-back to an earlier stage runs it and every stage after it again, discarding
  their approvals, while a stage on another branch keeps its own; the last approval publishes it.
  The test found no fault in the workspace path.
- **Decisions at the same moment** (story 705). Approving, sending back and withdrawing take
  the request's `approval_request` row (`rowLock(tx, 'update')`) and read its state and steps
  again under it, so two approvers on the two branches of a split each count, and the join is
  reached; a request decided meanwhile is refused, *This request has already been decided.* A
  workspace's part takes its `workspace_request` row first. Whether every part has approved
  is asked under that lock, in the decision's transaction, and only the decision that approved
  the last part publishes it. Withdrawing the workspace, sending it back whole and passing over
  workflows being turned off take the same row first and read it again: once it no longer
  waits, or every part is done and its publish is under way, they are refused, *This request has
  already been decided.*, so a workspace ends published or withdrawn, never both. An
  administrator's publish without approval claims the parts still waiting under the same lock
  before it publishes, gives them back if the publish is refused, and finishes the request in a
  transaction under the lock. A request whose every part approved but which never published
  (its publish cut short) is published on its approvals by an administrator's publish without
  approval; withdrawing it stays refused. A workflow changed or removed (story 674) restarts or
  withdraws each request under its row's lock, a workspace's request's row first. The publish
  itself refuses a workspace already published, *This workspace was published already.*, so two
  publishes at once cannot both write. SQLite has one writer and is left alone, as `rowLock` does.
- **The last approval publishes it,** as its sender, rehearsed again first: a conflict or
  finding that has come up since sends it back, naming it, and nothing is written. Its
  publishes and take-downs happen in that publish, approved. Held, or approved after its time, it
  waits instead ([below](#held-once-approved-story-787)).
- **A time on the request** (`--at`) schedules the whole workspace for then at the last approval, as its
  sender (story 788, [workspaces](workspaces.md#scheduled-story-788)): nothing of it is live before. A workflow without `scheduling`
  refuses a time.
- **Parts are decided only through the workspace** (`approvals/workspaces/{workspace}/…`),
  and raise a workspace's webhooks (story 676).
- **Audit.** Sending, each decision (as `Workspace` entries), sending back, withdrawing and
  the publish (`Published on approval`, then `Publish`) are in the audit log; the change the publish
  makes records each workflow and who approved it (`content_transfer_run.approvals`).
- **Only so:** a workspace a workflow covers is not published directly; its publish is refused,
  *A workflow covers this workspace: send it for approval.* An administrator may publish it
  without approval, with a reason (story 672, below). A staged change applied as it came is
  not asked.
- **In the Inbox** (story 666) as one item, and marked item by item: below.
- **Its people see where it stands** (story 697): each part's stages as its graph, who
  approved each and when, and its items by stage with each mark
  ([workspaces](workspaces.md#where-its-approvals-stand-story-697)). A part's stages carry
  `approvedBy` (who and when, on its visit now) in the engine's view; for a request no longer
  waiting, each stage's last visit in the run that ended it — a visit counts unless a stage
  before it ran again after it — and `sentBack` on the stage that sent it back.

## What a workspace takes away (story 842)

A property, type or language removed, a page's draft in Main published over, a schedule changed, an
address gone: whatever a publish asks to be accepted by name ([what a change
costs](schema-as-code.md#what-a-change-costs-and-what-is-accepted-by-name-story-382)) is accepted by an approver. The
sender sends the workspace without accepting it; a conflict or a refusal still stops the send.
`packages/server/src/workspace-acceptance.ts` weighs it.

- **What is listed.** Each has an `id` (`property-retired:page.subtitle`), a `title` ("Subtitle removed from Article")
  and what goes with it, `loses` ("12 pages lose their subtitle, 2 edited, 2 deleted", or "No pages"). A page or media item
  the workspace deletes is decided with its own row where a workflow asked covers it ([below](#a-deletion-its-workflow-decides-story-925)),
  and is listed here where none does. A type's
  template deleted, with nothing left to draw the type, says "12 pages lose their template, 9 live" (story `837`).
- **Approve waits** until each is accepted: *N still to accept* (`409`), from the Inbox, the command line and the remote
  protocol. Any approver the request waits on may accept or reject any of them, whichever workflow covers it, or none.
- **Accepted once.** Later stages and the other workflows see who accepted it and when, and are not asked again. It
  stands for the next round too, as an item's mark does.
- **Worked out again** at each approval and before the publish. An acceptance keeps the numbers it was given for
  (pages, media items, members and Library items). It stands while none has grown; once one has, it is asked again,
  showing what it was ("Was 12 pages"). Something new is asked too.
- **Accepted as it was shown** (story `920`). A mark may carry the item's `accept`, as the request showed it. Where more goes with
  it by then, the mark is not kept and the answer is `409` with the new count. The back office always sends it. Without it,
  the mark accepts the item as it is at that moment.
- **Rejected,** it works as an item rejected: the stage that rejected it can't approve, and the workspace goes back only by
  *Send back*. Saying why is optional, in [its thread](comments.md#a-rejections-thread-story-849). The rejection goes once a number has fallen. The same stage's acceptance replaces it.
- **Sent back,** the sender sees each with who accepted or rejected it and when. *Undo change* on a rejected one undoes every
  change to the type, the languages, the file or the page it comes from, and asks first.
- **The sender is asked** where nobody else will be: every workflow skipped, or a send that would publish at once
  because the sender approves it themselves. An administrator publishing without approval accepts what no approver has.
- **At a set time** what was accepted is used, and the publish stops where more would be lost by then. A
  release and a held workspace do the same.
- **From the command line** a sender may accept with `--accept-lossy`; that stands, and the approvers see it accepted.
- **The pages** are read from `losing?item=<id>&skip=&take=`, under `workspaces/{key}`, `approvals/workspace/{request}` and, on
  the remote, `approvals/workspaces/{workspace}`: `{ total, hidden, items }`, those the workspace changes first. `hidden` counts
  those the reader may not open, which are not named. An item has its `name`, `where`, what the workspace does to it
  (`does`: `new`, `edited`, `deleted`, `moved`, `taken-down`) and why it was not live (`was`: `down`, `never-published`,
  `in-recycle-bin`). Only pages are listed: media items, members and Library items are counted.
- **Where it is kept.** A mark is a `workspace_mark` of kind `loss`, its version the numbers it was given for. What the
  sender accepted is on the request, as `<id>@p12.m0.u0.l0`; a plain id or kind accepts whatever it comes to. A server of
  0.113 or before running beside does not know either, and so asks again rather than publishing.

### A deletion its workflow decides (story 925)

Its row says how many go with it, *12 pages go with it*, with the pages listed as above.

- **An approval covers what was shown.** Approving sends each deletion's `accept`. Where more goes by then, the approval is refused (`409`, *"Terms
  deleted" has changed since you looked. Now 2 pages go with it. Approve it again to go on.*) and the row shows the new count. A program that sends none
  approves what goes at that moment.
- **At several stages, or in several workflows covering it,** the largest count approved stands.
- **What is added after** isn't taken. The last approval of another workflow sends the workspace back, as when Main has changed. One held, or at a time, isn't
  published: open it to change and send it again. A release asks whoever publishes it. Fewer than were approved go ahead.
- **What its sender accepted** doesn't stand for its approver.
- **Where it is kept.** A `workspace_mark` of kind `loss` for the stage, with the request. One approved before 0.116.0 has none: it is taken at what
  goes when the last approval is given, and where that was given already, whatever goes.

## Held once approved (story 787)

A workspace's request can be held, so its last approval does not publish it: it is `approved`,
waiting to be published by hand, and still read only.

- **Who holds it.** Its sender as they send it (`hold` on the send, `--hold`), or any approver at
  any stage as they approve (`hold` on the approval, `--hold`). `workspace_request.held_by`
  (migration 163) is the first who asked. A hold is never taken off: it ends with the request,
  published, withdrawn or sent back.
- **A time that passed.** One with `publishAt`, not held, whose last approval comes after that
  time, waits in the same way: `publish_at` is cleared and kept as `passed_at`. Approved before
  its time and not held, it is scheduled for it (story 788). Held with a time to come, the hold wins: it
  waits, and published by hand all of it goes live at once.
- **Approved and waiting** (`approved_at`, since when; no limit): nothing is in Main. Every change
  to it is refused, *Approved, so it can't be changed.* It can no longer be decided, sent, deleted
  or published without approval, nor published together with others: *"X" is approved: publish it on its
  own.*
- **Who publishes it** (`WorkspaceRequests.mergeHeld`, the workspace's own `publish` route): someone
  working in it, or an administrator, where one with a staged change also needs *Apply changes*
  as any publish of it does. They must also be able to make each of its changes themselves, except
  what a workflow approved; else it is refused, naming what they may not do. An approver who is
  not in it may not publish it.
- **As whom.** It is written as its sender, as the publish at the last approval is, so the sender's
  rights are checked again, and a sender who can no longer sign in stops it. The change records
  each workflow and who approved it. The audit log's *Published on approval* names who pressed it.
- **Refused, it stays approved.** The publish is rehearsed against Main as it is then. A conflict, a
  loss nobody accepted (story 842), or a right lost writes nothing and is answered in words. It
  runs on the approvals it has: a workflow changed or turned off since asks nothing more, and still stands in
  for its sender's rights where it did. So does the publish at the last approval (story 971).
- **Opened to change** (`POST workspaces/{key}/reopen`), by anyone working in it: the request ends
  `withdrawn`, *Opened to change by <name>.*, its approvals with it, and it is sent from the
  start. Its sender's withdraw does the same.
- **Given a time** (story 788), by whoever may publish it: it is published then on its approvals, as
  whoever set the time. What was approved is what is published: changed since, it is not. *Change it* takes the
  time off with the approvals.
- **Told once.** Its sender and whoever held it each have an Inbox item, "<name> is approved and
  ready to publish" (`approval_notice.kind` `ready`), and an e-mail where the site sends them; one
  person who is both is told once. Published, opened or withdrawn, the item is read for them.
  `POST <backoffice>/crombolo/api/inbox/ready/{id}/read`; `crombolo inbox --kind ready`.
- **Turning workflows off** asks nothing about an approved workspace, which needs no more
  approval. One still waiting and held, accepted there by an administrator, is published.
- **At the upgrade** a request already waiting is held by nobody, and is decided as it was sent.

### In a release (story 790)

A workspace in a release waits once approved, with nothing asked at the send, and goes live with the release
([workspaces](workspaces.md#releases-story-790)). Until it is taken out it is not published alone, with or without
approval, and a time sent with its request is refused. Each keeps its own request: one sent back or withdrawn is
sent back alone, and the release is not ready. A conflict settled by taking another workspace's value opens an approved one
to change, so it is sent again. One still waiting starts its approval again (story 971), at the first stage of every
workflow its sender didn't skip, and its sender and those approvers are told by e-mail. Its history says who settled it
(`restarted`), and *A stage reached* (`Crombolo.ApprovalStageReached`) is announced again. Where its last approval has
just been given, the settling is refused. Turning a workflow off leaves one waiting in a release approved, not published.

## Skipping a workflow (story 671)

A publisher's skip, per workflow, chosen each time and never assumed.

- **Off unless written.** `publishersMaySkip` is `false` unless the workflow's file says
  `true`: in the schema (a file leaving it out reads as `false`), the designer's new workflow
  and `crombolo workflows new`. Before 0.106 it was `true` unless written: a workflow whose file
  does not state it stops being skippable at the upgrade, and `crombolo upgrade check` names
  each one (`unstatedSkip`), changing nothing. Its canonical text, and so its version, changes
  with the value, so a waiting request under it meets its `onChange` at the next sync.
- **Who may.** Where the workflow allows it, a sender who may publish every page it covers in
  the workspace (an administrator always may), signed in for themselves: not a command line
  with nobody signed in, nor a sign-in through a provider (story 367). A workflow naming a kind
  (story 673) has no publisher's skip. `skipRefusal` and `workspaceSkips`
  (`packages/server/src/workspace-requests.ts`) decide it, in the words of `SKIP_WORDS`:
  *"<workflow>" does not let publishers skip it.*, *"<workflow>" covers more than pages, so it
  cannot be skipped.*, *Skipping "<workflow>" needs someone signed in who may publish every page
  it covers.*, *A sign-in through a provider never skips a workflow.*
- **On the send.** `POST workspaces/{key}/send` takes `skip`, the workflows by alias, name or
  key; the check (`check: true`) answers each workflow's `maySkip`. A skip not allowed is
  refused (`403`) and nothing is sent. Each workflow skipped is a part in the state `skipped`,
  its history one `skipped` entry by the sender, and nobody is asked; every other covering
  workflow runs. The publish's rehearsal and the publish itself take Publish and Unpublish of the
  sender for what only skipped workflows cover (`approvedActs(coverage, skipped)`).
- **Every one skipped** publishes at once, or at the time sent with it, by the sender's own permissions, Publish included:
  the request ends `published`, its parts all `skipped`.
- **In Main.** A covered save or publish (making, saving, publishing, scheduling, taking
  down) goes ahead when the write asks to skip (`Crombolo-Without-Approval: true` on the
  Management API, `--without-approval` on the command line) and every workflow covering it
  lets that person skip it (`skipInMain`). Moving, copying, sorting and deleting are made in a
  workspace, whoever asks. The `covered` refusal carries `maySkip: true` where they may, which
  the back office's prompt reads to offer *Publish without approval*; asked where they may not,
  the refusal names why.
- **The record.** Each skip is on the change (`content_transfer_run.approvals`, the workflow
  with `skippedBy`), on the request (the part *Skipped*, with who and when, on the request and
  the waiting panel) and in the audit log: `Skipped approval`, *Skipped "<workflow>" for
  "<workspace>"*, at the send; a workspace whose every workflow was skipped is
  `Published`, not `Published on approval`; a write to Main says *Skipped "<workflow>"* in its entry.

## Kinds in Main (story 684)

A change made in Main to media, a Library item, a file of *Types and code* or a *Settings*
value that a workflow's kinds cover is refused, naming the workflow, administrators included,
by the same `workflowKindOfFile` mapping a workspace uses. It is made in a workspace. A site no
workflow names a kind of is as it was.

- **One place per area.** Media and the Library: the media and Library operations
  (`guardedByKind`, `packages/content/src/kind-gate.ts`), wired in Main's construction in
  `node-operations.ts` alone, so the Management API, the plugin routes, the remote protocol,
  API clients and the command line all meet it. Types and code, and Settings: the rule
  `kindCoveredInMain` (`packages/server/src/kinds-in-main.ts`), asked by the Management API's
  scope for the type, template, partial, script, stylesheet and redirect writes; by
  `settingsScope` for every Settings card (SEO, synonyms, who may see media, extensions'
  settings); by the type designer's routes and those of forms, `seo/type` and the
  schema import; by `schema/edits` on the remote protocol; and by the command line's file
  writes (`packages/cli/src/support/kinds.ts`).
- **Who is asked.** People, the command line and API clients. The system (schedules, publishes,
  migrations) and members are not, as for pages.
- **The refusal.** `409`, `operationStatus: Covered`, titled *"<workflow>" covers <kind>*
  (*Brand covers Media*), its `covered` carrying `kind`. A workflow file is not a covered
  change to *Types and code* (story 674); nor is syncing files already on disk, a push, the
  site's own code or the recycle bin (restoring, deleting from it, emptying it).
- **Main's own.** What a workspace does not hold (Library folders, copying a Library item, a
  type's folders, copies and moves, a form's source, a type's
  kind) is refused in Main while a workflow covers its kind. Rolling back a covered Library item
  is made in a workspace, as a page's is (story 691).
- **No publisher's skip** (story 671). **An administrator's reason** (story 672) lets a make or
  a change through, not a move, sort or delete: recorded in the audit log as `Without approval`,
  *Without the approval of "<workflow>": <reason>*, and the approvers passed over told once,
  their notice of an item, with no link.
- **The back office** offers 669's prompt, titled by the kind, for the Management API and for
  its own routes of types and code and settings (`coveredFetch`).
- **The command line.** `--workspace <name>` on each command that changes them (`assets new`,
  `components new`, `forms new|update …`, `types new|update …`,
  `seo set|unset`, `media import|update|move|delete|folder new|access set`, `content … --library`),
  with `--without-approval --reason` for an administrator signed in.
- **Bundles and imports** carrying covered media, Library items or files are staged whole and
  sent for approval, as pages are (story 695). `--skip-workflows` writes them, on the record
  (`Workflows skipped`).

## Publishing without approval (story 672)

An administrator's way past every workflow, for when waiting is not possible: always with a
typed reason, always recorded, and the approvers passed over are told.

- **Who may.** An administrator signed in for themselves, the command line included when
  signed in (a CLI token too). Never CI (story 655), an API client's account, a sign-in through
  a provider, nor a command line with nobody signed in. `withoutApprovalRefusal`
  (`packages/server/src/without-approval.ts`) decides it, in the words of
  `WITHOUT_APPROVAL_WORDS`: *Only an administrator publishes without approval.*, *Give a reason
  to publish without approval.*, *Publishing without approval is turned off on this site.*,
  *CI never publishes without approval.*, *An API client never publishes without approval.*,
  *A sign-in through a provider never publishes without approval.*
- **On by default; a site turns it off** with `CROMBOLO_PUBLISH_WITHOUT_APPROVAL=false`
  (`publishWithoutApproval`). Off, it is not offered and every way in is refused.
- **On a workspace.** `POST workspaces/{key}/without-approval` with `{ reason, accept?,
  rehearse? }` publishes a waiting workspace, or one a workflow covers not yet sent. It rehearses
  first, as any publish: a conflict refuses it (`409`, *It cannot be published as it is.*, with
  each thing to settle), as does what nobody has accepted (`409`, *N still to accept*, in
  `toAccept`; story 842), and the request keeps waiting. It publishes as the
  administrator, keeping the request's time and accepted findings. The request ends `published`,
  each workflow still waiting a part `not-approved` (history `not-approved`, the reason its
  comment), its outcome *Not approved: published by <name>. Reason: <reason>*. Workflows already
  approved or skipped by the sender keep that. `rehearse: true` answers the workflows it would
  pass over and changes nothing.
- **In Main.** A covered save or publish (the same writes as the publisher's skip) goes ahead
  when the write carries `Crombolo-Without-Approval: true` and a reason,
  `Crombolo-Without-Approval-Reason` (URI-encoded), on the Management API, or
  `--without-approval --reason <text>` on the command line. Without a reason the write is the
  publisher's skip (story 671). The `covered` refusal carries `mayOverride: true` for an
  administrator where the site allows it; the prompt then asks a *Reason* before *Publish without
  approval*, where the publisher's skip is not offered.
- **The record.** The change carries each workflow passed over with `notApproved: { by, reason }`
  (`content_transfer_run.approvals`); the audit log has `Published without approval`, *Published
  "<workspace>" without the approval of "<workflow>": <reason>*, and the `Publish` entry says
  *without the approval of*; a write to Main says *Without the approval of "<workflow>":
  <reason>*. The request's part says *Not approved*.
- **Approvers told, once.** Everyone in any stage's approver groups of each workflow passed
  over (but not the administrator) has an Inbox item, *Not approved* (`approval_notice`,
  migration 146), and an e-mail where the site's e-mail is set up: *Not approved: <name>*,
  naming who, the workflows and the reason, with a link. An unread notice for the same thing,
  by the same person, for the same reason is not repeated, so a save and its publish tell once.
  `POST <backoffice>/crombolo/api/inbox/not-approved/{id}/read`; `crombolo inbox --kind
  not-approved`.
- **Beside story 671.** One button, *Publish without approval*, and one flag,
  `--without-approval`: the reason is what makes it an administrator's. `--skip-approval`, the
  old way past a page's approval, is retired: it fails, naming `--without-approval --reason`.

## In the backoffice

- **The Inbox** (story 632) — a section of its own at `section/inbox`, with a header tab after Site:
  a request is made against Main, so it is not under Content. It is one list, newest first, with
  the chosen item open beside it. With one form's entries chosen the list is a table, and a row
  opens on a screen of its own (story 744, [`forms.md`](forms.md#entries-in-the-inbox-story-542)). Pills narrow it to *Comments*, *Form entries*, *Approvals* or
  *Translations*, each with how many it lists, and beside them are *For you* (what waits on the
  reader), *Everything* (all they may read) and *Done* (decided, or read). Comments are only the
  reader's own ([`comments.md`](comments.md)). Translations are jobs back for review, for whoever
  sent them and whom they are shared with until published, discarded or cancelled (story 600,
  [`translation.md`](translation.md), "In the Inbox"). A list holds 25 at a time, and its address holds what is
  chosen: `view/items?kind&show&page&item`.
- **Published without approval** (story 672) — a *Not approved* item, for each approver
  passed over: what was published, who did it, which workflows and why, with *Mark as read*.
  Its pill, *Not approved*, is shown only to someone who has been told.
- **Approved and ready** (story 787) — an *Approved* item for a held workspace's sender and
  whoever held it: *Open* and *Mark as read*. An approver holds one with *Hold once approved*,
  above *Approve*; held already, it says *Held once approved, by <name>*.
- **Scheduled, and in trouble** (story 788) — a *Can’t be published* or *Not published* item for
  whoever scheduled a workspace, once for each reason: *Open* and *Mark as read*. It goes as the reason does.
  `POST <backoffice>/crombolo/api/inbox/go-live/{id}/read`; `crombolo inbox --kind cannot-publish` or `not-published`.
- **A workspace handed over** (story 682) — a *Workspaces* item, for whoever was made its
  owner when someone's rights were taken away: its name, whom it was from and who handed it
  over, *Open workspace* and *Mark as read*. Unread, it waits on them and is counted.
  `POST <backoffice>/crombolo/api/inbox/handovers/{id}/read`; `crombolo inbox --kind handover`.
- **A workspace sent for approval** (story 666, design board artboards 1 and 4) — one item per
  request, listed and counted with the approvals for whoever decides one of its current stages,
  however many of its workflows wait on them (`kind: "workspace"`). Open, it shows *Workspace
  for approval*, its name, who sent it and when, their note, and *Look round its site*, which
  opens the workspace in the back office, read only, at the first item the approver decides,
  with the review bar on each page (story 667, [workspaces](workspaces.md#what-was-accepted-and-rejected-story-667)). A card for each
  covering workflow says its stage and state: *Yours to decide* where the reader's approval would be taken (so not to whoever
  sent it, where they may not approve their own; story 876), *Waiting*, or *Approved* with
  who and when. Below, each workflow's changes are grouped under it, each with where it is,
  what happens to it (*New*, *Edited*, *Deleted*, *Moved*, *Taken down*) and *Compare*, which
  shows its fields beside Main's (`workspaces/{key}/changes/diff`, read by whoever decides it
  while it waits); then *Under no workflow*, what rides along. On a workflow the reader decides
  each item has *Accept* and *Reject*. *Reject* opens the Comments panel at the item, to say why or not
  ([a rejection's thread](comments.md#a-rejections-thread-story-849)); each item shows its count of comments. Another workflow's items
  are shown with its state and cannot be marked. Above the groups, *To accept* lists [what it takes
  away](#what-a-workspace-takes-away-story-842), each with *Accept* and *Reject*, its number opening the pages.
  - **A mark is the stage's:** one per item per stage (`workspace_mark`, migration 142), seen by
    every approver there, the latest standing, pressing it again taking it away. It is kept
    against the workspace with the item's version, a fingerprint of what the workspace holds of
    it (`CoveredItem.version`), so it survives leaving the page and carries to the next round;
    one made on an item changed since is `changedSince` and refuses nothing; the row shows the
    old mark beside *Changed since* (story 667).
  - **An item's marks are optional:** Approve needs none, only what it takes away accepted (story 842). Any rejection at the stage disables *Approve*,
    makes *Send back* the main button and says *N rejected: the whole workspace goes back*;
    the server refuses the approval in the same words (409), whoever of the stage's approvers
    asks, from the Inbox, the command line or the remote protocol.
  - **Approve and Send back** decide every workflow the reader decides it in (sent back
    through the first, which sends all of it back), with the note beside them.
  - **Sent back,** the request carries the marks (`marks`, each with its workflow, stage, item,
    note, who and when) to whoever works in it: the workspace's *Sent back* view lists each
    item marked, with its count of comments and *Undo change* on a rejected one. Story
    667 shows them in its list, trees and pages.
  - Routes: `<backoffice>/crombolo/api/approvals/workspace/{request}` (GET, the request with
    `groups`, `uncovered`, `rejected`, `toAccept` and `stillToAccept`), `…/losing`, and `…/mark`
    `{ item, mark, note?, workflow?, accept? }`, `…/approve` `{ note?, workflow?, accept? }` and
    `…/send-back` `{ note?, workflow? }`. Read by whoever decides or decided
    it, sent it, works in it, or an administrator.
- **Who sees it** — whoever has *Site*, may read form entries, or has a request that involves them, and no group is given
  it (story 854, [permissions](permissions.md#the-inbox)). A request is listed to whoever it involves and to administrators. Where a live site is named (story 547), the Inbox is on both sides: this
  side has its own requests, entries and comments, the live side that site's form entries and
  received files (docs/forms.md, "The live site's entries, on the live side"). With no workflow set
  up, *Approvals* says so above the list, with a link to make one.
- **Addresses from before** — `view/approvals`, `view/entries`, `view/entries?review=1`,
  `view/entries?form=<key>` and everything under `section/approvals` open the same things.
- **The count on the Inbox's tab** (story 595) — how many approvals, form entries, unread
  comments and translations to review wait on the reader, from any screen; on the live side, how many entries its site last said wait.
  `packages/server/src/inbox.ts` answers it, the list and `crombolo inbox`, at
  `<backoffice>/crombolo/api/inbox[?skip&take]` (`take=0` only counts; `show`, `kind` and
  `form` narrow the list, with a count for each kind; with `form`, `columns` and each entry's `values`). Each step of a request
  and each entry sent, decided or deleted, and each translation that comes back or leaves review,
  appends an `inbox` cache instruction, so every node
  tells its open back offices (`Crombolo:Inbox`), which read again at most once a second.
- **Aliases** — a new workflow's follows its name in camel case (`Legal review` gives
  `legalReview`, the name its file exports), a new stage's in words (`legal-review`), until
  saved or written by hand; a saved one is locked, since a file and the requests in flight
  name it.
- **A workflow's own page** (story 687, artboards 27–29) — opened from the card at
  `?workflow=<alias>`, or `?new=`, as a page type opens. The header holds *Back*, and the name
  with its alias beside it, locked, in the back office's own name-and-alias control: a new
  workflow's alias follows its name until the lock is opened. Three tabs: *Details*, which
  opens first, with *Covers* (*Pages under*, *Pages of type*, and *Also include* with the four
  kinds, story 673); *Stages*, the flow from *Sent* through each stage to *Published* on the
  canvas, stages dragged into place, *Add a stage* and *Connect stages* above it (clicking an
  arrow removes it; stages side by side still show so), and beside it the selected stage's
  *Name*, *Alias*, *Approvers*, *How many*, *Sending back goes to* and *Remove*; *Settings*,
  with *Publishing* (*Publishers may skip it*, *Unpublishing needs approval*, *Requests can
  say when to publish*) and *Decisions* (*Self-approval*, *Comments on a decision*, *When this
  workflow changes*). A saved workflow keeps its *Source* tab. *Delete* and *Save* are in the
  footer. Read-only where the schema directory is.
- **A page's Info tab** (story 692, artboard 35) — the workflow covering it, headed
  *Workflow: <name>*, its stages drawn from *Sent* to *Published* with the groups that approve
  each, by name, and *Edit this workflow* for whoever may change workflows, opening the
  designer at it (`workflow-info.js`, a `workspaceInfoApp`). Nothing shows where none covers
  the page, or workflows are off. It reads `approvals/covering/{page}`, which needs Read on the
  page inside the reader's start nodes, and looks again when the designer saves.

Approvers are e-mailed when a stage starts waiting on them, and the sender when
the request is decided, through the e-mail port when one is configured. Every
step is in the audit log.

## From the command line (story 240)

`crombolo inbox` lists what waits on the person signed in, approvals, form entries, unread
comments and translations to review, as *For you* does (story 595). `--show everything` or `--show
done`, `--kind approval|entry|comment|translation` and `--form <form>` narrow it as the Inbox's
pills do (story 632); `--kind translation` needs a site that offers `inbox-translations` (story 600).

The command line does what the Inbox does, with the same rules, as the person
signed in (`crombolo login`):

- `--for-approval` on `content publish|unpublish` is retired (story 669): it answers
  *--for-approval is retired: make the change with --workspace <name>, then send it with
  `crombolo workspace send <name>`.* A covered change in Main is refused naming the workflow
  and `--workspace <name>`, which opens the workspace when there is none.
- `crombolo workspace send <workspace> [--note] [--at] [--hold] [--accept-lossy]` sends a
  workspace for approval, and `crombolo workspace withdraw <workspace>` takes it back (story 664).
  `--without-approval <workflow>`, repeatable, skips a workflow that lets the person signed in
  skip it (story 671); with every one skipped it is published at once, and what it takes away is
  accepted with `--accept-lossy`, which is otherwise left to the approvers (story 842). `content new|update|publish|
  unpublish|unschedule` and `content block …` take `--without-approval` for a covered change in
  Main.
- `crombolo workflows off|on [<workflow>]` turns them all, or one, off and on (story 687),
  each waiting workspace named with `--accept` or `--reject`, and `--keep` or `--remove` for
  the configuration when turning all of them off.
- `crombolo approvals list` lists the workspaces waiting for approval. `--waiting-for-me`
  keeps those on a stage the reader may decide, and `--history` lists the decided ones.
- `--hold` on `workspace send` and `approvals approve` holds it once approved (story 787). Then
  `crombolo workspace publish <workspace>` publishes it, and `crombolo workspace reopen <workspace>
  --yes` opens it to change. `workspace list` says since when it is approved, and
  `workspace status` who holds it and what Main changed since.
- `crombolo approvals approve <workspace> --accept <item>`, repeatable, accepts what the workspace takes away as it
  approves (story 842), by its id, or its kind for all of that kind. Without it, what is left is listed and nothing is
  approved. It says how many go with each deletion it approves, and approves no more (story 925). To approve only what you saw before,
  give the `goes.accept` that `approvals show -o json` answers.
- `crombolo approvals approve|send-back <workspace> [--workflow] [--stage] [--note]` decides a
  workspace's request by its name or key, `--workflow` choosing where the reader may decide
  several, and `crombolo approvals withdraw <workspace>` takes it back, as `workspace
  withdraw` does (story 676). None takes a page (story 692); `--comment` is refused, naming
  `--note`.
- `crombolo workflows update --on-edit` is refused: it no longer does anything (story 692).
- `crombolo workflows check` names each stage nobody could approve (story 676, above).
- `crombolo approvals show <workspace>` lists what the Inbox shows of it (story 666): each
  covering workflow with its stage and state, its items with what happens to each and the mark
  at the reader's stage, *To accept* with the pages each takes something from, the first 20
  (1,000 in `-o json`), and *Under no workflow*. `crombolo approvals mark <workspace> <item>
  --accept|--reject [--note] [--workflow]` sets one item's mark, by its name or key,
  or something to accept, by its id. `--note` is the first comment of the rejection's thread, which `crombolo
  workspace comments` and `workspace comment` list and answer.

Each acts on this folder's site, or on a hosted one with `--profile`. Both reach the
same routes (`approval-requests`, [remote protocol](remote-protocol.md)), so they answer
alike.

Who may do what:
- **A decision needs a person.** On a site open to the command line, nobody signed in
  is refused, and no administrator is acted as.
- **A command-line token** may withdraw a request its person sent. It never approves or
  sends back.
- **CI** decides nothing and reaches no page.
- **A hosted site** is published from the command line as a folder's is (story 831): `content publish`
  and `content unpublish` with `--profile` act as the person signed in there. A covered page is
  refused, and `--workspace` keeps the change in a workspace there. Where Main takes changes only from
  a workspace, `--to-main` publishes through one named after the page.

## The file (story 503)

A workflow is `components/workflows/**/<alias>.ts` (stories 503, 527), read and never run,
its alias the export's name.

- **It imports the types it covers.** A wrong one is an error in the editor and in
  `crombolo types check`. Branch roots stay keys; `next` and `sendBack` name stages.
- **It names the groups that approve by alias** (story 552): `approvers: ['legal',
  'editor']`, built in or the site's own, kept in a file or made in Users or by whoever
  defines the site's groups (`groups.managedBy`). A workflow that imports its approver
  groups instead is refused wherever it is read (a sync, a change, a schema edit, a
  bundle), naming it: `"Policy sign-off" names its approvers by importing group files:
  name them by alias, approvers: ['legal']`. Which groups exist is the site's: saving a
  workflow refuses a group the site does not have, and where groups are defined outside
  the site the *Approval workflows* status check lists each one a workflow names that
  is not here yet, `Group legal: missing in this site`; a workspace sent through its stage
  is refused until it is.
- **The designer saves it in place,** changing what differs and keeping its comments;
  stages are matched by alias. The Source tab shows the file, and saves it when it
  still reads, still defines the workflow and every approver group exists.
  `crombolo workflows new` and the `workflows` edits do the same.
- **A type moved or renamed** is followed into the workflows that import it.
- **In a workspace** a workflow is changed in the workspace's copy and merged by line;
  a publish that leaves it unreadable is a conflict (story 505).
- **It changes as code does** (story 527): saving one needs the Code permission as well as
  Workflows, and nothing changes it where the code is locked (`contentFilesLocked`). Without
  Code, or where the code cannot change, the designer opens read-only and says why. A schema
  store carries `schema/` alone, so on a site with one a workflow arrives with a deploy.

## Where it lives

| | |
|---|---|
| The model and graph rules | `packages/core/src/workflows.ts` |
| The file | `packages/schema/src/workflows.ts`, `setup-definitions.ts` and `setup-write.ts`; loaded, validated and hashed with the schema |
| The record | `approval_request`, `approval_step`, `approval_history` (migration 038), `approval_request.schedule` (044); `packages/data/src/repositories/approvals.ts` |
| Publishing at a time | the schedule job (`packages/server/src/jobs.ts`) tells the engine what it fired: `scheduleFired`, then `sweepScheduled` |
| Synced workflows | `key_value` `crombolo:workflows`; `syncWorkflows` applies `onChange` |
| Turning them off | `key_value` `crombolo:workflows-switch` and `readWorkflows` (`packages/data/src/workflow-store.ts`); `packages/server/src/workflows-switch.ts`; `crombolo workflows off|on` |
| The engine | `packages/server/src/approvals.ts` |
| The gate | `ApprovalGatePort`, asked by the document handlers |
| The section's API | `packages/server/src/approvals-api.ts`, at `<backoffice>/crombolo/api/approvals/` |
| The screens | `packages/backoffice-host/plugin/workflow-*.js` |

A bundle that carries `components/workflows/` installs them with its other definitions;
requests never travel.
