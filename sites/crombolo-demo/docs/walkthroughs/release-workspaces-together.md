---
title: Release workspaces together
summary: Put several workspaces in one release, and publish them all at once.
order: 9
start: your-first-site
feature: workspaces
way: command-line
pair: release-workspaces-together-in-the-back-office
---

## Get two workspaces ready

### Let pages go under Home

Let a page sit beneath another.

```sh
bunx crombolo types update contentPage --allow-child contentPage --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see that it allows page beneath it.

### Make the first

Open a workspace, and change the home page's title in it.

```sh
bunx crombolo workspace open "Spring menu"
bunx crombolo content update /Home --workspace "Spring menu" --set title="Our spring menu is here"
```

> You'll see `saved /Home`. The site stays as it was.

### Make the second

Open another, change the same title, and add a page.

```sh
bunx crombolo workspace open "Opening hours"
bunx crombolo content update /Home --workspace "Opening hours" --set title="Open until six"
bunx crombolo content new "/Home/Opening hours" --workspace "Opening hours" --type contentPage --set title="Opening hours"
```

> You'll see both changes saved in *Opening hours*.

## Put them together

### Make the release

A release is a set of workspaces that go live together.

```sh
bunx crombolo release new "Spring opening" --add "Spring menu,Opening hours"
```

> You'll see the release, with both workspaces in it.

> **Does a workspace need approval?** The release waits for it, and says which workspace it is waiting for.

## Resolve a conflict

### Pick a title

A conflict is when two workspaces change the same thing in different ways, such as the title of one page. It can happen when you put them in a release, or later if someone changes one of them. Changes to different parts of a page don't conflict.

Both workspaces change the home page's title, so the release says **1 conflict**.

```sh
bunx crombolo release show "Spring opening"
bunx crombolo release settle "Spring opening" --take "Spring menu"
```

> You'll see the conflict, then that the release is ready.

## Publish them

### Schedule it

Give it a date and time in the future.

```sh
bunx crombolo release publish "Spring opening" --at 2027-03-01T09:00:00Z --yes
```

> You'll see when it goes live. Neither workspace can be changed while it waits.

### Publish it now instead

Unschedule it, then publish it.

```sh
bunx crombolo release unschedule "Spring opening"
bunx crombolo release publish "Spring opening" --yes
```

> You'll see the new title and the *Opening hours* page on the site, live together.

> **Is one workspace running late?** `bunx crombolo release remove "Spring opening" "Opening hours"` takes it out, and the rest can be published without it.
