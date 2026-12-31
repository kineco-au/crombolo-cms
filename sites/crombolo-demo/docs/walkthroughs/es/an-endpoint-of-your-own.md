---
title: Un endpoint propio
summary: Responde a una aplicación, o a una pantalla de la tienda, en una dirección tuya, y prueba un cambio antes de publicarlo.
---

Un endpoint es una dirección de tu sitio que responde a un programa: una aplicación o la pantalla del escaparate. En Crombolo es una ruta, un archivo en `components/routes/`. Harás una que diga qué hornea la panadería cada día, y después le añadirás algo en un espacio de trabajo antes de que nadie más lo vea.

## Créalo

### Crea la ruta

Crea un archivo para la ruta. El sitio puede seguir en marcha.

```sh
bunx crombolo components new routes/bread --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `created components/routes/bread.ts`.

### Indica qué responde

Sustituye el contenido del archivo. `:day` representa lo que haya en ese lugar de la dirección.

```ts components/routes/bread.ts
import { Outcome, ok, route } from '@crombolo/crombolo/routes'

const baked: Record<string, string[]> = {
  friday: ['Rye', 'White'],
  saturday: ['Rye', 'White', 'Seeded'],
}

export const bread = route('/api/bread/:day', {
  GET: (_request, { params }) => {
    const loaves = baked[params.day ?? '']
    return loaves ? ok({ loaves }) : Outcome.notFound('We are closed that day.')
  },
})
```

> Todavía no verás nada: nadie le ha preguntado.

### Mira dónde responde

Enumera las direcciones a las que responde tu sitio.

```sh
bunx crombolo components list --routes
```

> Verás `/api/bread/:day`, que admite `GET` y que `Anyone`, cualquiera, puede llamarla. En el panel, la misma lista está en **Components**, **Routes**.

### Llámala

Arranca el sitio, si lo habías detenido.

```sh
bun start
```

> Verás `{"loaves":["Rye","White"]}` en <http://localhost:8080/api/bread/friday>. A una aplicación que pregunta por el lunes se le responde "We are closed that day."

### Cámbiala

Deja el sitio en marcha y añade un día debajo del sábado.

```ts components/routes/bread.ts
  sunday: ['Buns'],
```

> Verás `{"loaves":["Buns"]}` en <http://localhost:8080/api/bread/sunday> un momento después, sin reiniciar nada.

## Prueba un cambio antes de publicarlo

### Abre un espacio de trabajo

Un espacio de trabajo tiene su propia copia de tus rutas. Abre uno con el nombre de la tarea.

```sh
bunx crombolo workspace open "Bread today"
```

> Verás `opened "Bread today"` y su clave.

### Amplía la ruta en él

En el panel, ve a **Site**, abre el menú de la parte superior derecha que dice **Main** y elige **Bread today**. Abre después **Components**, **Routes**, **bread.ts**. Añade esto al final y pulsa **Save**.

```ts components/routes/bread.ts
export const today = route('/api/bread/today', {
  GET: () => {
    const day = new Date().toLocaleDateString('en', { weekday: 'long' }).toLowerCase()
    return ok({ day, loaves: baked[day] ?? [] })
  },
})
```

> Verás "Saved". `/api/bread/:day` también coincide con esta dirección, pero responde la más exacta de las dos.

### Llámala allí

Busca la dirección en el sitio propio del espacio de trabajo.

```sh
bunx crombolo workspace address "Bread today" --path /api/bread/today
```

> Verás una dirección. Ábrela en una ventana privada: responde con el día de hoy y sus panes, una lista vacía si no se hornea ninguno. En el sitio publicado, <http://localhost:8080/api/bread/today> sigue sin encontrarse.

## Incorpóralo al sitio

### Mira qué cambia

Pregunta qué traería publicarlo.

```sh
bunx crombolo workspace publish "Bread today" --dry-run
```

> Verás `route   added      /api/bread/today  GET, anyone`, y después `it would be published: --yes publishes it`. Si publicarlo quita una dirección, se detiene y nombra los archivos que quizá todavía la llamen.

### Publícalo

Publica el espacio de trabajo.

```sh
bunx crombolo workspace publish "Bread today" --yes
```

> Verás `published`, y <http://localhost:8080/api/bread/today> ya responde en el sitio publicado.

### Y ahora qué

[Código de servidor](/docs/guides/server-code/) explica quién puede llamar a una ruta y qué más puede hacer tu código. [Redirigir una dirección antigua](/docs/walkthroughs/send-an-old-address-on/) ejecuta código antes de buscar la página.
