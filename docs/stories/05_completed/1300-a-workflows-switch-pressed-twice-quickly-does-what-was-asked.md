# 1300 — A workflow's switch pressed twice quickly does what was asked

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an administrator, I want a workflow's switch to say one thing and to end where my last press put it, so that a workflow I turned on again is on.

## Context

Found on 2027-01-01 by the browser suite (`tests/browser/workflow-section.browser.ts`), by reading the code and the browser's log; a matter of timing, so it does not fail every time.

In *Settings → Workflows*, a workflow turned off and pressed again before the first press is answered stays off. In `#turn` (`packages/backoffice-host/plugin/workflow-designer.js`) the switch is put back to "on" until the server has answered. Meanwhile the control says two things: its label says on (`aria-checked="true"`) and the box inside it is already unticked, so it looks off before it is off, and a second press then is not what turns it on again.

By the file's history it is so since 0.106.0, when the switch came. Not tried on an older release. Not caused by `1119`.

## Plan

1. A test that fails: turned off and pressed again before the answer, it ends on; and while a press waits, what a screen reader is told and what is drawn agree.
2. The switch takes no press while one waits, or keeps the last press and sends it when the first is answered. The story says which, and why.
3. The same for any other switch in the back office's plugin that is put back while it waits: looked for, and listed in the doc.

## Acceptance criteria

- [x] A workflow turned off and pressed again before the first press is answered ends as the last press asked
- [x] While a press waits, the switch says one thing to the eye and to a screen reader
- [x] A press the site refuses leaves the switch as the site has it, and says why in the screen
- [x] `tests/browser/workflow-section.browser.ts` passes ten times in a row
- [x] No command is added: `crombolo workflows` already turns one on and off, and is not changed. The pairs of `938` gain nothing, as no operation is added or changed
- [x] The release notes say since when it was so

## Implementation

- **Measured first,** 2027-01-01, before the mend: one press and 1.5 seconds' wait ended right 20 times of 20. Just after each of the 20 presses the box and the label disagreed.
- **Why they disagreed:** the screen set the switch back in the same moment as the press, so the control saw no change and didn't draw its box again.
- **The last press is kept, not refused** (`SwitchPresses`, `packages/backoffice-host/plugin/switch-presses.js`). A switch that takes no press while one waits is drawn as disabled, which loses the keyboard's place, and leaves the workflow other than as it was last asked for. One press is sent at a time. A switch shows its last press until that is answered, then what the site has. One pressed back to what is being sent sends nothing more.
- **Turned off and on again before it is known who waits on the workflow,** nothing is turned off, and the view that asks about them doesn't open.
- **The test,** `tests/browser/switches-pressed-twice.browser.ts`, holds the site's answers back, so it goes by no timing. On the code before the mend, the workflow's switch failed as its box and its label disagreed, and the middleware's as it ended off.

### Every switch of the back office's plugin

| Switch | Before |
|---|---|
| Workflows, all and each | the fault above; mended |
| Middleware, each | a second press was dropped, so it ended off, since 0.110.0; mended |
| *E-mail me mentions and replies* | right where the answers came in order; two could be sent at once, and it now sends one at a time |
| *Import even where a media file is missing* (Changes) | takes no press while one waits; a refused one stayed as pressed, from reading, and goes back now. No test |
| Page addresses, site searches, CI access, group editor, form field, media type, an extension's settings and screens | saved by a button, or with what they are in |
| Marketplace's content, *Show resolved*, *Include spam* | nothing is saved |

### Tried

- `tests/switch-presses.test.ts`, 5 cases; `switches-pressed-twice`, three tests ten times over; `workflow-section`, its eight tests ten times over: all passed.
