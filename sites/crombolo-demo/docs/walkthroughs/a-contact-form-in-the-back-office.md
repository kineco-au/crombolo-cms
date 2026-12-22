---
title: A contact form in the back office
summary: Build a form, put it on a page, and read what people send.
order: 3
start: your-first-site
feature: forms-and-workflows
way: back-office
pair: a-contact-form
---

You will build a form in the back office, put it on the home page, and read what people send.

## Get the page ready

### Let the page show a form

A page shows a form through its view, which is code. Stop the site with Ctrl+C, give the page a field that picks a form, and start it again.

```sh
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form"
```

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

```sh
bun start
```

> You'll see the site start, with a new password to note. Sign in to the back office with it.

## Build the form

### Make the form

Open **Site**, then **Components**, then **Forms**, and choose **Create**. Name it *Contact us*. Choose **Add a field**, give it the caption *Message*, choose the type **Long answer** and switch on **Required**. Choose **Save**.

> You'll see *Contact us* in the list of forms, with one field.

### Give it its words

Open **Library**, choose the plus beside **Elements**, then **Contact us...**. Name it *Contact us*, write its **Heading** and the **Thank-you message** people see once they send it, and choose **Save and publish**.

> You'll see it in the Library, published.

## Show it

### Put it on the page

Open **Content**, then **Home**. Under **Contact form**, choose the form you made in the Library, and choose **Save and publish**.

> You'll see the form at <http://localhost:8080/>. Fill it in and send it.

## Read what comes in

### Find the entry

Open the **Inbox**, choose **Everything**, then **Form entries**.

> You'll see the entry you sent, with its message. The form's own **Entries** tab, in **Forms**, opens the same list.

### Where next

[Forms](/docs/guides/forms/) covers every field type, pages, conditions, and sending an e-mail when a form comes in.
