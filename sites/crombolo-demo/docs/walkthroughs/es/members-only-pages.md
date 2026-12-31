---
title: Páginas solo para miembros
summary: Reserva una página para los miembros de un grupo que hayan iniciado sesión, con una página de inicio de sesión para los demás.
---

Los miembros son las personas que inician sesión en tu sitio, no en su panel. Crearás un grupo de miembros, una página que solo ellos pueden ver y una página de inicio de sesión para los demás.

## Prepáralo

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Añade un tipo de miembro y un grupo

Indica qué datos tiene un miembro y crea un grupo para los clientes de la panadería.

```sh
bunx crombolo types new member-type member --name Member
bunx crombolo members groups new Customers
```

> Verás `added the member type "Member"` y después `made the member group Customers`.

### Añade las páginas

Crea un tipo para la página de inicio de sesión y pon después, debajo de la página de inicio, una página de inicio de sesión y una página para miembros.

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

> Verás `created components/content-types/signInPage.tsx`, y después `made /Home/Sign in (Sign-in page)` y `made /Home/Members (Page)`, cada uno seguido de `published`.

### Reserva la página para los miembros

Deja que solo el grupo Customers vea la página de miembros. A quien no haya iniciado sesión se le muestra la página de inicio de sesión, y a un miembro de fuera del grupo, la página de inicio.

```sh
bunx crombolo content access set /Home/Members --group Customers --login-page "/Home/Sign in" --no-access-page /Home \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `/Home/Members is now for Customers.` `bunx crombolo content access show /Home/Members` muestra quién puede verla.

### Añade un miembro

Añade un cliente, con una contraseña creada para su cuenta.

```sh
bunx crombolo members new ana@example.com --type member --name "Ana Lee" --group Customers --password
```

> Verás `made Ana Lee <ana@example.com>, a member`, y después su contraseña y `(shown once)`. Anótala: no se vuelve a mostrar.

## Muéstralo

### Muestra el formulario de inicio de sesión

Cambia la vista de la página de inicio de sesión para que dibuje el formulario. Una vez dentro, cada miembro vuelve a la página que había pedido.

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

> Todavía no verás nada: la vista se comprueba al arrancar el sitio.

### Míralo en el sitio

Arranca el sitio de nuevo, con una contraseña nueva que anotar.

```sh
bun start
```

> Verás el formulario de inicio de sesión en <http://localhost:8080/members>, en la propia dirección de los miembros. Inicia sesión como ana@example.com con la contraseña que anotaste para Ana, y la misma dirección mostrará la página de miembros.

### Y ahora qué

[Tipos de contenido](/docs/guides/schema-as-code/) explica cómo dar a los miembros campos propios, y [Configuración](/docs/guides/configuration/) cómo pueden iniciar sesión con Entra u otro proveedor de identidad.
