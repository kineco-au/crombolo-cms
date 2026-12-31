---
title: A contact form
summary: Make a form, put it on a page, and read what people send.
order: 3
start: your-first-site
feature: forms-and-workflows
way: command-line
pair: a-contact-form-in-the-back-office
---

A form is two files: one describes the data, the other describes the layout. You will make both with commands, pick the form on a page, and read what people send.

## Make the form

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Say what it asks

Make a type for the form. It starts with a name and an e-mail address, so add the message.

```sh
bunx crombolo types new contactMessage --kind form --name "Contact message" \
  --workspace "My changes" --new
bunx crombolo types property add contactMessage message --type textarea --name Message --mandatory \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `added the form's type "Contact message"`, then the message it gains.

### Make the form from it

Write the form. It draws each question in turn, then a button.

```sh
bunx crombolo forms new contact --type contactMessage --name "Contact us" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `created components/forms/contact.tsx`.

## Show it

### Let the page pick a form

Give the page a field that picks a form, and pick yours on the home page.

```sh
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form" \
  --workspace "My changes" --new
bunx crombolo content update /Home --set contactForm=contact --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `saved /Home`, then `published`.

### Draw it

Change the page's view so it draws the form picked.

```tsx components/content-types/contentPage.tsx
import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('contactForm')} />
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

> You'll see the form at <http://localhost:8080/>. Fill it in and send it, and the page says "Thank you."

### Make it yours

The form is a component, so its words and its markup are yours to change. Give it a thank-you and a button of your own.

```tsx components/forms/contact.tsx
import { defineForm } from '@crombolo/crombolo'
import { contactMessage } from '../content-types/contactMessage.type.ts'

export const Contact = defineForm(
  { name: 'Contact us', type: contactMessage },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you. We'll write back once the bread is out.</p>
    ) : (
      <>
        {fields.name}
        {fields.email}
        {fields.message}
        {submit('Send to the bakery')}
      </>
    ),
)
```

> You'll see the new button on the page, without starting the site again.

## Read what comes in

### List the entries

In another terminal, sign in, as entries are read as you, then list what people sent through the form.

```sh
bunx crombolo login
bunx crombolo entries list contact
```

> You'll see where to approve the sign-in: approve it in the back office. Then you'll see the entry you sent, with its `message=`. They are in the back office's **Inbox** too.

### Where next

[Forms](/docs/guides/forms/) covers every kind of question, steps, conditions, and sending an e-mail when a form comes in. [A sign-up form](/docs/walkthroughs/a-sign-up-form/) makes whoever sends it a member.
