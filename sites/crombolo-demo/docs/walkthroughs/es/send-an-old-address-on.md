---
title: Redirigir una dirección antigua
summary: Lleva a los visitantes de las direcciones de tu sitio anterior a las nuevas, probado antes de publicarlo y fácil de desactivar.
---

El middleware es código tuyo que se ejecuta en cada visita, antes de buscar la página o después. El sitio anterior de la panadería tenía sus páginas en `/shop`, y hay quien todavía guarda esas direcciones. Escribirás un middleware que lleve a la misma página sin esa parte, y lo probarás primero en un espacio de trabajo.

## Créalo en un espacio de trabajo

### Abre un espacio de trabajo

Abre un espacio de trabajo, para que no se redirija a nadie hasta que funcione.

```sh
bunx crombolo workspace open "Old addresses"
```

> Verás `opened "Old addresses"` y su clave.

### Crea el middleware

Crea en él un archivo para el middleware. `--stage request` lo ejecuta al principio, antes de buscar la página.

```sh
bunx crombolo components new middleware/oldShop --stage request --workspace "Old addresses"
```

> Verás `created components/middleware/oldShop.ts`. Está en el espacio de trabajo, no en la carpeta de tu sitio.

### Indica qué hace

En el panel, ve a **Site**, abre el menú de la parte superior derecha que dice **Main** y elige **Old addresses**. Abre después **Components**, **Middleware**, **oldShop.ts**. Sustituye su contenido y pulsa **Save**.

```ts components/middleware/oldShop.ts
import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*' },
  (_request, _next, { url }) => {
    const path = url.pathname.replace('/shop', '') || '/'
    return Response.redirect(new URL(path, url), 307)
  },
)
```

> Verás "Saved". `matcher` indica para qué direcciones se ejecuta.

> **¿Por qué 307?** Quiere decir "por ahora". Un navegador recuerda un `308`, "para siempre", incluso después de desactivar el middleware. Cámbialo cuando no tengas dudas.

### Pruébalo allí

Busca una dirección antigua en el sitio propio del espacio de trabajo.

```sh
bunx crombolo workspace address "Old addresses" --path /shop/sign-in
```

> Verás una dirección. Ábrela en una ventana privada y llegarás a la página de inicio de sesión. En el sitio publicado, <http://localhost:8080/shop/sign-in> sigue sin encontrarse.

## Incorpóralo al sitio

### Mira qué cambia

Pregunta qué traería publicarlo.

```sh
bunx crombolo workspace publish "Old addresses" --dry-run
```

> Verás `middleware  added      Old shop  Request, /shop/:path*` y después `it would be published: --yes publishes it`.

### Publícalo

Publica el espacio de trabajo.

```sh
bunx crombolo workspace publish "Old addresses" --yes
```

> Verás `published`, y <http://localhost:8080/shop/sign-in> lleva en unos segundos a la página de inicio de sesión.

## Desactívalo

### Desactívalo

Detenlo sin cambiar el código. Tiene efecto en unos segundos, en todos los servidores.

```sh
bunx crombolo components middleware disable "Old shop"
```

> Verás `off     Old shop`, y, un momento después, <http://localhost:8080/shop/sign-in> vuelve a no encontrarse.

### Mira qué se ejecuta

Enumera el middleware de tu sitio, en el orden en que se ejecuta.

```sh
bunx crombolo components list --middleware
```

> Verás `Old shop`, que se ejecuta para `/shop/:path*`, y `Off`. En el panel, la misma lista está en **Components**, **Middleware**, con un interruptor para cada uno.

### Actívalo de nuevo

Vuelve a activarlo.

```sh
bunx crombolo components middleware enable "Old shop"
```

> Verás `on      Old shop`, y las direcciones antiguas funcionan otra vez.

### Y ahora qué

[Código de servidor](/docs/guides/server-code/) explica cuándo usar middleware, una ruta o una acción.
