## What is in it

What a plain `crombolo init` gives you:

- one content type, `contentPage`, with a title, an image and a description;
- its template, `components/content-types/contentPage.tsx`, styled with Tailwind's classes;
- `css/tailwind.css`, Tailwind's input, for a `@theme` of your own;
- one published page, the home page, welcoming you to Crombolo, as a content file in `content/pages/`;
- the Crombolo logo, the home page's image, in `content/media/`.

## Where to look first

Open `components/content-types/contentPage.tsx` and change what the page shows, then add types and pages from the command line: [A site from the command line](/docs/getting-started/from-the-command-line/) goes from here. `crombolo init --empty` starts with none of this.
