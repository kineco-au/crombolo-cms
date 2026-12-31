---
title: Move media in and out
summary: Import a folder of pictures, replace one, go back to the old one, and take a copy of everything.
order: 28
start: your-first-site
feature: media
way: command-line
---

You will bring a folder of pictures into the media library, change one, and write them all back out.

## Bring pictures in

### Make a folder for them

```sh
bunx crombolo media folder new /Bakery --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `made /Bakery`.

### Import your pictures

Use any folder of pictures you have; here it is `photos`, holding `shopfront.jpg` and a folder `bread`. Try it first.

```sh
bunx crombolo media import ./photos --under /Bakery --dry-run --workspace "My changes" --new
bunx crombolo media import ./photos --under /Bakery --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see each file and folder it would create, then each one `created`. Run it again and they are `already here`.

### Describe a picture

Say what the picture shows, for people who can't see it.

```sh
bunx crombolo media update /Bakery/shopfront.jpg --alt "The shop from the quay" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `Changed the alternative text of /Bakery/shopfront.jpg.`

## Change one, and change it back

### Replace the file

Give the picture a new file. Every page that uses it shows the new one.

```sh
bunx crombolo media update /Bakery/shopfront.jpg --file ./photos/new-shopfront.jpg \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `Changed the file of /Bakery/shopfront.jpg.`

### See what changed

```sh
bunx crombolo media history /Bakery/shopfront.jpg
bunx crombolo media history compare /Bakery/shopfront.jpg previous
```

> You'll see each version, newest first, then the two files named side by side.

### Put the old one back

```sh
bunx crombolo media rollback /Bakery/shopfront.jpg previous --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `restored shopfront.jpg`. The replacement stays in the history.

## Take a copy

### Export them

```sh
bunx crombolo media export /Bakery --out ./copy
```

> You'll see how many files it `wrote`. The folders are kept. Run it again and it writes only what is new.

### Where next

[The media commands](/docs/reference/command-line/content/#media-update) also give a picture a version for each language.
