---
title: Cambiar una acción en un espacio de trabajo
summary: Cambia lo que hace un formulario, pruébalo en un sitio aparte e incorpóralo cuando funcione.
---

Una acción es código, y un espacio de trabajo tiene su propia copia del código del sitio. Cambiarás allí la acción de la nota y la probarás, mientras los clientes siguen usando la anterior.

## Cámbiala

### Abre un espacio de trabajo

Abre un espacio de trabajo con el nombre de la tarea.

```sh
bunx crombolo workspace open "Longer notes"
```

> Verás `opened "Longer notes"` y su clave.

### Cambia la acción en él

En el panel, ve a **Site**, abre el menú de la parte superior derecha que dice **Main** y elige **Longer notes**. Abre después **Components**, **Actions**, **notes.ts**. Añade esto debajo de la línea que rechaza una nota vacía y pulsa **Save**.

```ts components/actions/notes.ts
  if (note.length < 10)
    return Outcome.unprocessableContent([
      { field: 'note', message: 'Tell us a little more: ten letters at least.' },
    ])
```

> Verás "Saved". El archivo de la carpeta de tu sitio no ha cambiado.

## Pruébala

### En el sitio del espacio de trabajo

Abre el sitio propio del espacio de trabajo e inicia sesión en él como Ana.

```sh
bunx crombolo workspace address "Longer notes" --path /members
```

> Verás una dirección. Ábrela en una ventana privada, inicia sesión y guarda "Rye": la página pide un poco más.

### En el sitio publicado

Guarda "Rye" en la página de miembros, en <http://localhost:8080/members>.

> Verás que se ha guardado. El sitio publicado sigue ejecutando la acción que tenía.

## Incorpórala al sitio

### Mira qué cambia

Pregunta qué traería publicarlo.

```sh
bunx crombolo workspace publish "Longer notes" --dry-run
```

> Verás primero `action  changed components/actions/notes.ts  notes.save`, porque cualquiera puede enviar datos a una acción desde el sitio, y después `it would be published: --yes publishes it`.

### Publícalo

Publica el espacio de trabajo.

```sh
bunx crombolo workspace publish "Longer notes" --yes
```

> Verás `published`. Guarda ahora "Rye" en el sitio publicado: también pide un poco más.

### Y ahora qué

Probar una acción en el sitio de un espacio de trabajo tiene efectos reales cuando guarda en la cuenta de un miembro. [Probar sin enviar nada](/docs/walkthroughs/try-it-without-sending-anything/) evita que una prueba deje rastro.
