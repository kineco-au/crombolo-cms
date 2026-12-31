---
title: Members-only pages
summary: Keep a page for signed-in members of a group, with a sign-in page for everyone else.
order: 12
start: your-first-site
feature: private-pages
way: command-line
pair: members-only-pages-in-the-back-office
---

Members are the people who sign in to your site, not its back office. You will make a group of them, a page only they can see, and a sign-in page for everyone else.

## Set it up

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Add a kind of member, and a group

Say what a member holds, and make a group for the bakery's customers.

```sh
bunx crombolo types new member-type member --name Member
bunx crombolo members groups new Customers
```

> You'll see `added the member type "Member"`, then `made the member group Customers`.

### Add the pages

Make a type for the sign-in page, then put a sign-in page and a members' page beneath the home page.

```sh
bunx crombolo types new content-type signInPage --name "Sign-in page" --workspace "My changes" --new
bunx crombolo types update contentPage --allow-child contentPage --allow-child signInPage \
  --workspace "My changes" --new
bunx crombolo content new "/Home/Sign in" --type signInPage --set title="Sign in" \
  --workspace "My changes" --new
bunx crombolo content new /Home/Members --type contentPage --set title=Members \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `created components/content-types/signInPage.tsx`, then `made /Home/Sign in (Sign-in page)` and `made /Home/Members (Page)`, each followed by `published`.

### Keep the page for members

Let only the Customers group see the members' page. Anyone not signed in gets the sign-in page, and a member outside the group the home page.

```sh
bunx crombolo content access set /Home/Members --group Customers --login-page "/Home/Sign in" --no-access-page /Home \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `/Home/Members is now for Customers.` `bunx crombolo content access show /Home/Members` shows who may see it.

### Add a member

Add a customer, with a password made for them.

```sh
bunx crombolo members new ana@example.com --type member --name "Ana Lee" --group Customers --password
```

> You'll see `made Ana Lee <ana@example.com>, a member`, then their password and `(shown once)`. Note it: it isn't shown again.

## Show it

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

> You'll see nothing yet: the view is checked when the site starts.

### See it served

Start the site again, with a new password to note.

```sh
bun start
```

> You'll see the sign-in form at <http://localhost:8080/members>, at the members' own address. Sign in as ana@example.com with the password you noted for Ana, and the same address shows the members' page.

### Where next

[Content types](/docs/guides/schema-as-code/) covers giving members fields of their own, and [Configuration](/docs/guides/configuration/) signing them in through Entra or another identity provider.
