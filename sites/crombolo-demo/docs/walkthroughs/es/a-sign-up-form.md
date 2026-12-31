---
title: Un formulario de registro
summary: Deja que los visitantes creen su propia cuenta y rechaza un correo que ya tiene una.
---

Hasta ahora añadías tú a los miembros de la panadería. Dejarás que los visitantes se registren debajo del formulario de inicio de sesión, con una contraseña que eligen ellos.

## Escríbelo

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Indica qué hace el registro

Un formulario se envía a una acción: código de tu sitio. Esta crea un miembro del tipo que tiene el sitio. Si se rechaza, el formulario dice por qué junto a la pregunta.

```ts components/actions/account.ts
import { formAction } from '@crombolo/crombolo/server'
import { member } from '../../schema/member-types/member.type.ts'

export const signUp = formAction(member, async (entry, { site }) => {
  const { name, email = '' } = entry.values
  return await site().members.register({ type: 'member', name, email, password: entry.password })
})
```

> Todavía no verás nada: ningún formulario se envía a ella.

### Crea el formulario

Crea un formulario que pida el nombre, el correo y la contraseña de un miembro, y ningún otro dato de los que tiene.

```sh
bunx crombolo forms new signUp --type member --name "Sign up" \
  --field name --field email --field password --action account.signUp \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `created components/forms/signUp.tsx`. `bunx crombolo forms show signUp` muestra qué pide y adónde se envía.

### Dale sus palabras

Di qué hacer cuando la cuenta esté creada, ya que registrarse no inicia la sesión.

```tsx components/forms/signUp.tsx
import { defineForm } from '@crombolo/crombolo'
import { member } from '../../schema/member-types/member.type.ts'
import { signUp } from '../actions/account.ts'

export const SignUp = defineForm(
  { name: 'Sign up', type: member, fields: ['name', 'email', 'password'], action: signUp },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Your account is ready. Sign in with your e-mail address and password.</p>
    ) : (
      <>
        {fields.name}
        {fields.email}
        {fields.password}
        {submit('Sign up')}
      </>
    ),
)
```

> Todavía no verás nada: ninguna página lo dibuja.

## Úsalo

### Ponlo en la página de inicio de sesión

Dibújalo debajo del formulario de inicio de sesión y saluda a quien ya haya iniciado sesión.

```tsx components/content-types/signInPage.tsx
import { type PageProps, SignInForm } from '@crombolo/crombolo'
import { SignUp } from '../forms/signUp.tsx'
import type { signInPage } from './signInPage.type.ts'

export default function SignInPage({ model, member, culture }: PageProps<typeof signInPage>) {
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <h1>{model.text('title')}</h1>
        {member ? (
          <p>You are signed in as {member.name}.</p>
        ) : (
          <>
            <SignInForm />
            <h2>New here?</h2>
            <SignUp />
          </>
        )}
      </body>
    </html>
  )
}
```

> Todavía no verás nada: la vista se comprueba al arrancar el sitio.

### Regístrate

Arranca el sitio de nuevo, con una contraseña nueva que anotar.

```sh
bun start
```

Abre <http://localhost:8080/sign-in> y regístrate como Ben Ito, con ben@example.com y una contraseña de diez caracteres o más.

> Verás que la cuenta está lista. Inicia sesión con ella, y la página saluda a Ben.

### Prueba con un correo que ya tiene cuenta

En una ventana privada, regístrate otra vez con ana@example.com.

> Verás "Another member has that e-mail address." junto al correo, y lo que has escrito sigue ahí.

## Dale acceso

### Añade a Ben al grupo

Un miembro nuevo no está en ningún grupo, así que Ben todavía no puede ver la página de miembros. En otra terminal, añade a Ben a los clientes de la panadería.

```sh
bunx crombolo members groups add ben@example.com Customers
```

> Verás que Ben `is in Customers now`. Ahora <http://localhost:8080/members> se abre con su cuenta.

### Y ahora qué

En [Un formulario de solicitud](/docs/walkthroughs/an-application-form/), alguien de la panadería decide primero. [Probar sin enviar nada](/docs/walkthroughs/try-it-without-sending-anything/) evita que una prueba cree miembros de verdad.
