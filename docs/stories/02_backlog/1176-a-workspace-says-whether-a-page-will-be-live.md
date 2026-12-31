# 1176 — A workspace says whether a page will be live

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** L · **Release:** 0.119.0
**Depends on:** 1088, 1123

## Story

As an editor, I want a workspace to know, for each language of a page, whether it will be live, so that what I see before publishing is what the site has after.

## Context

Item 5 of [`docs/proposals/less-to-keep-in-step.md`](../../proposals/less-to-keep-in-step.md), and the longest list of faults: `899`, `919`, `926`, `1044`, `1051`, `1055`, `1061`, `1076`, `1083`, `1143`.

Whether a page will be live is worked out from three facts in six places, for the page and again for each language, and they answer differently for a page made in the workspace. Each language's row would say *live*, *not live* or *as Main has it*, and everything reads that.

After `1123`, which takes the rules for a draft in Main out, and `1088`.

All of it was read in the 0.117.0 code and not run, so the first step is to hold what is said here with a test or a count, and to correct this doc where it is wrong.

## Plan

An outline. It is planned in full before it is built.

1. The six places and the three facts, in a table here, with a case where two of them disagree. Tests, failing.
2. A column on a workspace's row for each language: `live`, `down` or `as-main`. A migration works it out for open workspaces from today's facts, and names any it can't.
3. Unpublish, publish, restore, copy, an import and a change from another site write it. The preview, the tree's marks, the publish, an export and the check before publishing read it, and nothing else.
4. A test over the source: the three facts are read in one function.

## Acceptance criteria

- [ ] Each of the six places answers from the one column, and a test fails where the old facts are read elsewhere.
- [ ] For a page made in the workspace, taken down in one language, restored, copied or brought by a change, the preview and the tree say what the publish then does: one table of cases, on both databases.
- [ ] Open workspaces are carried over by the upgrade, and one that can't be is named by `crombolo upgrade check`.
- [ ] The faults listed above each have a case in the table.
- [ ] The pairs and the kept sequences of `938` pass unchanged on SQLite and Postgres.
- [ ] A random run of twenty minutes on each database finds nothing.
- [ ] No new `crombolo` command and no operation added, so nothing joins the pairs and sequences of `938`.
- [ ] Release notes, with what people would notice.
