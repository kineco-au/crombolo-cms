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

- [ ] No other place says *Publish* to someone who may only ask: *Publish (n)* in the workspace switch's menu, *Publish…* in the message after a save, and the button of a change's page that only unpublishes, which reads *Request to unpublish*.
- [ ] Someone who may publish a page sees *Publish…* or *Unpublish…*, as now.
- [ ] Someone who may change it and not publish it sees *Request to publish…* or *Request to unpublish…*, under a workflow and without one, and a press opens a change they can send or request.
- [ ] Someone who may not change it sees neither.
- [ ] The server refuses the act itself as before: the words change what is offered, not what is allowed.
- [ ] A browser test of the two people, and `tests/made-for-page.test.ts` for the answer.
- [ ] No command is added, and the doc says why. Nothing joins `938`: no operation is added.
