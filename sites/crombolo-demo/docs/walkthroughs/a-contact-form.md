---
title: A contact form
summary: Build a form, put it on a page, and read what people send.
order: 3
start: your-first-site
feature: forms-and-workflows
way: command-line
pair: a-contact-form-in-the-back-office
---

A form is built with commands and picked on a page, and what people send is kept for you to read.

## Build the form

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Add a contact form

Make a form and pick it on the home page.

```sh
bunx crombolo forms new contact --name "Contact us"
bunx crombolo forms field add contact message --type long-answer --caption Message --mandatory
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form"
bunx crombolo content update /Home --set contactForm=contact --publish
```

> You'll see `added the form "Contact us"`, the field it gains, then `saved /Home` and `published`.

## Show it

### Show the form

Change the page's view so it draws the form.

```tsx components/content-types/contentPage.tsx
import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, submission }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('contactForm')} submission={submission} />
      </body>
    </html>
  )
}
```

> You'll see nothing yet: the view is checked when the site starts.

> **Does your page show blocks already?** Keep its `<Blocks>` line, and add the `<Form>` line below it.

### Start the site

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see the form at <http://localhost:8080/>. Fill it in and send it.

## Read what comes in

### List the entries

In another terminal, sign in, as entries are read as you, then list what people sent through the form.

```sh
bunx crombolo login
bunx crombolo forms entries contact
```

> You'll see where to approve the sign-in: approve it in the back office. Then you'll see the entry you sent, with its `message=`. `--csv entries.csv` writes them all to a file.

### Where next

[Forms](/docs/guides/forms/) covers every field type, pages, conditions, and sending an e-mail when a form comes in.
