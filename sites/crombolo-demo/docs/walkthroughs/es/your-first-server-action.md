---
title: Tu primera acción de servidor
summary: Deja que un miembro con la sesión iniciada guarde algo desde una página, con un aviso cuando no se puede guardar.
---

Una acción de servidor es una función de tu sitio a la que llama un formulario de una página. Dejarás que los clientes de la panadería escriban una nota para el panadero, guardada con su cuenta.

## Escribe la acción

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Da una nota a los miembros

Añade un campo para la nota al tipo de miembro que tiene el sitio, y deja que cada miembro cambie la suya.

```sh
bunx crombolo types property add member note --type textarea --name Note
bunx crombolo types property update member note --member-can-view --member-can-edit
```

> Verás `The member type "Member" gains "note"`, y después `seen by the member` y `changed by the member`.

### Crea la acción

Crea un archivo para la acción.

```sh
bunx crombolo components new actions/notes --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `created components/actions/notes.ts`.

### Indica qué hace

Sustituye el contenido del archivo. Rechaza una nota vacía y guarda cualquier otra con la cuenta del miembro.

```ts components/actions/notes.ts
import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'

export async function save(form: FormData, { site, member }: ActionContext) {
  const me = await member()
  if (!me) return Outcome.unauthorized('Sign in to leave a note.')
  const note = String(form.get('note') ?? '').trim()
  if (!note)
    return Outcome.unprocessableContent([{ field: 'note', message: 'Write a note first.' }])
  const saved = await site().members.update(me.key, { properties: { note } })
  return saved.isOk() ? ok({ note }) : saved
}
```

> Todavía no verás nada: la acción se comprueba al arrancar el sitio.

## Úsala en una página

### Añade el formulario

Cambia la vista de la página para que la página de miembros tenga un formulario que llame a la acción y diga qué ha respondido.

```tsx components/content-types/contentPage.tsx
import { actionState, type PageProps } from '@crombolo/crombolo'
import * as notes from '../actions/notes.ts'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, member }: PageProps<typeof contentPage>) {
  const sent = actionState(notes.save)
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        {member ? (
          <form action={notes.save}>
            <label for="note">A note for the baker</label>
            <textarea id="note" name="note">{sent?.values?.note ?? ''}</textarea>
            {sent?.errors?.map((error) => <p>{error.message}</p>)}
            {sent?.message ? <p>{sent.message}</p> : null}
            {sent?.ok ? <p>Saved. We'll read it before we bake.</p> : null}
            <button>Save</button>
          </form>
        ) : null}
      </body>
    </html>
  )
}
```

> Todavía no verás nada: la vista se comprueba al arrancar el sitio.

### Pruébala

Arranca el sitio de nuevo, con una contraseña nueva que anotar.

```sh
bun start
```

> Verás el formulario en <http://localhost:8080/members> cuando inicies sesión como Ana. Guarda una nota vacía, y la página dice "Write a note first." Escribe una y guárdala, y dice que está guardada.

### Comprueba que se ha guardado

En otra terminal, mira la cuenta de Ana.

```sh
bunx crombolo members show ana@example.com
```

> Verás la nota entre los datos de Ana.

### Y ahora qué

[Cambiar una acción en un espacio de trabajo](/docs/walkthroughs/change-an-action-in-a-workspace/) cambia esta sin que nadie lo vea hasta que esté lista. [Código de servidor](/docs/guides/server-code/) explica qué más puede hacer tu código.
