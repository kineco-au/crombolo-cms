---
title: Un formulario de solicitud
summary: Recibe solicitudes de cuenta comercial en tres pasos, aprueba una en la bandeja de entrada y convierte en miembro a quien la envió.
---

Las cafeterías y las tiendas compran el pan de la panadería con una cuenta comercial. Crearás el formulario con el que la solicitan, avisarás al equipo cuando llegue una y convertirás en miembro a cada solicitante que alguien apruebe.

## Haz las preguntas

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Indica qué pregunta

Crea un tipo para el formulario y añade sus preguntas al nombre y al correo con los que empieza. Los datos de la empresa solo se piden a las empresas.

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

> Verás `added the form's type "Trade application"` y después cada pregunta que gana. Las dos de la empresa dicen `asked when applyingAs equals A business`.

### Haz que alguien decida

Haz que cada solicitud espere a que alguien la apruebe o la rechace.

```sh
bunx crombolo types update tradeApplication --requires-approval --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `entries wait for approval`.

## Crea el formulario

### Avisa al equipo

Escribe la acción a la que se envía el formulario. Envía las respuestas por correo al equipo, de modo que al responder se escriba al solicitante, y guarda la solicitud.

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

> Todavía no verás nada: ningún formulario se envía a ella.

### Haz el formulario

Crea el formulario a partir del tipo y de la acción.

```sh
bunx crombolo forms new tradeAccount --type tradeApplication --name "Trade account" --action trade.apply \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `created components/forms/tradeAccount.tsx`.

### Ponlo en tres pasos

Envuelve las preguntas en pasos, que se muestran de uno en uno.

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

> Todavía no verás nada: ninguna página lo dibuja.

### Dale una página

Deja que una página elija un formulario y crea una que elija este. El script de la vista muestra los pasos de uno en uno y pide los datos de la empresa solo cuando corresponde.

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

> Verás `made /Home/Trade account (Page)` y después `published`.

## Di qué hace la aprobación

### Crea su cuenta de miembro

Escribe lo que se ejecuta cuando se aprueba una solicitud. Crea un miembro con los datos del solicitante, lo añade a los clientes de la panadería y le explica por correo cómo elegir una contraseña.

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

> Todavía no verás nada. Quien ya sea miembro conserva la cuenta que tiene.

### Añade una página para elegir una contraseña

Crea una página que pida un correo y envíe un enlace, y que guarde la contraseña cuando se abra el enlace.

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

> Verás `made /Home/Password (Password page)` y después `published`.

### Dale al sitio una cuenta propia

Lo que hace la aprobación se ejecuta en segundo plano, cuando nadie ha iniciado sesión, así que el sitio necesita una cuenta que pueda cambiar miembros. Crea un grupo para ella y arranca el sitio.

```sh
bunx crombolo users groups new siteCode --name "Site code" --section members
bun start
```

En el panel, abre **Settings**, luego **Service accounts**, y elige **New service account**. Llámala *Site code*, marca el grupo **Site code** y elige **Create**. Después elige **Add a client id**.

> Verás un identificador de cliente y un secreto. Copia el identificador. El secreto no hace falta aquí.

### Nómbrala en los ajustes del sitio

Detén el sitio, nombra la cuenta por su identificador de cliente e indica a qué grupo puede añadir personas y en qué página se elige una contraseña.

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

> Verás que el sitio arranca, con una contraseña nueva que anotar.

## Di que sí a alguien

### Envía una solicitud

Abre <http://localhost:8080/trade-account> y envía una solicitud como Ben Ito, con ben@example.com. Elige **A business** y **Next**, vuelve atrás, elige **A sole trader** y sigue adelante.

> Verás el paso de la empresa si eliges una empresa, y pasarás directamente al pedido si trabajas por tu cuenta. Envíala, y la terminal dice `E-mail to trade@riverside.example: Ben Ito would like a trade account`: un sitio en tu propio ordenador nombra ahí sus correos y no envía ninguno.

### Apruébala

En el panel, abre el **Inbox** y elige la solicitud de Ben. Lee las respuestas y elige **Approve**.

> Verás *Approved.* Poco después, la terminal dice `E-mail to ben@example.com: Your trade account is open`. `bunx crombolo members show ben@example.com` muestra a Ben entre los clientes.

> **¿Dice *Approved, but the next step failed*?** El motivo está al lado. Corrígelo y elige **Try again**.

### Elige una contraseña e inicia sesión

El correo lleva a Ben a la página de la contraseña. Como Ben, abre <http://localhost:8080/password>, pide un enlace y abre la dirección que muestra la terminal. Elige una contraseña e inicia sesión con ella.

> Verás la página de miembros: Ben ya es cliente.

### Y ahora qué

[Formularios](/docs/guides/forms/) explica qué puede hacer un rechazo y todos los tipos de pregunta. [Configuración](/docs/guides/configuration/) prepara un proveedor que envíe los correos en el sitio publicado.
