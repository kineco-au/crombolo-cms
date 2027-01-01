# 1303 — A member type made on the screen is offered under Create member

**Epic:** D — Members and identity · **Priority:** should · **Size:** S · **Release:** 0.118.0
**Depends on:** —

## Story

As an administrator, I want a member type I have just made to be there when I create a member, so that I can use it without knowing about a line in a file.

## Context

Found on 2027-01-01 while `1282` was built, by reading, and then seen in a browser on the code of 0.118.0 as it stood that day, with a throwaway test (one run, read from its log and screenshots).

*Members → Create* offers only the member types that say `allowAtRoot: true`:

- To begin with it offered only "Member".
- A member type made on the member type's own screen and saved was not offered, and nothing on either screen says why. The member type tree lists it.
- Of two types put in as files, the same but for their names and that one line, the one with `allowAtRoot: true` was offered and the other was not.
- "StandardMember", which ships with the site, is not offered either.

The screen asks `GET member-type/allowed-at-root`, and the server keeps that list to the types with the flag. No switch for the flag was seen on the member type's screen. `crombolo types new` sets it only with `--at-root`.

Not known: since which release; whether a type made on the screen with a field goes the same way (the two made as files had one, so probably); what the screen sends for the flag. Members have no tree, so "at the root" says nothing a person would look for.

## To decide

For the maintainer, before it is built:

| | What it means | For | Against |
|---|---|---|---|
| **A. Every member type is offered** (recommended) | *Create* lists all member types; the flag does nothing for a member type and `--at-root` is not needed for one | Nothing to know and nothing to set; a type made anywhere works at once | "StandardMember" and any type a site left out on purpose is offered from then on |
| **B. A switch on the member type's screen** | The flag stays as "offered when a member is created", shown as a switch, on for a new type made on the screen or with `types new` | A site can still leave a type out of the list | One more thing on the screen; a type in a file without the line is still not offered |
| **C. As now, and the screen says why** | *Create* says which types are left out and how to offer them | Changes least | Still a step nobody expects |

## Plan

1. The throwaway test becomes `tests/browser/member-type-offered.browser.ts`, failing: a member type made on the screen, and one in a file without the line, are offered under *Members → Create*.
2. What was decided, in the server's list and, for B, on the member type's screen and in `types new`.
3. A unit test of the list beside the browser test.
4. `docs/members.md` and the release notes say it, and since when it was so.

## Acceptance criteria

- [ ] A member type made on the member type's screen can be chosen under *Members → Create* at once
- [ ] A member type in a file is offered or not as decided, and the docs say which
- [ ] Where a type is not offered, the screen says so in words
- [ ] `crombolo types new` for a member type makes one that is offered, and `crombolo members create --type` takes any member type as before; no command is added. The pairs of `938` gain nothing, as no operation is added or changed
- [ ] The release notes say since when it was so
