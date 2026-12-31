---
title: Deshacer un espacio de trabajo publicado
summary: Retira en un solo paso todo lo que publicó un espacio de trabajo.
---

Publicarás un espacio de trabajo y después lo desharás.

## Publica algo

### Cambia el título en un espacio de trabajo

```sh
bunx crombolo content update /Home --workspace "Winter hours" --new --set title="Winter hours"
bunx crombolo workspace publish "Winter hours" --yes
```

> Verás `goes live   Home` y después `published`. La página de inicio en <http://localhost:8080/> dice *Winter hours*.

## Deshazlo

### Encuentra el cambio

```sh
bunx crombolo changes
```

> Verás lo que se ha publicado, lo más reciente primero, cada cosa con su identificador. *Winter hours* está arriba.

### Mira qué haría deshacerlo

```sh
bunx crombolo revert <the id>
```

> Verás `Home  goes back` y después `Nothing was reverted: --yes reverts it.`

### Deshaz el cambio

```sh
bunx crombolo revert <the id> --yes
```

> Verás `made the change "Undo Winter hours"` y el comando que lo publica. La página de inicio no cambia hasta entonces.

### Publica lo deshecho

```sh
bunx crombolo changes publish "Undo Winter hours" --yes
```

> La página de inicio dice lo mismo que antes.

> **¿Ha vuelto a cambiar desde entonces?** Si alguien ha cambiado una de esas páginas después de publicar el espacio de trabajo, no se deshace nada y se nombra la página. Devuelve solo esa página a una versión anterior con `content rollback`.

> **¿Quieres recuperar el trabajo?** Deshaz lo que deshizo: también está en `crombolo changes`, como *Undo Winter hours*. Para seguir con él antes de publicarlo, conviértelo en un espacio de trabajo con `crombolo changes edit`, y publícalo cuando esté listo.

### Y ahora qué

[Trabajar con páginas desde la línea de comandos](/docs/walkthroughs/work-on-pages-from-the-command-line/) trata las páginas de una en una.
