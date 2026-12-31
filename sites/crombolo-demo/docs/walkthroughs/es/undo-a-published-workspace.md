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

> Verás `reverted`, y la página de inicio dice lo mismo que antes.

> **¿Ha vuelto a cambiar desde entonces?** Si alguien ha cambiado una de esas páginas después de publicar el espacio de trabajo, no se deshace nada y se nombra la página. Devuelve solo esa página a una versión anterior con `content rollback`.

> **¿Alguien tiene que aprobarlo?** `--in-workspace` deja lo deshecho en un espacio de trabajo, para poder enviarlo a aprobación. `--to-workspace "Winter hours, again"` lo deshace y vuelve a abrir el trabajo, para seguir con él.

### Y ahora qué

[Trabajar con páginas desde la línea de comandos](/docs/walkthroughs/work-on-pages-from-the-command-line/) trata las páginas de una en una.
