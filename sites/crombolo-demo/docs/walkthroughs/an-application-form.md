---
title: An application form
summary: Take applications for a trade account in three steps, approve one in the Inbox, and have the applicant become a member.
order: 26
start: members-only-pages
feature: forms-and-workflows, the-inbox
way: command-line
---

Cafés and shops buy the bakery's bread through a trade account. You will build the form they apply with, tell the team when one comes in, and make a member of each applicant someone approves.

## Ask the questions

### Stop the site

Press Ctrl+C in the terminal running the site, so the next commands can change it.

> You'll see the site stop, and the prompt return.

### Say what it asks

Make a type for the form, and add its questions to the name and e-mail address it starts with. Only a business is asked for its company.

```sh
bunx crombolo types new tradeApplication --kind form --name "Trade application" \
  --workspace "My changes" --new
bunx crombolo types property add tradeApplication applyingAs --type radiobox --name "Applying as" \
  --mandatory --choice "A business" --choice "A sole trader" --workspace "My changes" --new
bunx crombolo types property add tradeApplication company --type textstring --name "Company name" \
  --mandatory --autocomplete organization --show-when "applyingAs=A business" \
  --workspace "My changes" --new
bunx crombolo types property add tradeApplication companyNumber --type textstring --name "Company number" \
  --mandatory --show-when "applyingAs=A business" --workspace "My changes" --new
bunx crombolo types property add tradeApplication loaves --type numeric --name "Loaves a week" \
  --mandatory --min 20 --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `added the form's type "Trade application"`, then each question it gains. Both of the company's questions say `asked when applyingAs equals A business`.

### Have someone decide

Have each application wait until someone approves or rejects it.

```sh
bunx crombolo types update tradeApplication --requires-approval --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `entries wait for approval`.

## Build the form

### Tell the team

Write the action the form is sent to. It e-mails the answers to the team, so that a reply goes to the applicant, and keeps the application.

```ts components/actions/trade.ts
import { formAction } from '@crombolo/crombolo/server'
import { tradeApplication } from '../content-types/tradeApplication.type.ts'

export const apply = formAction(tradeApplication, async (entry, { site }) => {
  const { name, email } = entry.values
  await site().email.send({
    to: 'trade@riverside.example',
    replyTo: email,
    subject: `${name} would like a trade account`,
    entry,
  })
  return entry.accept()
})
```

> You'll see nothing yet: no form is sent to it.

### Make the form

Make the form from the type and the action.

```sh
bunx crombolo forms new tradeAccount --type tradeApplication --name "Trade account" --action trade.apply \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> You'll see `created components/forms/tradeAccount.tsx`.

### Put it in three steps

Wrap the questions in steps, one shown at a time.

```tsx components/forms/tradeAccount.tsx
import { defineForm, FormStep } from '@crombolo/crombolo'
import { apply } from '../actions/trade.ts'
import { tradeApplication } from '../content-types/tradeApplication.type.ts'

export const TradeAccount = defineForm(
  { name: 'Trade account', type: tradeApplication, action: apply },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you. We'll e-mail you once we have read it.</p>
    ) : (
      <>
        <FormStep title="You">
          {fields.name}
          {fields.email}
          {fields.applyingAs}
        </FormStep>
        <FormStep title="Your company">
          {fields.company}
          {fields.companyNumber}
        </FormStep>
        <FormStep title="Your order">{fields.loaves}</FormStep>
        {submit('Apply')}
      </>
    ),
)
```

> You'll see nothing yet: no page draws it.

### Give it a page

Let a page pick a form, and make one that picks this. The script in the view shows one step at a time, and asks for a company only when it applies.

```sh
bunx crombolo types property add contentPage form --type formPicker --name Form \
  --workspace "My changes" --new
bunx crombolo content new "/Home/Trade account" --type contentPage --set title="Trade account" \
  --set form=tradeAccount --workspace "My changes" --new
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
        <Form form={model.value('form')} />
        <script src="/crombolo/forms.js" defer></script>
      </body>
    </html>
  )
}
```

> You'll see `made /Home/Trade account (Page)`, then `published`.

## Say what approving does

### Make them a member

Write what runs when an application is approved. It makes the applicant a member, adds them to the bakery's customers, and e-mails them how to set a password.

