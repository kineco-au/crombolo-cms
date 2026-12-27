# 929 — A workspace keeps every language of a field that started to vary (0.116.0)

**Epic:** S — Workspaces and changes · **Priority:** must · **Size:** S
**Depends on:** 907

## Story

As an editor working on a translated page in a workspace, I want the languages I don't touch to stay as they are, so that publishing takes no text off the site.

## Context

Found by the integration run of `873`'s walkthrough *A site in several languages*, 2026-12-27: publishing a German translation was refused, *'Title' must have
a value before publishing*.

Main keeps a field's shared value from before it varied by language, beside the languages' own. A save in a workspace took that old value for one the
person had cleared, and wrote an empty value for every language over it. From there the workspace read the field as empty in each language it had not
written itself. A required field stopped the publish; one that isn't would have been emptied on the site.

## Acceptance criteria

- [ ] Tests show it first.
- [ ] On a page whose field started to vary by language, changing one language, or another field, in a workspace leaves every other language as it was,
      there and once published. Emptying one language empties that one alone.
- [ ] A workspace saved by an earlier release reads right without being saved again.
- [ ] The walkthrough is followed to its end by the integration run, whatever keys the machine running it has.
- [ ] No migration and no new command. SQLite and Postgres, docs, release notes, saying which releases did this and how to find a page it emptied.
