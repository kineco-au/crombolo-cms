---
title: A site in several languages
summary: Add French and German, write one yourself, send the other to a translator, and let visitors switch.
order: 11
start: your-first-site
feature: languages, sending-for-translation
way: command-line
pair: a-site-in-several-languages-in-the-back-office
---

You will add French and German to the site, each at its own address. You write the French yourself; the German goes to a translator as a file, and comes back for review before it is published. A switcher on each page links to the others.

## Add the languages

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Add French and German

Add both languages, each showing English where a page has nothing in it yet.

```sh
bunx crombolo languages add fr-FR --fallback en-US
bunx crombolo languages add de-DE --fallback en-US
```

> You'll see `French (France) (fr-FR)`, then `German (Germany) (de-DE)`, each added to the site's languages.

### Let pages vary by language

Let a page, and its title, be written once for each language.

```sh
bunx crombolo types update contentPage --vary-by-culture --workspace "My changes" --new
bunx crombolo types property update contentPage title --vary-by-culture \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `varies by language`, first for the page, then for its title.

### Give each language its address

Serve French under `/fr/` and German under `/de/`, leaving English at `/`.

```sh
bunx crombolo domains set /Home --host /fr=fr-FR --host /de=de-DE
```

> You'll see `wrote    domains.ts`, the file that keeps the site's addresses, and the home page bound to `/fr` and `/de`.

## Write the French yourself

### Write the home page in French

Give the home page a French name and title, and publish them.

```sh
bunx crombolo content update /Home --culture fr-FR --name Accueil --set title=Accueil \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `saved  /Home`, `named "Accueil"`, then `published`. The English page is left as it was.

## Translate the words around the pages

### Add a word

Labels that templates use, such as a button's, are kept in the dictionary.

```sh
bunx crombolo dictionary set Nav.Visit --culture en-US "Visit us"
```

> You'll see `created  Nav.Visit`.

### Find what isn't translated

```sh
bunx crombolo dictionary list --missing fr-FR
```

> You'll see `Nav.Visit`, which has no French yet.

### Translate it

```sh
bunx crombolo dictionary set Nav.Visit --culture fr-FR "Nous trouver"
```

> You'll see `updated  Nav.Visit`. Run the list again and it has gone.

### Rename it

Renaming keeps the translations. Change the name in any template that uses it too.

```sh
bunx crombolo dictionary rename Nav.Visit Nav.FindUs
```

> You'll see `renamed Nav.Visit to Nav.FindUs`.

## Send the German to a translator

### See what is behind

Ask which languages of the home page still need translating.

```sh
bunx crombolo translation status /Home
```

> You'll see `de-DE  not translated`.

### Send the home page

Send the page to be translated into German, as a job.

```sh
bunx crombolo translation send /Home --to de-DE
```

> You'll see the job's id, then `Home, German (Germany)` and `waiting for its translation`.

### Write it out for the translator

Write the job as an XLIFF file, the format translators' tools read, naming it by its page and language.

```sh
bunx crombolo translation export /Home --to de-DE --out home-de.xlf
```

> You'll see `wrote    home-de.xlf`. Send that file to your translator.

### Add the translation

The translator adds the German after each English text, as a `<target>`. Do as they would: add the two `<target>`s to `home-de.xlf`. Your file has the job's id where this one shows `JOB-ID`.

```xml home-de.xlf
<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en-US" trgLang="de-DE">
  <file id="f1" original="crombolo:JOB-ID/11cf175e-b870-5d86-ba03-2a5cc57a3c52">
    <notes><note>Home</note></notes>
    <unit id="u1" name="Name">
      <segment id="s1"><source xml:space="preserve">Home</source><target xml:space="preserve">Startseite</target></segment>
    </unit>
    <unit id="u2" name="Title">
      <segment id="s1"><source xml:space="preserve">Home</source><target xml:space="preserve">Willkommen</target></segment>
    </unit>
  </file>
</xliff>
```

> You'll see nothing yet: the file is checked when it is taken back.

### Take it back

Take the translation back into a workspace of its own, where it waits for review. The file says which job it is for.

```sh
bunx crombolo translation import home-de.xlf
```

> You'll see `Home: 2 text(s), 2 taken`, and the job `in review in the workspace "Translation: Home, German (Germany)"`. Nothing on the site has changed yet.

### Look it over

See what the translation changes.

```sh
bunx crombolo workspace diff "Translation: Home, German (Germany)"
```

> You'll see the home page's `title` and its German name, `@name:de-DE`.

### Merge it

Bring the translation into the site.

```sh
bunx crombolo translation merge /Home --to de-DE --yes
```

> You'll see `published`.

### Check it is up to date

Ask again which languages are behind.

```sh
bunx crombolo translation status /Home
```

> You'll see `de-DE  up to date`. Change the English later, and German shows as behind, ready to send again.

## Let visitors switch

### Add a language switcher

Change the page's view so each page links to itself in the other languages.

```tsx components/content-types/contentPage.tsx
import type { PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

const NAMES: Record<string, string> = { 'en-US': 'English', 'fr-FR': 'Français', 'de-DE': 'Deutsch' }

export default function ContentPage({ model, culture, urls }: PageProps<typeof contentPage>) {
  const languages = urls.alternates(model).filter((version) => version.culture)
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <nav aria-label="Languages">
          {languages.map((version) => (
            <a href={version.url} hreflang={version.culture} lang={version.culture}>
              {NAMES[version.culture as string] ?? version.culture}
            </a>
          ))}
        </nav>
        <h1>{model.text('title')}</h1>
      </body>
    </html>
  )
}
```

> You'll see nothing yet: the view is checked when the site starts.

> **Does your page show blocks or a form already?** Keep those lines, and add the `languages` line and the `<nav>`.

### See it served

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see the home page in English at <http://localhost:8080/>, in French at <http://localhost:8080/fr/> and in German at <http://localhost:8080/de/>, each with links to the other two.

### Where next

[Content types](/docs/guides/schema-as-code/#languages-and-addresses) covers changing, ordering and removing languages, and making one the default.
