---
title: Forms
summary: Describe a form's data, its layout and what sending it does, show it on a page, and read what people send.
order: 3
---

A form is made of three things, each a file you commit:

- **a type** says what it asks, as a page type says what a page holds;
- **a component** draws it, with markup of your own;
- **an action** says what sending it does. Without one, what people send is kept.

What people send is content: each environment's database keeps its own, and people read it in the back office's **Inbox**.

## A first form

```sh
bunx crombolo types new tableBooking --kind form --name "Table booking" \
  --workspace "My changes" --new
bunx crombolo types property add tableBooking guests --type numeric --name Guests --mandatory --min 1 --max 20 \
  --workspace "My changes" --new
bunx crombolo forms new tableBookings --type tableBooking --name "Table bookings" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

A new form's type starts with a name and an e-mail address. `forms new` writes `components/forms/tableBookings.tsx`, which draws each question in turn and then a button. `forms list` lists every form, with its type, its action and how many entries it holds, and `forms show tableBookings` shows one.

The back office makes the same files: **New content type…**, then **Form**, for the type, and **New form** for the form, both under **Components**.

## What it asks

Each question is a property of the type, and its data type decides what a visitor fills in:

| Data type | A visitor gets | It takes |
| --- | --- | --- |
| `textstring`, `textarea`, `email` | a box, a larger box, an e-mail address | `--maxlength` |
| `numeric` | a number | `--min`, `--max`, `--step` |
| `datePicker` | a date | `--min`, `--max` |
| `trueFalse` | a tick box | |
| `dropdown`, `radiobox`, `checkboxList` | a list to choose from | `--choice` for each |
| `upload` | a file to send | `--accept`, `--max-size-kb`, `--multiple` |

```sh
bunx crombolo types property add tableBooking occasion --type dropdown --name Occasion \
  --choice Birthday --choice Business --workspace "My changes" --new
bunx crombolo types property add tableBooking allergies --type textarea --name Allergies --sensitive \
  --workspace "My changes" --new
bunx crombolo types property update tableBooking guests --name "How many of you?" \
  --workspace "My changes" --new
bunx crombolo types property move tableBooking allergies --after guests \
  --workspace "My changes" --new
bunx crombolo types property rename tableBooking allergies diet --workspace "My changes" --new
bunx crombolo types property remove tableBooking diet --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Any question takes `--mandatory`, `--autocomplete` for what a browser fills in, and `--sensitive` for an answer only people allowed to see sensitive answers can read. A sensitive answer is in no list, and is left out of e-mails unless the code asks for it. `types property update` also takes `--regex` for what an answer must match, and `--mandatory-message` and `--regex-message` for your own words. A list's choices can be a page's child pages, with `--choices-from-page`, or a dictionary item's, with `--choices-from-dictionary`.

An installed extension may add kinds of question of its own, each used as any data type is.

`types update` sets what goes for the whole form:

```sh
bunx crombolo types update tableBooking --minimum-submit-seconds 3 --max-entries 500 \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

A form sent sooner than the first is kept as spam, and once it holds as many entries as the second it takes no more.

## Conditions

```sh
bunx crombolo types property add tableBooking company --type textstring --name Company --mandatory \
  --show-when occasion=Business --workspace "My changes" --new
bunx crombolo types property update tableBooking company --show-always \
  --workspace "My changes" --new
bunx crombolo types property update tableBooking company --show-when occasion=Business \
  --show-when "guests>6" --when-any --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

`--show-when` asks a question only when one before it has that answer: `field=value`, or with `!=`, `>` or `<`. Give several for all of them, and add `--when-any` for any of them. `--hide-when` is the other way round, and `--show-always` takes the condition away. A question that isn't asked is never kept, whatever is sent.

The page's view needs one line for a question to come and go as a visitor answers, and for steps:

```tsx
<script src="/crombolo/forms.js" defer></script>
```

## How it looks

The form's file is a component. `{fields.name}` draws a question whole: its label, its help, its box and what is wrong with the answer. Put your own markup around them:

```tsx
import { defineForm, FormStep } from '@crombolo/crombolo'
import { book } from '../actions/bookings.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const TableBookings = defineForm(
  { name: 'Table bookings', type: tableBooking, action: book },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you. We'll write to you about your table.</p>
    ) : (
      <>
        <FormStep title="You">
          <div class="row">
            {fields.name}
            {fields.email}
          </div>
        </FormStep>
        <FormStep title="Your visit">
          {fields.guests}
          {fields.occasion}
          {fields.company}
        </FormStep>
        {submit('Book')}
      </>
    ),
)
```

- **Steps.** Each `<FormStep>` is shown on its own, and checked by the server before the next. A step whose questions are all hidden is skipped. Without the script, or without JavaScript, the whole form shows at once.
- **A box of your own.** `fields.email.label`, `.input` and `.error` are the parts of a question, to place one by one.
- **Nothing is lost.** A mandatory question the markup leaves out is drawn after it, and `components check` names it.
- **One look for every form.** A form with no markup is drawn by `components/forms/default.tsx`, where the site has one.

