# Harbourstone Distillery

The brochure site of a coastal distillery. Made with [Crombolo](https://github.com/kineco-au/crombolo-cms), from its `demo/harbourstone` template.

## What it is for

A demonstration of a small business site. Harbourstone is fictitious: the company, its whisky and its words are invented.

## What is in it

- a home page, an about page and a range of bottlings with tasting notes
- a comparison of bottlings, and search
- highlights kept in the Library
- a contact form, and redirects

## Run it

```sh
crombolo install
bun start
```

The back office is at <http://localhost:8080/crombolo>, and the start prints how to sign in.

Main, which is what visitors see, is read only there. To change something, open it, choose *Edit in workspace*, save your change and publish the workspace.

## Folders

```text
├── components/         the types of page and block, and their views
│   ├── actions/        code the pages call on the server
│   ├── client/         the shop's parts that run in the browser
│   ├── content-types/  each type of page and block, beside its view
│   ├── data-types/     the editors fields use
│   ├── forms/          forms, each over a type in content-types/
│   ├── media-types/    types of media
│   ├── middleware/     code that runs around the site's pages
│   ├── routes/         addresses the site answers with code of its own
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
├── .env                secrets and local settings: never commit it
├── .gitignore          what git leaves out
├── AGENTS.md           a guide for coding agents
├── README.md           this file
├── crombolo.config.ts  the site's settings
├── package.json        packages and scripts
├── server.ts           starts the site for development
├── shop.ts             the shop it sells from
├── catalogue.ts        what it sells, for the sample or `crombolo commerce stock`
└── tsconfig.json       TypeScript settings
```

The first start adds the database, unless it is on Postgres, with `media/`, `logs/` and `.crombolo/`. Git leaves them out.

## Where to look first

`components/content-types/` has a view for each type of page. `bunx crombolo types show expression` shows how a bottling is put together.

## Credits

Where its pictures come from: https://github.com/kineco-au/crombolo-cms/blob/main/sites/harbourstone/CREDITS.md
