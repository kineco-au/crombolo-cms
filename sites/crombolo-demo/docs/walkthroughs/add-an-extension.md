---
title: Add an extension
summary: Install an extension, choose what it may do, and take it away again.
order: 37
start: your-first-site
feature: extensions
way: command-line
pair: add-an-extension-in-the-back-office
---

You will add *Redirects*, which gives the back office a screen for sending old addresses to new ones.

## Install it

### See what it asks for

Ask for it without agreeing to anything.

```sh
bunx crombolo extension install @crombolo/simple-redirects
```

> You'll see what it asks for, each `not granted`, and `Nothing was installed.`

### Agree, and install

Name each thing you agree to.

```sh
bunx crombolo extension install @crombolo/simple-redirects \
  --grant content.read --grant redirects.read --grant redirects.write
bunx crombolo restart
```

> You'll see what it can see and change, where it was built, and `is installed`. After the restart, **Settings** in the back office has **Redirects**.

### Look at what you have

```sh
bunx crombolo extension list
```

> You'll see the extension, its version, and what it was granted, by whom and when.

## Take it away

### Turn it off for now

```sh
bunx crombolo extension disable redirects
bunx crombolo extension enable redirects
```

> You'll see that it is turned off, then on again.

### Remove it

```sh
bunx crombolo extension uninstall @crombolo/simple-redirects --yes
bunx crombolo restart
```

> You'll see what it `removes` and what it `keeps`. Its data stays, in case you install it again; `--drop-data` deletes that too.

### Where next

[Write an extension](/docs/guides/extensions/) makes one of your own.
