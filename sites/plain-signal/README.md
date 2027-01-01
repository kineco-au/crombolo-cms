# Plain Signal

An AI magazine for a general reader. Made with [Crombolo](https://github.com/kineco-au/crombolo-cms), from its `demo/plain-signal` template.

## What it is for

A demonstration of a publication with an approval workflow. Plain Signal is fictitious; its articles are about real advances and name their sources.

## What is in it

- sections, and articles with photographs and their credits
- an approval workflow: a sub-editor, then an editor
- a contact form drawn by an island, a part of the page that runs in the browser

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
├── public/             files served as they are
├── schema/             the site's own settings
│   ├── user-groups/    groups of editors
│   └── schema.ts       the version of these definitions
├── scripts/            scripts for the browser
├── .env                secrets and local settings: never commit it
├── .gitignore          what git leaves out
├── AGENTS.md           a guide for coding agents
├── README.md           this file
├── crombolo.config.ts  the site's settings
├── package.json        packages and scripts
├── server.ts           starts the site for development
└── tsconfig.json       TypeScript settings
```

The first start adds the database, unless it is on Postgres, with `media/`, `logs/` and `.crombolo/`. Git leaves them out.

## Where to look first

`bunx crombolo workflows show articleApproval` shows the sign-off, and `components/shared/` has the article list.

## Credits

Where its pictures come from: https://github.com/kineco-au/crombolo-cms/blob/main/sites/plain-signal/CREDITS.md
