---
title: A site in several languages in the back office
summary: Add French and German, write one yourself, send the other to a translator, and let visitors switch.
order: 11
start: your-first-site
feature: languages, sending-for-translation
way: back-office
pair: a-site-in-several-languages
---

You will add French and German to the site, each at its own address. You write the French yourself; the German goes to a translator as a file, and comes back for review before it is published. A switcher on each page links to the others.

## Add the languages

### Add French and German

In the back office, open **Site**, then **Translation**, and choose the plus beside **Languages**. Choose *French (France)*, and under **Fallback language** choose *English (United States)*. Choose **Save**. Do the same for *German (Germany)*.

> You'll see French and German beside English in the list of **Languages**.

## Get the site ready

### Let pages vary by language

Which fields vary by language, each language's address, and the switcher on each page are code. Stop the site with Ctrl+C, and set them up for the new languages.

```sh
bunx crombolo types update contentPage --vary-by-culture --workspace "My changes" --new
bunx crombolo types property update contentPage title --vary-by-culture \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo domains set /Home --host /fr=fr-FR --host /de=de-DE
```

> You'll see `varies by language`, first for the page, then for its title, then `wrote    domains.ts`.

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

```sh
bun start
```

> You'll see the site start, with a new password to note. Sign in to the back office with it.

## Write the French yourself

### Write the home page in French

Open **Site**, then **Content**, then **Home**. Choose **Edit in workspace**. Switch the page to French in the menu at the end of its name, name it *Accueil*, give it the title *Accueil*, and choose **Save**, then **Save** with French chosen. Choose **Publish** beside the workspace's name, then **Publish** on the page that opens.

> You'll see the French page published. The English page is left as it was.

## Send the German to a translator

### Send the home page

From the actions beside the home page, choose **New translation job**. Under **Languages** tick German, and choose **Send**.

> You'll see the job in **Translations**, waiting for its translation.

### Write it out for the translator

Open the job and choose **Download file**.

> You'll see `Home-German-Germany.xlf` downloaded. Send that file to your translator.

### Add the translation

The translator adds the German after each English text, as a `<target>`. Do as they would: in the file, add `<target xml:space="preserve">Startseite</target>` after the name's `<source>`, and `<target xml:space="preserve">Willkommen</target>` after the title's.

> You'll see nothing yet: the file is checked when it is taken back.

### Take it back

Open the job again, choose **Upload translation**, and pick the file.

> You'll see the job *In review*, in a workspace of its own. Nothing on the site has changed yet.

### Look it over and publish it

Choose **In review** to open the job's workspace. Choose **View all changes** to see what the translation changes, then **Back**, and **Publish** under **Scheduling**.

> You'll see the home page's German name and title published.

## Let visitors switch

### See it served

Open the site in each language.

> You'll see the home page in English at <http://localhost:8080/>, in French at <http://localhost:8080/fr/> and in German at <http://localhost:8080/de/>, each with links to the other two.

### Where next

[Content types](/docs/guides/schema-as-code/#languages-and-addresses) covers changing, ordering and removing languages, and making one the default.
