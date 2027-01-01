---
title: Revertir un espacio de trabajo publicado
summary: Retira en un solo paso todo lo que publicó un espacio de trabajo.
---

Publicarás un espacio de trabajo y después lo retirarás.

## Publica algo

### Cambia el título en un espacio de trabajo

```sh
bunx crombolo content update /Home --workspace "Winter hours" --new --set title="Winter hours"
bunx crombolo workspace publish "Winter hours" --yes
```

> Verás `goes live   Home` y después `published`. La página de inicio en <http://localhost:8080/> dice *Winter hours*.

## Retíralo

### Encuentra el cambio

```sh
bunx crombolo changes
```

> Verás lo que se ha publicado, lo más reciente primero, cada cosa con su identificador. *Winter hours* está arriba.

### Mira qué haría revertirlo

```sh
bunx crombolo revert <the id>
```

> Verás `Home  goes back` y después `Nothing was reverted: --yes reverts it.`

### Revierte el cambio

```sh
bunx crombolo revert <the id> --yes
```

> Verás `made the change "Revert of Winter hours"` y el comando que lo publica. La página de inicio no cambia hasta entonces.

### Publica la reversión

```sh
bunx crombolo changes publish "Revert of Winter hours" --yes
```

> La página de inicio dice lo mismo que antes.

> **¿Ha vuelto a cambiar desde entonces?** Si alguien ha cambiado una de esas páginas después de publicar el espacio de trabajo, no se revierte nada y se nombra la página. Devuelve solo esa página a una versión anterior con `content rollback`.

> **¿Quieres recuperar el trabajo?** Revierte la reversión, por su identificador: también está en `crombolo changes`, como *Revert of Winter hours*. Para seguir con ella antes de publicarla, convierte ese cambio en un espacio de trabajo con `crombolo changes edit`, y publica ese espacio cuando esté listo.

### Y ahora qué

[Trabajar con páginas desde la línea de comandos](/docs/walkthroughs/work-on-pages-from-the-command-line/) trata las páginas de una en una.
