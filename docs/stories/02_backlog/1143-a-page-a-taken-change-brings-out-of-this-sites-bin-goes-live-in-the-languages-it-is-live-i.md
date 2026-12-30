# 1143 — A page a taken change brings out of this site’s bin goes live in the languages it is live in there

**Epic:** S — Workspaces and changes · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** 1076

## Story

As an editor on a second site, I want a language that is down to stay down when a change from the first site brings its page back.

## Context

Found on 2026-12-30 by a review of what 0.117.0 changed. Not tried: read from the code. So in 0.116.0.

P is live in English and down in Danish on both sites, and is put in the bin on site 2 alone. Site 1 edits the English and publishes; site 2 takes the change. P comes out of site 2's bin, as decided (430), and Danish is published too, though it is down on site 1: `bringBack` is given `null`, which brings back every language (`packages/server/src/change-transfer.ts`, where `live.back` is undefined for a binned page). The reverse, where the change itself makes Danish live and English looks to stay down, is less sure.

## Acceptance criteria

- [ ] A test shows it first, both ways round, through the two-site harness of `1049`.
- [ ] A page brought out of the bin by a taken change is live in the languages it is live in on the sending site, and no other.
- [ ] It joins the second site's sequences (`1049`). No new `crombolo` command.
- [ ] Release notes.
