# 1143 — A page a taken change brings out of this site’s bin goes live in the languages it is live in there

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1076, 1078, 1119, 1124

## Story

As an editor on a second site, I want a language that is down to stay down when a change from the first site brings its page back.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. So in 0.116.0.

P is live in English and down in Danish on both sites, and is put in the bin on site 2 alone. Site 1 edits the English and publishes; site 2 takes the change. P comes out of site 2's bin, as decided (430), and Danish is published too, though it is down on site 1: `bringBack` is given `null`, which brings back every language (`packages/server/src/change-transfer.ts`, where `live.back` is undefined for a binned page). The reverse, where the change itself makes Danish live and English looks to stay down, is less sure.

## Plan

**In the code today** (`stagePage` and `liveOn` in `packages/server/src/change-transfer.ts`, read and not run). Both ways round are real.

- `liveOn` says which languages the change makes live. One live before and after isn't among them. For a page in the bin where nothing became live, `stagePage` turns that into `null`, which brings back every language.
- Where the change makes Danish live, it says Danish alone. The page comes out with English down, though it is live on the sending site.

**What is changed**

In `stagePage`, a page that comes out of the bin and goes live is brought back in the languages live in `after` (`liveIn`), whatever became live by this change; `null` only where the page isn't in languages, or the change doesn't say what was live. A language this site has and the change doesn't name stays down. The one other reader of `live.back` is the branch that `1123` takes out.

**Tests.** Failing first, in `tests/change-languages-carried.test.ts`: both ways round, with a third language only the second site has. Two sequences in `operation-sequences-kept.ts` for the second site: down in Danish, binned there alone, then changed; and the same with Danish brought back. The harness bins on the first site only, so binning on the second alone is a step it is to be given. Both databases.

**What may break.** A page in one language, or a change recorded without what was live (before `793`): the page comes out as it does now. What is sent is not changed, and open workspaces already staged stay as they are.

**Goes after** `1123`, which takes out the branch for a draft in Main just beside it, and `1078`, which changes the same function.

**Size:** S.

## Acceptance criteria

- [ ] A test shows it first, both ways round, through the two-site harness of `1049`.
- [ ] A page brought out of the bin by a taken change is live in the languages it is live in on the sending site, and no other.
- [ ] It joins the second site's sequences (`1049`). No new `crombolo` command.
- [ ] Release notes.