```ts components/actions/tradeApproved.ts
import { onApproved } from '@crombolo/crombolo/server'
import { tradeApplication } from '../content-types/tradeApplication.type.ts'

const SITE = process.env.CROMBOLO_APPLICATION_URL ?? 'http://localhost:8080'

export const applyApproved = onApproved(tradeApplication, async (entry, { site }) => {
  const { name, email } = entry.values
  const known = await site().members.byEmail(email)
  const account = known.isOk()
    ? known
    : await site().members.register({ type: 'member', name, email })
  if (!account.isOk()) return account
  const joined = await site().members.addToGroups(account.value.key, ['Customers'])
  if (!joined.isOk()) return joined
  return await site().email.send({
    to: email,
    subject: 'Your trade account is open',
    body: `Hello ${name}. Set a password at ${SITE}/password, then sign in at ${SITE}/members.`,
  })
})
```

> You'll see nothing yet. Someone who is a member already keeps the account they have.

### Add a page for setting a password

Make a page that asks for an e-mail address and sends a link, and sets the password when the link is followed.

```sh
bunx crombolo types new content-type passwordPage --name "Password page" \
  --workspace "My changes" --new
bunx crombolo types update contentPage --allow-child passwordPage --workspace "My changes" --new
bunx crombolo content new /Home/Password --type passwordPage --set title="Set a password" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

```tsx components/content-types/passwordPage.tsx
import { ForgotPasswordForm, type PageProps, ResetPasswordForm } from '@crombolo/crombolo'
import type { passwordPage } from './passwordPage.type.ts'

export default async function PasswordPage({ model, searchParams }: PageProps<typeof passwordPage>) {
  const { token, memberResetSent, memberResetFailed } = await searchParams
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        {memberResetSent ? <p>We have e-mailed you a link.</p> : null}
        {memberResetFailed ? <p>That didn't work. Try again, or ask for another link.</p> : null}
        {token ? (
          <ResetPasswordForm token={String(token)} returnUrl="/members" />
        ) : (
          <ForgotPasswordForm returnUrl="/password" />
        )}
      </body>
    </html>
  )
}
```

> You'll see `made /Home/Password (Password page)`, then `published`.

### Give the site an account of its own

What approving does runs in the background, when nobody is signed in, so the site needs an account that may change members. Make a group for it, then start the site.

```sh
bunx crombolo users groups new siteCode --name "Site code" --section members
bun start
```

In the back office, open **Settings**, then **Service accounts**, and choose **New service account**. Name it *Site code*, tick the group **Site code**, and choose **Create**. Then choose **Add a client id**.

> You'll see a client id and a secret. Copy the client id. The secret isn't needed here.

### Name it in the site's settings

Stop the site, name the account by its client id, and say which group it may add people to and which page sets a password.

```ts crombolo.config.ts
import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({
  siteName: 'Riverside Bakery',
  members: {
    actAs: '<your client id>',
    groups: { managed: ['Customers'] },
    resetPasswordPage: '/password',
  },
})
```

```sh
bun start
```

> You'll see the site start, with a new password to note.

## Say yes to someone

### Apply

Open <http://localhost:8080/trade-account> and apply as Ben Ito, with ben@example.com. Choose **A business** and **Next**, then go back, choose **A sole trader**, and go on.

> You'll see the company's step for a business, and go straight to the order as a sole trader. Send it, and the terminal says `E-mail to trade@riverside.example: Ben Ito would like a trade account`: a site on your own computer names its e-mails there, and sends none.

### Approve it

In the back office, open the **Inbox** and choose Ben's application. Read the answers, and choose **Approve**.

> You'll see *Approved.* In a moment the terminal says `E-mail to ben@example.com: Your trade account is open`. `bunx crombolo members show ben@example.com` shows Ben among the customers.

> **Does it say *Approved, but the next step failed*?** The reason is beside it. Put that right, and choose **Try again**.

### Set a password and sign in

The e-mail sends Ben to the password page. As Ben, open <http://localhost:8080/password>, ask for a link, and open the address the terminal shows. Choose a password, then sign in with it.

> You'll see the members' page: Ben is a customer now.

### Where next

[Forms](/docs/guides/forms/) covers what rejecting an entry can do, and every kind of question. [Configuration](/docs/guides/configuration/) sets up a provider to send the e-mails on the live site.
