---
title: A contact form in the back office
summary: Make a form, put it on a page, and read what people send.
order: 3
start: your-first-site
feature: forms-and-workflows, the-inbox
way: back-office
pair: a-contact-form
---

You will say what a form asks, make the form, put it on the home page, and read what people send, all in the back office.

## Get the page ready

### Let the page show a form

A page shows a form through its view, which is code. Stop the site with Ctrl+C, give the page a field that picks a form, and start it again.

```sh
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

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

```sh
bun start
```

> You'll see the site start, with a new password to note. Sign in to the back office with it.

## Make the form

### Say what it asks

Open **Site**. At the end of the menu under it, choose the plus, **New workspace**. Name it *Contact form* and choose **Create**. Then open **Components**. From the actions beside **Content types**, choose **New content type…**, then **Form**, and name it *Contact message*.

Choose **Add a field** for each question: *Name*, with the data type **Textstring**; *Email*, with **Email address**; and *Message*, with **Textarea**. Tick **Mandatory** on each, and choose **Submit**. Then choose **Save**.

> You'll see the three fields in the order a visitor meets them, each marked *Required*.

### Make the form from it

From the actions beside **Forms**, choose **New form**. Name it *Contact us*, choose the type **Contact message**, leave **Action** at **Keep the entries**, and choose **Create**.

> You'll see the form's code, and a panel beside it with its type, *Keep the entries*, *0 entries* and its three fields.

### Give it your own words

In the code, change *Thank you.* to *Thank you. We'll write back once the bread is out.*, and choose **Save**.

> You'll see *Saved to Contact form*. A field you take out of the code is marked *Not placed* in the panel.

## Show it

### Put it on the page

Open **Content**, then **Home**. Under **Contact form**, choose *Contact us*, and choose **Save**. Choose **Publish** beside the workspace's name, then **Publish** on the page that opens: the form and the page go live together.

> You'll see the form at <http://localhost:8080/>. Fill it in and send it, and the page says your thank-you.

## Read what comes in

### Find the entry

Open the **Inbox**, choose **Form entries**, then **Everything**. In place of **All forms**, choose *Contact us*.

> You'll see the entry you sent, in a table. Choose it to read the whole message. The *1 entry* link in the form's panel opens the same table.

### Where next

[Forms](/docs/guides/forms/) covers every kind of question, steps, conditions, and sending an e-mail when a form comes in.
