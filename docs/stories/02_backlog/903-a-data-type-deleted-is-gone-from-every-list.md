# 903 — A data type that is deleted is gone from every list

**Epic:** T — Types and templates · **Priority:** must · **Size:** M · **Release:** 0.116.0
**Depends on:** 892

## Story

As someone who looks after a site's types, I want a data type nothing uses to go when I delete it, so that I am not stopped by a field I have already removed.

## Context

Found while building `892`, 2026-12-26. The maintainer asked for every bug found to be fixed in 0.116.0.

1. In Main: make a data type, a type with a field of it, save the type without the field, and delete the data type. The answer is a 500, *FOREIGN KEY constraint failed*: the removed field's
   kept values still need it.
2. In a workspace the same delete is published, and the data type stays in Main's lists.
3. From reading only: `types remove` followed by a sync leaves the data type in Main, as a sync never removes one.

## Acceptance criteria

- [ ] A test shows each first, or the story says why it isn't one.
- [ ] A data type kept values still need is retired: it is in no list, picker or answer, in Main or in a workspace, and goes for good once nothing needs it.
- [ ] One made again with the name or key of a retired one works, and so does undoing the delete.
- [ ] One a type still uses is refused as today, naming the type.
- [ ] `crombolo types remove` and a sync end the same way as the back office. No new command.
- [ ] The docs say so, with tests on SQLite and Postgres and release notes.
