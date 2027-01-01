---
title: Páginas solo para miembros en el panel
summary: Reserva una página para los miembros de un grupo que hayan iniciado sesión, con una página de inicio de sesión para los demás.
---

Los miembros son las personas que inician sesión en tu sitio, no en su panel. Crearás un grupo de miembros, una página que solo ellos pueden ver y una página de inicio de sesión para los demás.

## Prepara el sitio

### Añade un tipo de miembro y una página de inicio de sesión

Los datos que tiene un miembro y la página en la que inicia sesión son código. Detén el sitio con Ctrl+C, añade ambos y permite que haya páginas debajo de la página de inicio.

```sh
bunx crombolo types new member-type member --name Member
bunx crombolo types update member --at-root
bunx crombolo types new content-type signInPage --name "Sign-in page" --workspace "My changes" --new
bunx crombolo types update contentPage --allow-child contentPage --allow-child signInPage \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `added the member type "Member"` y después `created components/content-types/signInPage.tsx`.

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

```sh
bun start
```

> Verás que el sitio arranca, con una contraseña nueva que anotar. Inicia sesión en el panel con ella.

## Prepáralo

### Crea un grupo

Abre **Members**, luego **Member Groups**, y elige **Create**. Llámalo *Customers* y elige **Save**.

> Verás *Customers* entre los grupos de miembros.

### Añade las páginas

Abre **Site**. Al final del menú que hay debajo, elige el signo más, **New workspace**. Llámalo *Members* y elige **Create**. Después, en **Content**, crea debajo de **Home** una **Sign-in page** llamada *Sign in* y una **Page** llamada *Members*, cada una con su título, y elige **Save** en cada una.

> Verás *Sign in* y *Members* debajo de **Home**.

### Reserva la página para los miembros

Abre *Members* y, en sus acciones, elige **Public Access**. Elige **Group based protection**, luego **Next**, y elige el grupo **Customers**. En **Login Page** elige *Sign in*, en **Error Page** elige *Home*, y elige **Setup**. Después elige **Publish** junto al nombre del espacio de trabajo y **Publish** en la página que se abre.

> Verás *Public access setting created*. A quien no haya iniciado sesión se le muestra la página de inicio de sesión, y a un miembro de fuera del grupo, la página de inicio.

### Añade un miembro

Abre **Members**, luego **Members** en su menú, y elige **Create Member**. Ponle el nombre *Ana Lee*, con ana@example.com como **Username** y **Email**, una contraseña que anotes y, en **Member Group**, **Customers**. Elige **Save**.

> Verás a *Ana Lee* entre los miembros.

## Míralo en el sitio

### Inicia sesión como miembro

Abre <http://localhost:8080/members>.

> Verás el formulario de inicio de sesión, en la propia dirección de los miembros. Inicia sesión como ana@example.com con la contraseña que le diste a Ana, y la misma dirección mostrará la página de miembros.

### Y ahora qué

[Tipos de contenido](/docs/guides/schema-as-code/) explica cómo dar a los miembros campos propios, y [Configuración](/docs/guides/configuration/) cómo pueden iniciar sesión con Entra u otro proveedor de identidad.
