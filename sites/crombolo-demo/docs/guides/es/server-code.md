---
title: Código de servidor
summary: Ejecuta código tuyo al enviarse un formulario, cuando pregunta un programa, alrededor de cada página y después de responder.
---

La mayor parte de un sitio son páginas. De vez en cuando necesita código propio en el servidor, y hay cuatro lugares para ponerlo:

| Quieres | Usa | Está en |
| --- | --- | --- |
| hacer algo con lo que un visitante envía desde una página | una **acción** | `components/actions/` |
| responder a un programa: una aplicación, una isla, otro servicio | una **ruta** | `components/routes/` |
| hacer algo en muchas páginas, antes o después de dibujarlas | **middleware** | `components/middleware/` |
| hacer algo que el visitante no tiene por qué esperar | **`after()`** | cualquiera de los tres |

Los archivos cambian igual que tus vistas. Guarda uno, en tu editor o en el panel, en **Components**, y el sitio lo ejecuta sin reiniciarse. Un [espacio de trabajo](/docs/walkthroughs/change-an-action-in-a-workspace/) tiene su propia copia de ellos, así que un cambio se puede probar en un sitio aparte y fusionar cuando funcione. Para cambiarlos en el panel hace falta el permiso **Code**.

El panel no guarda uno que no pueda ejecutarse. Con un archivo que cambias tú, el sitio en marcha sigue con el último que funcionaba. Compruébalos todos desde la línea de comandos:

```sh
bunx crombolo components check
```

## Una acción

Una función a la que llama un formulario de una página. El formulario funciona sin JavaScript, y la página dice qué ha respondido.

```ts
// components/actions/notes.ts
import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'

export async function save(form: FormData, { site, member }: ActionContext) {
  const me = await member()
  if (!me) return Outcome.unauthorized('Sign in to leave a note.')
  const note = String(form.get('note') ?? '').trim()
  const saved = await site().members.update(me.key, { properties: { note } })
  return saved.isOk() ? ok({ note }) : saved
}
```

En la vista de la página, `<form action={notes.save}>` la llama. [Tu primera acción de servidor](/docs/walkthroughs/your-first-server-action/) crea esta misma, y [Formularios](/docs/guides/forms/) trata los formularios que guardan lo que envía la gente.

## Una ruta

Una dirección tuya. Responde a `GET`, `POST` y los demás métodos, cada uno con una función:

```ts
// components/routes/orders.ts
import { Outcome, ok, route } from '@crombolo/crombolo/routes'

export const orders = route(
  '/api/orders/:loaf',
  {
    POST: async (_request, { params, member }) => {
      const customer = await member()
      if (!customer) return Outcome.unauthorized('Sign in to order.')
      return ok({ loaf: params.loaf, for: customer.name })
    },
  },
  { members: { groups: ['Customers'] } },
)
```

- `:loaf` representa una parte de la dirección, y `:rest*`, todo lo que queda. Cuando coinciden dos rutas, responde la más exacta.
- `ok(…)` se envía como JSON, y un `Outcome`, como el error que nombra. Una `Response` se envía tal cual.
- Una ruta tiene prioridad sobre una página con la misma dirección.

Lo que admite se indica a su lado:

| Opción | Sin ella | Con ella |
| --- | --- | --- |
| `members` | puede llamarla cualquiera | `true` para cualquier miembro, o `{ groups: ['Customers'] }` |
| `csrf` | el navegador de un miembro solo puede enviarle datos desde este sitio | `false` admite envíos desde otros sitios, para un servicio que te llama |
| `rateLimit` | el límite del propio sitio | `{ perMinute: 20, by: 'caller' }`, o `false` para ninguno |
| `cors` | las páginas de otros sitios no pueden leerla | `true` deja leerla a las que el sitio permite |

`bunx crombolo components list --routes` enumera todas las direcciones a las que responde tu sitio, también las de una extensión, con quién puede llamarlas y qué protecciones desactivan. [Un endpoint propio](/docs/walkthroughs/an-endpoint-of-your-own/) crea una paso a paso.

## Middleware

Código que se ejecuta alrededor de una visita. Lo que devuelve es lo que recibe el visitante: responde tú, o llama a `next()` para obtener la página y entrega lo que devuelva.

```ts
// components/middleware/oldShop.ts
import { defineRequestMiddleware } from '@crombolo/crombolo/middleware'

export const oldShop = defineRequestMiddleware(
  { name: 'Old shop', matcher: '/shop/:path*' },
  (_request, _next, { url }) => {
    const path = url.pathname.replace('/shop', '') || '/'
    return Response.redirect(new URL(path, url), 307)
  },
)
```

```ts
// components/middleware/membersPages.ts
import { definePageMiddleware } from '@crombolo/crombolo/middleware'

export const membersPages = definePageMiddleware(
  { name: 'Members’ pages', matcher: '/members/:path*', order: 10 },
  async (_request, next, { member }) => {
    const answer = await next()
    if (member) answer.headers.set('x-robots-tag', 'noindex')
    return answer
  },
)
```

- `defineRequestMiddleware` se ejecuta al principio, antes de buscar la página: para redirigir o para rechazar visitas.
- `definePageMiddleware` se ejecuta alrededor de una página ya encontrada y que el visitante puede ver, así que recibe `page` y `member`.
- `matcher` indica para qué direcciones se ejecuta. Sin él, se ejecuta para todas.
- `order` indica cuál va antes: primero el número más bajo. Los que no tienen número van al final.

Se ejecutan donde lo indica `crombolo.config.ts`, y el de un sitio nuevo ya lo hace:

```ts
import { defineConfig } from '@crombolo/crombolo'
import { componentMiddleware } from '@crombolo/crombolo/middleware'

export default defineConfig({
  middleware: {
    request: [componentMiddleware()],
    page: [componentMiddleware()],
  },
})
```

Si uno falla, los visitantes ven la página de error, porque quizá esté ahí para no dejar pasar a alguien. Desactívalo sin cambiar el código, en todos los servidores en unos segundos:

```sh
bunx crombolo components middleware disable "Old shop"
bunx crombolo components middleware enable "Old shop"
```

`bunx crombolo components list --middleware` los enumera en el orden en que se ejecutan. [Redirigir una dirección antigua](/docs/walkthroughs/send-an-old-address-on/) crea uno, lo prueba y lo desactiva.

## Después de responder

`after()` ejecuta unas líneas cuando el visitante ya tiene su respuesta, así que nadie las espera. Llámalo en una acción, una ruta o un middleware:

```ts
import { ok, route } from '@crombolo/crombolo/routes'
import { after } from '@crombolo/crombolo/server'

export const sold = route('/api/sold/:loaf', {
  POST: (_request, { params }) => {
    after(() => fetch(`https://screen.example.com/sold/${params.loaf}`, { method: 'POST' }))
    return ok({ sold: params.loaf })
  },
})
```

Se ejecuta una vez y no se vuelve a intentar, así que puede perderse: si falla, si tarda más de diez segundos o si el servidor se detiene. `bunx crombolo status` dice cuántos se han perdido. Para lo que tiene que ocurrir, como un correo, llama a `site().email.send` en la propia acción o ruta: se pone en cola y, si falla, se vuelve a intentar.
