# Harbourstone Distillery (single-page app)

The Harbourstone distillery as a single-page app in `web/`. Made with [Crombolo](https://github.com/kineco-au/crombolo-cms), from its `demo/harbourstone-spa` template.

## What it is for

A demonstration of an app that reads a Crombolo site in the browser. Harbourstone is fictitious: the company, its whisky and its words are invented.

## What is in it

- the same content as the Harbourstone template, with a members' cellar only members see
- every page read in the browser, so a change shows as soon as it is published
- members signing in from the app, and drafts shown by the Preview button
- a contact form, and redirects

## Run it

```sh
crombolo install
bun run dev
```

The back office is at <http://localhost:8080/crombolo>, and the start prints how to sign in.

Main, which is what visitors see, is read only there. To change something, open it, choose *Edit in workspace*, save your change and publish the workspace.

To host the app, `cd web && bun run build` writes it to `web/out`, for any static host that answers an unknown address with `index.html`.

## Folders

```text
├── components/         the types of page and block, and their views
│   ├── content-types/  each type of page and block, beside its view
│   ├── data-types/     the editors fields use
│   ├── actions/        what a form is sent to
│   ├── forms/          forms, each over a type in content-types/
│   ├── media-types/    types of media
│   ├── shared/         the view every page but the login page is sent to the app by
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
├── members.ts          makes the Members page members-only
├── package.json        packages and scripts
├── serve.ts            serves the built app
├── server.ts           starts the site where a host runs it
├── shop.ts             the shop it sells from
├── catalogue.ts        what it sells, for the sample or `crombolo commerce stock`
└── tsconfig.json       TypeScript settings
```

The first start adds the database, unless it is on Postgres, with `media/`, `logs/` and `.crombolo/`. Git leaves them out.

## Where to look first

`web/components/app.tsx` turns the address into a page.

## Credits

Where its pictures come from: https://github.com/kineco-au/crombolo-cms/blob/main/sites/harbourstone-spa/CREDITS.md
