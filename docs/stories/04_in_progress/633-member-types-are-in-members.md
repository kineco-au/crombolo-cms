# 633 — Member types are in Members

**Epic:** D — Members and identity · **Priority:** should · **Size:** S
**Depends on:** 540

## Story

As someone who looks after a site's members, I want member types beside the members they describe,
so that I do not go to Settings for them.

## Context

Story `540` put member types in Settings because they are the site's and never a workspace's. Members
are the same, so that reason holds in Members too. Their files, commands, permission and place in
bundles do not change.

## Decisions

Taken 2026-12-17:

1. **A row of Members' tree,** below Members and Member Groups, with its folders and menus, and the editor
   beside it. The card in Settings goes.
2. **Shown to whoever holds Members and Structure.** Changing a type needs Structure, as before. Someone
   with Structure and not Members has the command line.
3. **Where a live site is named, the types stay in Settings.** Members is then the live site's, and the
   types are this site's.

## Acceptance criteria

- [ ] Members' tree has a Member types row, opened, changed and foldered as it was in Settings.
- [ ] Without Structure the row is not there.
- [ ] Settings has no Member types card, and its old addresses and Components' open the same type in
      Members.
- [ ] Where a live site is named, the card is in Settings, and a link to a member type opens there.
- [ ] Search finds member types for whoever sees the row.
- [ ] Unit and browser tests, docs and release notes.
