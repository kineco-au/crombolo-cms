---
title: Probar sin enviar nada
summary: Prueba un formulario que envía correos y crea cuentas, sin que se envíe nada ni se cree a nadie.
---

Fuera del sitio publicado, un correo se retiene por sí solo, pero una acción sigue guardando lo que guarda. Envuélvela, y una prueba muestra lo que habría hecho en lugar de hacerlo. Lo harás con un formulario de registro.

## Retén lo que hace

### Escribe el registro

Escribe una acción que cree un miembro y le envíe una bienvenida.

```ts components/actions/account.ts
import { type ActionContext, ok } from '@crombolo/crombolo/routes'

export async function register(form: FormData, { site }: ActionContext) {
  const email = String(form.get('email') ?? '')
  const made = await site().members.register({
    email,
    name: String(form.get('name') ?? ''),
    password: String(form.get('password') ?? ''),
  })
  if (!made.isOk()) return made
  await site().email.send({
    to: email,
    subject: 'Welcome to Riverside Bakery',
    body: 'Your account is ready.',
  })
  return ok({ email })
}
```

> Todavía no verás nada: ninguna página usa la acción.

### Mira qué se retiene ya

Muestra las acciones del sitio.

```sh
bunx crombolo components list --actions
```

> Verás `account.register`, con *Send an email*: un correo enviado con `site().email` solo sale del sitio publicado. El miembro no aparece, así que una prueba en el sitio de un espacio de trabajo crearía uno de verdad.

### Retén la acción entera

Envuelve la acción en `interceptable`, para que se retenga también el miembro que crea.

```ts components/actions/account.ts
import { interceptable, ok } from '@crombolo/crombolo/server'

export const register = interceptable(async (form: FormData, { site }) => {
  const email = String(form.get('email') ?? '')
  const made = await site().members.register({
    email,
    name: String(form.get('name') ?? ''),
    password: String(form.get('password') ?? ''),
  })
  if (!made.isOk()) return made
  await site().email.send({
    to: email,
    subject: 'Welcome to Riverside Bakery',
    body: 'Your account is ready.',
  })
  return ok({ email })
})
```

> Todavía no verás nada: ninguna página usa la acción.

> **¿La tuya llama a otro servicio con `fetch`?** Esa llamada sigue siendo real. Envuélvela también, con palabras que digan qué hace: `await interceptable('Tell the courier', async () => { await fetch(url) })`.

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

> Verás una tarjeta, **Intercepted, not performed**, con "Register a member" y "Send an email". No se ha enviado nada. **See the email** abre el que habría recibido Ben.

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
