# 1360 — Seven small things that the guides' walk found are put right

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.119.0
**Depends on:** none

## Story

As someone who uses the back office, I want it to name things in words and offer only what I can do, so that nothing on a screen makes me stop.

## Context

Found 2027-01-01 by following the back-office guides by hand (`1125`). None of them stops anybody, and none was mended in 0.118.0.

1. *Settings* › *Workflows* lists code names (`contentPage`, `pageEditors`) where the names of the types and groups belong, and the line at its foot touches the left edge.
2. Turning all workflows off asks about a workspace that was sent back already, under *Waiting for approval*.
3. *Delete this workspace* is offered to a reviewer who doesn't own it. The server refuses it.
4. In a translation job, *Preview* and *Preview translation* stand together with no gap.
5. The site's log says that an extension was installed when it had only asked for its permissions.
6. The notice *Extensions changed* is squeezed into four lines in the top bar.
7. With a language open, or a new one, the strip and the tree show *Components*. The fork gives languages an address among the components (`UMB_LANGUAGE_WORKSPACE_PATH`). They move under `content/translation`, and the old addresses go on working. Found by `1358`.

## Acceptance criteria

- [ ] Each of the seven is put right, and looked at in the browser in light and dark.
- [ ] Tests for 2, 3 and 5. The others are looks and have none.
- [ ] Any new sentence is approved by the maintainer first.
- [ ] No command and no operation is added, so nothing joins the pairs and sequences of `938`.
- [ ] The release notes say it.
