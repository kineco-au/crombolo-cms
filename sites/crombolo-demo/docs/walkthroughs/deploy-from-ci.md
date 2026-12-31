---
title: Deploy from CI
summary: Have GitHub Actions ship the site's changes to its hosted copy each time you push.
order: 15
start: your-first-site
feature: from-staging-to-live
way: command-line
---

You will let a GitHub Actions job deploy the site each time you push to `main`. You need the site in a GitHub repository, and a copy of it running on a host with `CROMBOLO_REMOTE_ACCESS=all`, as [Deploying](/docs/guides/deploying/) describes. Below, `https://riverside.example.com` stands for its address, and `you/riverside-bakery` for your repository.

## Get ready

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Keep the pages as files

A deploy sends what the repository holds, so write the pages into it.

```sh
bunx crombolo content export --root /Home
```

> You'll see `wrote    content/pages/home.ts`. Commit the folder and push it to GitHub.

## Trust the job

### Name the hosted site

Give the hosted copy a name, so the next commands can reach it.

```sh
bunx crombolo profile add production https://riverside.example.com
```

> You'll see `added    production  Riverside Bakery`, as it checks that the address really is your site.

### Sign in to it

Sign in to the hosted copy as its administrator.

```sh
bunx crombolo login --profile production
```

> You'll see a code, and the hosted site open in your browser to approve it. Check the codes match and approve it, then you'll see `signed in to production`.

### Trust the job

Let a job on your repository's `main` branch deploy. It proves who it is with GitHub's own sign-in, so no password is kept in GitHub.

```sh
bunx crombolo remote trust add --profile production --name Deploys --provider github \
  --repository you/riverside-bakery --branch main \
  --may push --may push-protected --may apply-types --may install-code
```

> You'll see `added  Deploys: GitHub you/riverside-bakery branch main`, then what it may do, and `never used`.

## Ship on every push

### Add the workflow

Write the job GitHub runs on each push to `main`.

```yaml .github/workflows/deploy.yml
name: Deploy
on:
  push:
    branches: [main]
jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    env:
      CROMBOLO_PROFILE_URL: https://riverside.example.com
      CROMBOLO_PROFILE_ENVIRONMENT: production
    steps:
      - uses: actions/checkout@v5
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - run: bunx crombolo site deploy --yes
```

> You'll see nothing yet. Commit it and push: the Deploy job runs in your repository's Actions tab, and ends "Deployed: the change … is live on riverside.example.com".

### Change something

Change the home page's title, and write it into the repository.

```sh
bunx crombolo content update /Home --set title="Fresh every morning" --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo content export --root /Home
```

> You'll see `saved  /Home`, then `wrote    content/pages/home.ts`. Commit and push it, and once the job is done, <https://riverside.example.com/> shows the new title.

### See what it did

List the changes made to the hosted copy.

```sh
bunx crombolo changes --profile production
```

> You'll see each deploy, newest first, named `deploy`. The job's log names the command that puts one back.

### Where next

[Deploying](/docs/guides/deploying/) covers what a production site needs, and [Remotes](/docs/guides/remotes/#in-a-pipeline) GitLab, and what else a job may be trusted with.
