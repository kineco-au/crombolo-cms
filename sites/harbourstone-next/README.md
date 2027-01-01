# Harbourstone Distillery (Next.js)

The Harbourstone distillery, with a Next.js front end in `web/`. Made with [Crombolo](https://github.com/kineco-au/crombolo-cms), from its `demo/harbourstone-next` template.

## What it is for

A demonstration of Crombolo feeding a Next.js front end. Harbourstone is fictitious: the company, its whisky and its words are invented.

## What is in it

- the same content as the Harbourstone template
- drafts shown in Draft Mode, and a cache cleared when a page is published
- a comparison of bottlings chosen in the browser
- redirects

## Run it

```sh
crombolo install
bun run dev
```

The back office is at <http://localhost:8080/crombolo>, and the start prints how to sign in.

Main, which is what visitors see, is read only there. To change something, open it, choose *Edit in workspace*, save your change and publish the workspace.

## Folders

```text
├── components/         the types of page and block, and their views
│   ├── content-types/  each type of page and block, beside its view
│   ├── data-types/     the editors fields use
│   ├── actions/        what a form is sent to
│   ├── forms/          forms, each over a type in content-types/
│   ├── media-types/    types of media
│   ├── shared/         the parts pages share
│   └── workflows/      approvals
├── content/            the starting content, as files
│   ├── library/        shared content
│   ├── media/          pictures, each with a file describing it
│   └── pages/          pages, in folders as the site's tree is
├── css/                stylesheets
├── extensions/         the extensions it runs, each in a folder of its own
├── public/             files served as they are
├── schema/             the site's own settings
│   └── schema.ts       the version of these definitions
├── scripts/            scripts for the browser
├── web/                the front end
│   ├── app/            its pages and routes
│   ├── components/     its components
│   └── lib/            how it reads the site
├── .env                secrets and local settings: never commit it
├── .gitignore          what git leaves out
├── AGENTS.md           a guide for coding agents
├── README.md           this file
├── crombolo.config.ts  the site's settings
├── dev.ts              starts the site and the front end together
├── package.json        packages and scripts
├── server.ts           starts the site where a host runs it
├── shop.ts             the shop it sells from
├── catalogue.ts        what it sells, for the sample or `crombolo commerce stock`
└── tsconfig.json       TypeScript settings
```

The first start adds the database, unless it is on Postgres, with `media/`, `logs/` and `.crombolo/`. Git leaves them out.

## Where to look first

`web/app/` draws the pages. `components/` keeps the site's own views, so you can compare the two.

## Credits

Where its pictures come from: https://github.com/kineco-au/crombolo-cms/blob/main/sites/harbourstone-next/CREDITS.md
