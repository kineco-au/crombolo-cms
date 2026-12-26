# 858 — A notice's link is one to follow

**Epic:** C — The backoffice, end to end · **Priority:** should · **Size:** S · **Release:** 0.115.0
**Depends on:** —

## Story

As an editor told that something I published is not live, I want to follow the notice to where I can put it right, so that I am
not left reading an address I can't use.

## Context

Asked for on 2026-12-26 by people who host Crombolo. Story `395` lets a host leave a person a notice with a link. `shownAs` in
`packages/backoffice-host/plugin/notices.js` puts the address on the end of the words, as text: it can't be clicked, and a path
such as `/crombolo/section/work/site/boards?tab=publishing` means nothing to an editor.

`noticeLink` in `packages/server/src/served-api.ts` already refuses anything but a path or a web address. It accepts `http` as well
as `https`, and a path opening `/\`, which a browser may take for another site.

## Decisions

Approved by the maintainer, 2026-12-26, with board 13 of "Designs for 0.114.0":

- The notice offers its link as a button, and never shows the address.
- A back office path opens there without a reload. A web address opens in a new tab.
- The host may name the button with `linkLabel`, plain text and short. Without one it says *Open*.
- A notice with a link stays until it is closed. One without goes as it does today.
- The heading stays Crombolo's, *Live* or *Not live yet*, by whether it is a success or a failure. The message is the host's.

## Acceptance criteria

- [x] The design is approved: a notice with its button.
- [ ] A notice's link is a button, by keyboard and to a screen reader too, and its address is in none of the words.
- [ ] A back office path opens without a reload, held by the usual question where there are unsaved changes. A web address opens in
      a new tab that can't reach back.
- [ ] A path that could lead to another site is refused as the notice is left. `http` goes on being accepted.
- [ ] `linkLabel` is refused when too long, or given without a link. A host sending none goes on working.
- [ ] A notice with a link stays until it is closed.
- [ ] The message and the label are shown as text: no markup is taken from them.
- [ ] No command: a notice is left by a host, through the API, as in `395`.
- [ ] `docs/changes.md` says so, with tests and release notes.
