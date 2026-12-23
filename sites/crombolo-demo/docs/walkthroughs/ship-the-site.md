---
title: Ship the site
summary: Package the whole site into a bundle, and start a second site from it.
order: 10
start: your-first-site
feature: from-staging-to-live
way: command-line
---

You will export the site's pages as files, build everything into one bundle, and run it somewhere else.

## Package it

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Package the site

Export the pages as files, and build the whole site into a bundle.

```sh
bunx crombolo content export --root /Home
bunx crombolo site build . --out ../bakery-bundle
```

> You'll see the pages written under `content/`, then `wrote ../bakery-bundle`, signed by this site's own key.

## Run it

### Ship it

Make a second site, have it trust the site that signed the bundle (a new site trusts only itself), and start it from the bundle.

```sh
mkdir ../bakery-copy && cd ../bakery-copy
bunx @crombolo/cli@latest init --name "Riverside Bakery" --empty
bun install
bunx crombolo keys trust "Riverside Bakery" --bundle ../bakery-bundle --site
bunx crombolo start --bundle ../bakery-bundle --publish --replace-files
```

> You'll see the same pages served from the new site. To replace a whole environment instead, see [Remotes](/docs/guides/remotes/) and [Deploying](/docs/guides/deploying/).

### What you built

Everything you set up is in three folders, ready to commit.

```text
schema/        the site's settings: languages, member types and user groups
components/    its types, forms and workflows, and their views
content/       its pages, exported as files
```

> You'll see each change in a review like any other code. Editing a file by hand works too: it's checked and applied just as a command's change is.

### Where next

[Deploying](/docs/guides/deploying/) covers running in production, and [Remotes](/docs/guides/remotes/) sends changes straight to a running site.
