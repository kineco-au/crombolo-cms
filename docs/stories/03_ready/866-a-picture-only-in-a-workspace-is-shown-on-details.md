# 866 — A picture that is only in a workspace is shown on its Details

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** to be decided
**Depends on:** —

## Story

As someone who adds a picture in a workspace, I want to see it on its own screen, so that I can check it before it is published.

## Context

Seen while building `846`. A picture uploaded in a workspace and not yet in Main shows an empty frame on *Details*.

**The cause,** read in the code: `/media/…` serves a file that only a workspace names on that workspace's own site alone
(`serveMedia`, story `390`). Anywhere else it is a 404, so that nobody can guess at what isn't published. The back office asks for
the picture at that same address.

**How:** as an earlier version's file is served (`846`): to someone signed in to the back office who may open that item in the
workspace that has it, kept by no cache, and still a 404 to everyone else.

## Acceptance criteria

- [ ] On *Details*, a picture that is only in the workspace is shown, with its focal point and crops, and one replaced there shows the
      workspace's file.
- [ ] The same for each language's file, and in the media list and the picker.
- [ ] To visitors, to members and to someone who may not open that item, it is still a 404, its crops too.
- [ ] A browser test opens one. No command: it is what a screen shows.
- [ ] Release notes say so.
