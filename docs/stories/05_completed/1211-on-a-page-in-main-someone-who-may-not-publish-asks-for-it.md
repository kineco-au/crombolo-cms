# 1211 — On a page in Main, someone who may not publish asks for it

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1138

## Story

As an editor who may not publish, I want the page to offer me *Request to publish…* and *Request to unpublish…*, so that the button says what it will do and I can ask from the page itself.

## Context

`1118` gave a page in Main *Publish…* and *Unpublish…*: each makes a change with no workspace and opens its page. As built, someone without the right to publish is offered them only where a workflow's approval covers the act (`standInMain`, `packages/server/src/workspaces.ts`), and the button still says *Publish…*, though what it leads to is a change sent for approval. Without a workflow they are offered nothing.

`1138` lets someone who may not publish a workspace, or a change with no workspace, ask the people who may: *Request to publish*.

**Decided by the maintainer, 2026-12-31,** asked whether such a writer should be offered *Publish…* at all: "It could be Request Publish and Request Unpublish same as in the workspace."

## Plan

1. **Who is offered what** on a page in Main, in the bar and in its tree menu:
   - someone who may publish it: *Publish…* and *Unpublish…*, as now;
   - someone who may change it and may not publish it: *Request to publish…* and *Request to unpublish…*, with a workflow or without;
   - someone who may not change it: neither.
2. **What a press does** is what `1118` does: a change with no workspace, named after the page, and its page opened. There it is sent for approval where a workflow covers it, or requested of the people who may (`1138`), by the button that page already has.
3. `GET workspaces/in-main` answers which of the two a person is offered, so the client asks nothing more.
4. From the command line nothing is added: `changes request` and `changes send` are `1138`'s and `1148`'s.

The words are `1138`'s, *Request to publish*, with *Request to unpublish* made to match; the maintainer wrote them without "to".

## Acceptance criteria

- [x] No other place says *Publish* to someone who may only ask: *Publish (n)* in the workspace switch's menu, *Publish…* in the message after a save, and the button of a change's page that only unpublishes, which reads *Request to unpublish*.
- [x] Someone who may publish a page sees *Publish…* or *Unpublish…*, as now.
- [x] Someone who may change it and not publish it sees *Request to publish…* or *Request to unpublish…*, under a workflow and without one, and a press opens a change they can send or request.
- [x] Someone who may not change it sees neither.
- [x] The server refuses the act itself as before: the words change what is offered, not what is allowed.
- [x] A browser test of the two people, and `tests/made-for-page.test.ts` for the answer.
- [x] No command is added, and the doc says why. Nothing joins `938`: no operation is added.

## Implementation

**The tests first.** `tests/made-for-page.test.ts` showed a writer's press refused, "You may not do that to this page.", for a page no workflow covers, and `GET workspaces/in-main` with no word of asking. `tests/made-for-page-model.test.ts` and `tests/workspace-publish-request-model.test.ts` showed *Publish* in each place.

- **The answer.** `GET workspaces/in-main` has `asks` beside `may`, each with `unpublish` and `bringBack`. `may` is now the person's own right. Under a workflow someone without it was told they `may`, and is now told they may ask. `approvesFromMain` went with that.
- **The press.** `publishing/unpublish` and `publishing/bring-back` with `asChange: true` go through for whoever may change the page. Without this a press would be refused where no workflow covers the page. Nothing else changes: without `asChange` both are refused as before, in Main and in a workspace, and publishing the change, now or at a time, is refused for want of the right. It is `toAsk` of `documentsIn` (`node-operations.ts`), given for that request alone.
- **The words.** `MADE_ACTIONS` has four entries, two of them with `asks`, and the condition `Crombolo.Condition.OfferedInMain` takes `asks`. A page in several languages asks which under the same words; Umbraco's *Unpublish* dialog takes no other label, so its *Publish* dialog is used for *Request to unpublish*.
- **The other places.** `publishLabel` gives *Publish* or *Request to publish* to the switch's menu, the message after a save and Main's list of workspaces. The last is not in the criterion by name and said *Publish* too. `requestLabel` gives a change that only unpublishes *Request to unpublish*.
- **No command.** `crombolo changes request` and `changes send` ask for a change that is there, and nothing made from Main's own buttons has a command of its own.
- **Nothing joins `938`:** no operation is added. The one that makes the change is done as it was, by more people.

**Tests:** `tests/made-for-page.test.ts`, `tests/made-for-page-model.test.ts`, `tests/workspace-publish-request-model.test.ts`, and `tests/browser/made-for-page.browser.ts` for the two people.