## What it does

`formAction` makes the action a form is sent to. It runs once the answers have been checked, and is given them typed:

```ts
// components/actions/bookings.ts
import { formAction } from '@crombolo/crombolo/server'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const book = formAction(tableBooking, async (entry, { site }) => {
  const { email, guests } = entry.values
  if (guests > 12) return entry.refuse({ guests: 'Ring us for a table for more than twelve.' })
  await site().email.send({
    to: 'bookings@example.com',
    replyTo: email,
    subject: `A table for ${guests}`,
    entry,
  })
  await site().http.post('https://crm.example/bookings', entry)
  return entry.accept()
})
```

- `entry.accept()` keeps the entry and shows the thank-you. `entry.accept({ redirectTo: '/thanks' })` sends the visitor to a page instead.
- `entry.refuse()` keeps nothing, and shows what is wrong beside the question, with everything the visitor typed.
- **E-mails and posts wait** until the action has finished, and a refused form sends none. They are sent in the background and tried again if the other end is down. One that never gets there is listed in **Settings**, then **Background jobs**.
- **Trying it** sends nothing and keeps nothing:

```sh
bunx crombolo components intercept bookings.book name=Ada email=ada@example.com guests=4
```

`forms new` takes the action with `--action bookings.book`.

## Waiting for approval

```sh
bunx crombolo types update tableBooking --requires-approval --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Each entry now waits in the Inbox until someone approves or rejects it. What each decision does is a function beside the action:

```ts
// components/actions/bookingDecisions.ts
import { onApproved, onRejected } from '@crombolo/crombolo/server'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const booked = onApproved(tableBooking, (entry, { site }) =>
  site().email.send({
    to: entry.values.email,
    subject: 'Your table is booked',
    body: `We look forward to seeing you, ${entry.values.name}.`,
  }),
)

export const turnedDown = onRejected(tableBooking, (entry, { site }) =>
  site().email.send({
    to: entry.values.email,
    subject: 'About your table',
    body: `Sorry, ${entry.values.name}: we have no table for you this time.`,
  }),
)
```

They run in the background. One that keeps failing says so on the entry, with **Try again** beside it. Neither runs for an entry marked as spam. [An application form](/docs/walkthroughs/an-application-form/) builds one from start to finish.

## On a page

A component draws a form by its name, `<TableBookings />`. To let editors choose which form a page shows, give the page a property that picks one:

```sh
bunx crombolo types property add contentPage bookingForm --type formPicker --name "Booking form" \
  --workspace "My changes" --new
bunx crombolo content update "/Home/Visit us" --set bookingForm=tableBookings \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

The view draws whichever was picked:

```tsx
<Form form={model.value('bookingForm')} />
```

Editors can write the words around a form too. Put a `formPicker` in a block type of your own, with a property for each of the words, and hand them to the form:

```tsx
<Form form={content.value('form')} values={{ button: content.text('button') }} />
```

The form lists the values it takes, `values: ['button']`, and says what to use where an editor leaves one empty: `submit(values.button || 'Book')`. The action has them as `entry.given`. A visitor can't change one, or read one the form doesn't draw.

## Forms for members

A form may be over a member type, to sign people up or let them change what the site holds about them. It names each thing it asks, and takes nothing else, whatever is sent:

```sh
bunx crombolo forms new signUp --type member --field name --field email --field password --action account.signUp \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

A password is held to the site's rules, handed to the action and kept nowhere else. [A sign-up form](/docs/walkthroughs/a-sign-up-form/) builds this one.

## What people sent

```sh
bunx crombolo login
bunx crombolo entries list tableBookings --state submitted
bunx crombolo entries show <id>
bunx crombolo entries approve --id <id>
bunx crombolo entries export tableBookings --out bookings.csv
bunx crombolo entries delete --all-forms --where email=ada@example.com --dry-run
```

Entries are read as you, so sign in first. `entries list` with no form lists every form's, and `--page "/Home/Visit us"` only those sent from that page. `entries delete` without `--dry-run` deletes them, with every copy of their answers: the way to answer someone who asks for their details to be erased.

## Removing a form

```sh
bunx crombolo forms remove tableBookings --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

A form a page picks or a component draws is not removed until nothing does. Its entries are kept.

Every command here that changes a type or removes a form takes `--dry-run`, to say what would change and change nothing.

## Forms from before 0.109

Forms used to be kept as `components/forms/<name>.form.ts`, with handlers for what sending one did. They aren't read now. Update the packages, then convert the site with one command before you start it:

```sh
bunx crombolo upgrade check          # each form, and what it becomes
bunx crombolo upgrade check --fix
```

Entries stay where they are. A form that can't be converted whole is left as it was, with the reason and what to write.

## Where next

- [A contact form](/docs/walkthroughs/a-contact-form/), a step at a time.
- [Users and groups](/docs/guides/users-and-groups/): who reads the entries.
- The [`types` and `forms`](/docs/reference/command-line/types/) commands and the [`entries`](/docs/reference/command-line/content/) commands, with every flag.
