---
title: Probar sin enviar nada
summary: Prueba un formulario que envía correos y crea cuentas, sin que se envíe nada ni se cree a nadie.
---

Fuera del sitio publicado, una acción sigue haciendo lo que hace: guarda y envía. Envuélvela, y una prueba muestra lo que habría hecho en lugar de hacerlo. Lo harás con un formulario de registro.

## Retén un correo

### Envuelve el correo

Crea una sola función para enviar un correo, envuelta en `interceptable`. Pon en ella la dirección y la clave de tu propio servicio de correo.

```ts components/lib/mail.ts
import { interceptable } from '@crombolo/crombolo/server'

export const sendMail = (to: string, subject: string, text: string) =>
  interceptable(
    'Send an email',
    async () => {
      await fetch('https://mail.example/send', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.MAIL_KEY}` },
        body: JSON.stringify({ to, subject, text }),
      })
    },
    { shows: { to, subject } },
  )
```

> Todavía no verás nada. Se enviará en el sitio publicado, y se retendrá en una vista previa o en el sitio de un espacio de trabajo.

### Retén la acción entera

Escribe el registro, también envuelto, para que se retenga además el miembro que crea.

```ts components/actions/account.ts
import { interceptable, ok } from '@crombolo/crombolo/server'
import { sendMail } from '../lib/mail.ts'

export const register = interceptable(async (form: FormData, { site }) => {
  const email = String(form.get('email') ?? '')
  const made = await site().members.register({
    email,
    name: String(form.get('name') ?? ''),
    password: String(form.get('password') ?? ''),
  })
  if (!made.isOk()) return made
  await sendMail(email, 'Welcome to Riverside Bakery', 'Your account is ready.')
  return ok({ email })
})
```

> Todavía no verás nada: ninguna página usa la acción.

### Mira qué está envuelto

Muestra las acciones del sitio.

```sh
bunx crombolo components list --actions
```

> Verás `account.register`, con lo que se intercepta, *Site and cart* y *Send an email*. `notes.save` dice *Nothing*: una prueba de esa acción es real.

## Pruébala desde la línea de comandos

### Ejecútala una vez

Ejecuta la acción con las respuestas que daría un visitante.

```sh
bunx crombolo components intercept account.register name="Ben Ito" email=ben@example.com password=a-long-password
```

> Verás "Register a member" y "Send an email", cada uno con su destinatario, y después `Nothing intercepted is stored or sent.`

## Pruébala en un sitio

### Ponla en la página de inicio de sesión

Añade un formulario de registro debajo del formulario de inicio de sesión.

```tsx components/content-types/signInPage.tsx
        <SignInForm />
        <h2>New here?</h2>
        <form action={account.register}>
          <label>Name <input name="name" /></label>
          <label>E-mail <input name="email" type="email" /></label>
          <label>Password <input name="password" type="password" /></label>
          <button>Sign up</button>
        </form>
```

> Todavía no verás nada. Añade `import * as account from '../actions/account.ts'` al principio del archivo.

### Regístrate como alguien nuevo

Abre un espacio de trabajo y busca la dirección de su sitio.

```sh
bunx crombolo workspace open "Sign-up"
bunx crombolo workspace address "Sign-up" --path /sign-in
```

Abre la dirección y regístrate como Ben.

> Verás una tarjeta, **Intercepted, not performed**, con "Register a member" y "Send an email". No se ha enviado nada.

### Sigue como Ben

Inicia sesión con el correo y la contraseña que has dado, y abre después la página de inicio.

> Verás el formulario para una nota, como cualquier miembro. Ben es un miembro temporal: existe durante tu visita y en ningún otro sitio.

### Mira qué ha creado tu visita

Muestra los registros temporales del espacio de trabajo.

```sh
bunx crombolo workspace records "Sign-up"
```

> Verás a Ben, como miembro. En el panel están en la página del espacio de trabajo, en **Temporary records**.

### Bórralos

Borra lo que ha creado tu visita.

```sh
bunx crombolo workspace records "Sign-up" --clear
```

> Verás `cleared 1 temporary record`. Si no los tocas, desaparecen una hora después de tu última visita.

### Y ahora qué

[Los comandos de components](/docs/reference/command-line/components/) también prueban una acción como un miembro con la sesión iniciada.
