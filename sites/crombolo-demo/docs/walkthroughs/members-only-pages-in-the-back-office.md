---
title: Members-only pages in the back office
summary: Keep a page for signed-in members of a group, with a sign-in page for everyone else.
order: 12
start: your-first-site
feature: private-pages
way: back-office
pair: members-only-pages
---

Members are the people who sign in to your site, not its back office. You will make a group of them, a page only they can see, and a sign-in page for everyone else.

## Get the site ready

### Add a kind of member, and a sign-in page

What a member holds, and the page that signs them in, are code. Stop the site with Ctrl+C, add both, and let pages sit beneath the home page.

```sh
bunx crombolo types new member-type member --name Member
bunx crombolo types update member --at-root
bunx crombolo types new content-type signInPage --name "Sign-in page" --workspace "My changes" --new
bunx crombolo types update contentPage --allow-child contentPage --allow-child signInPage \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `added the member type "Member"`, then `created components/content-types/signInPage.tsx`.

### Show the sign-in form

Change the sign-in page's view to draw the sign-in form. Once in, a member is taken back to the page they asked for.

```tsx components/content-types/signInPage.tsx
import { type PageProps, SignInForm } from '@crombolo/crombolo'
import type { signInPage } from './signInPage.type.ts'

export default function SignInPage({ model, culture }: PageProps<typeof signInPage>) {
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <h1>{model.text('title')}</h1>
        <SignInForm />
      </body>
    </html>
  )
}
```

```sh
bun start
```

> You'll see the site start, with a new password to note. Sign in to the back office with it.

## Set it up

### Make a group

Open **Members**, then **Member Groups**, and choose **Create**. Name it *Customers* and choose **Save**.

> You'll see *Customers* among the member groups.

### Add the pages

Open **Site**. At the end of the menu under it, choose the plus, **New workspace**. Name it *Members* and choose **Create**. Then, in **Content**, create a **Sign-in page** named *Sign in* beneath **Home**, and a **Page** named *Members*, each with its title, and choose **Save** on each.

> You'll see *Sign in* and *Members* beneath **Home**.

### Keep the page for members

Open *Members*, and from its actions choose **Public Access**. Choose **Group based protection**, then **Next**, and choose the group **Customers**. Under **Login Page** choose *Sign in*, under **Error Page** choose *Home*, and choose **Setup**. Then choose **Publish** beside the workspace's name, and **Publish** on the page that opens.

> You'll see *Public access setting created*. Anyone not signed in gets the sign-in page, and a member outside the group the home page.

### Add a member

Open **Members**, then **Members** in its menu, and choose **Create Member**. Name the member *Ana Lee*, with ana@example.com as **Username** and **Email**, a password you note, and the **Member Group** **Customers**. Choose **Save**.

> You'll see *Ana Lee* among the members.

## See it served

### Sign in as a member

Open <http://localhost:8080/members>.

> You'll see the sign-in form, at the members' own address. Sign in as ana@example.com with the password you gave Ana, and the same address shows the members' page.

### Where next

[Content types](/docs/guides/schema-as-code/) covers giving members fields of their own, and [Configuration](/docs/guides/configuration/) signing them in through Entra or another identity provider.
