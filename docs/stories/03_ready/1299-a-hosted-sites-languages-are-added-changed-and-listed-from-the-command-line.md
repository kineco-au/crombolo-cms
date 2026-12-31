# 1299 — A hosted site's languages are added, changed and listed from the command line

**Epic:** P — The command line · **Priority:** should · **Size:** S · **Release:** 0.120.0
**Depends on:** —

## Story

As a developer, I want `crombolo languages add`, `update` and `list` to take `--profile`, so that a hosted site is given a language from a script and not only in *Settings → Languages*.

## Context

Found on 2027-01-01 while building `1119`. Of the four `languages` commands only `remove` takes `--profile` (`packages/cli/src/commands/languages/remove.ts`, with `profileFlags`); `add`, `update` and `list` act on the site whose folder they are run in.

It matters more from 0.118.0: an import that brings content in a language the site lacks is refused with "Add it first, in Settings → Languages or with `crombolo languages add <code>`, then import again", and for a hosted site only the first of those two works.

**Not yet looked at:** whether the remote protocol has what the three commands need, or a route is to be added for each; what a site older than this answers.

## Plan

1. A failing test for each of the three commands against a running site named by a profile.
2. The three take `profileFlags` as `remove` does, and what the remote lacks is added, asking the same rights as *Settings → Languages*.
3. A site that doesn't offer it says so (`1169`).

## Acceptance criteria

- [ ] `crombolo languages add <code> --profile <name>`, `languages update <code> --profile <name>` and `languages list --profile <name>` do on a hosted site what they do in a folder, with the same flags, output and exit codes
- [ ] Each asks the right the back office asks for the same act, and somebody without it is refused in the same words
- [ ] A site that doesn't offer one of them says so, and not that it is too old
- [ ] The three are in the pairs and sequences of `938` where a language's adding or changing is an operation there, or the doc says why not
- [ ] The refusal of an import for a language the site lacks names a command that works against a hosted site
- [ ] `bun run generate` is run, and the commands' reference shows `--profile` on all four
