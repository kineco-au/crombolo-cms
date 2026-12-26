---
title: Write an extension
summary: Add a screen to the back office, check it, and share it with other sites.
order: 14
---

An extension adds something to Crombolo that any site can install: a screen in the back office, a field for forms, a template. This guide makes a small one, a screen showing a shop's opening hours.

## What an extension may do

An extension runs apart from the site. It can use only what it asks for, and only once someone who runs the site agrees. It can't read the site's files or settings, or put code of its own into the back office: it describes its screens, and Crombolo draws them.

## Make the package

An extension is an npm package. Its code is under `src/server/`, and `package.json` says what it adds.

```json package.json
{
  "name": "opening-hours",
  "version": "1.0.0",
  "description": "Show the shop's opening hours in the back office.",
  "keywords": ["crombolo-extension"],
  "type": "module",
  "exports": { ".": "./src/server/index.ts" },
  "files": ["src"],
  "crombolo": {
    "bundleType": "extension",
    "schemaVersion": 6,
    "id": "opening-hours",
    "name": "Opening hours",
    "server": "openingHours",
    "permissions": {},
    "extensions": [
      {
        "type": "menuItem",
        "alias": "OpeningHours.MenuItem",
        "name": "Opening Hours Menu Item",
        "meta": {
          "label": "Opening hours",
          "icon": "icon-time",
          "entityType": "opening-hours",
          "menus": ["Umb.Menu.AdvancedSettings"]
        }
      },
      {
        "type": "workspace",
        "alias": "OpeningHours.Workspace",
        "name": "Opening Hours Workspace",
        "meta": { "entityType": "opening-hours" },
        "screen": "hours"
      }
    ]
  },
  "peerDependencies": { "@crombolo/crombolo": ">=0.115.0" },
  "devDependencies": { "@crombolo/extension": "^0.115.0" }
}
```

- **`server`** names the function the code exports.
- **`permissions`** lists what it asks for, each with the reason shown to whoever installs it. This one needs nothing.
- **`extensions`** adds an item to Settings, and the screen it opens.
- **`peerDependencies`** says which versions of Crombolo it works with.

## Write the screen

```ts src/server/index.ts
import { cell, row, screen, table } from '@crombolo/extension'

const HOURS = [
  ['Monday to Friday', '7:00 to 17:00'],
  ['Saturday', '8:00 to 15:00'],
]

export function openingHours() {
  return {
    id: 'opening-hours',
    section: 'settings',
    capabilities: [],
    screens: {
      hours: {
        view: () =>
          screen('Opening hours', [
            table(
              ['Day', 'Open'],
              HOURS.map(([day, open]) => row(day, [cell.text(day), cell.text(open)])),
            ),
          ]),
      },
    },
  }
}
```

A screen can also hold forms, buttons, search and tabs.

## Ask for what it needs

To use the site's content, ask for it in `permissions`, with a reason people will understand:

```json
"permissions": {
  "content.read": "Shows the page each shop's hours are on"
}
```

Reading and changing are asked for apart. Ask for as little as you can: people see the whole list before they install.

## Check it

From a site's folder, check the package before you share it.

```sh
bunx crombolo extension check ../opening-hours
```

It says `opening-hours@1.0.0 is an extension this site takes`, or lists each thing to put right.

## Try it

Pack it, install the file on a site of your own, and restart.

```sh
(cd ../opening-hours && bun pm pack)
bunx crombolo extension install ../opening-hours/opening-hours-1.0.0.tgz
bunx crombolo restart
```

**Settings** now has **Opening hours**. If it can't start, **Settings**, **Extensions**, **Installed** says why.

## Share it

Publish it to npm. The keyword `crombolo-extension` is how the Marketplace finds it. For a new version, raise `version` and publish again; sites take it with `crombolo extension upgrade`.

[Signing bundles](/docs/guides/signing-bundles/) lets a site see who built it.
