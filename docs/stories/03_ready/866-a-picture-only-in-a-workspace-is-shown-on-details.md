# 866 — A picture that is only in a workspace is shown on its Details

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** —

## Story

As someone who adds a picture in a workspace, I want to see it on its own screen, so that I can check it before it is published.

## Context

Seen while building `846`. A picture uploaded in a workspace and not yet in Main shows an empty frame on *Details*. The cause hasn't
been looked for.

## Acceptance criteria

- [ ] The cause is found and written here.
- [ ] On *Details*, a picture that is only in the workspace is shown, with its focal point and crops, and one replaced there shows the
      workspace's file.
- [ ] The same for each language's file, and in the media list and the picker.
- [ ] In Main, and to visitors, it is still not there.
- [ ] A browser test opens one. No command: it is what a screen shows.
- [ ] Release notes say so.
