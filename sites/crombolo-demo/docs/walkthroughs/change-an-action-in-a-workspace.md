---
title: Change an action in a workspace
summary: Change what a form does, try it on a site of its own, and bring it in when it works.
order: 24
start: your-first-server-action
feature: workspaces
way: command-line
---

An action is code, and a workspace holds its own copy of the site's code. You will change the note's action there and try it, while customers go on using the old one.

## Change it

### Open a workspace

Open a workspace, named for the work.

```sh
bunx crombolo workspace open "Longer notes"
```

> You'll see `opened "Longer notes"` and its key.

### Change the action there

In the back office, go to **Site**, open the menu at the top right that says **Main**, and choose **Longer notes**. Then open **Components**, **Actions**, **notes.ts**. Add this beneath the line that refuses an empty note, then press **Save**.

```ts components/actions/notes.ts
  if (note.length < 10)
    return Outcome.unprocessableContent([
      { field: 'note', message: 'Tell us a little more: ten letters at least.' },
    ])
```

> You'll see "Saved". The file in your site's folder is unchanged.

## Try it

### On the workspace's site

Open the workspace's own site, and sign in there as Ana.

```sh
bunx crombolo workspace address "Longer notes" --path /members
```

> You'll see an address. Open it in a private window, sign in, and save "Rye": the page asks for a little more.

### On the live site

Save "Rye" on the members' page at <http://localhost:8080/members>.

> You'll see it saved. The live site still runs the action it had.

## Bring it in

### See what it changes

Ask what publishing it would bring.

```sh
bunx crombolo workspace publish "Longer notes" --dry-run
```

> You'll see `action  changed components/actions/notes.ts  notes.save` first, because anyone can send to an action from the site, then `it would be published: --yes publishes it`.

### Publish it

Publish the workspace.

```sh
bunx crombolo workspace publish "Longer notes" --yes
```

> You'll see `published`. Save "Rye" on the live site now, and it asks for a little more too.

### Where next

Trying an action on a workspace's site is real where it saves to a member's account. [Try it without sending anything](/docs/walkthroughs/try-it-without-sending-anything/) keeps a test from leaving anything behind.
