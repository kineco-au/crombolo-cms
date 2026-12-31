# 1300 — A workflow's switch pressed twice quickly does what was asked

**Epic:** I — Hardening · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an administrator, I want a workflow's switch to say one thing and to end where my last press put it, so that a workflow I turned on again is on.

## Context

Found on 2027-01-01 by the browser suite (`tests/browser/workflow-section.browser.ts`), by reading the code and the browser's log; a matter of timing, so it does not fail every time.

In *Settings → Workflows*, a workflow turned off and pressed again before the first press is answered stays off. In `#turn` (`packages/backoffice-host/plugin/workflow-designer.js`) the switch is put back to "on" until the server has answered. Meanwhile the control says two things: its label says on (`aria-checked="true"`) and the box inside it is already unticked, so it looks off before it is off, and a second press then is not what turns it on again.

By the file's history it is so since 0.116.0. Not tried on an older release. Not caused by `1119`.

## Plan

1. A test that fails: turned off and pressed again before the answer, it ends on; and while a press waits, what a screen reader is told and what is drawn agree.
2. The switch takes no press while one waits, or keeps the last press and sends it when the first is answered. The story says which, and why.
3. The same for any other switch in the back office's plugin that is put back while it waits: looked for, and listed in the doc.

## Acceptance criteria

- [ ] A workflow turned off and pressed again before the first press is answered ends as the last press asked
- [ ] While a press waits, the switch says one thing to the eye and to a screen reader
- [ ] A press the site refuses leaves the switch as the site has it, and says why in the screen
- [ ] `tests/browser/workflow-section.browser.ts` passes ten times in a row
- [ ] No command is added: `crombolo workflows` already turns one on and off, and is not changed. The pairs of `938` gain nothing, as no operation is added or changed
- [ ] The release notes say since when it was so
