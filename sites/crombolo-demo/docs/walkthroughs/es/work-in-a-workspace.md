---
title: Trabajar en un espacio de trabajo
summary: Cambia el sitio aparte de los demás y publícalo cuando esté listo.
---

Un espacio de trabajo es tu propia copia del sitio para hacer cambios. Ni los visitantes ni los demás editores ven nada hasta que se publica.

## Haz un cambio

### Abre un espacio de trabajo

Abre un espacio de trabajo con el nombre de la tarea.

```sh
bunx crombolo workspace open "Visit us"
```

> Verás `opened "Visit us"` y su clave. En el sitio no ha cambiado nada.

### Cambia algo en él

Cambia el título de la página de inicio en el espacio de trabajo.

```sh
bunx crombolo content update /Home --workspace "Visit us" --set title="Fresh every morning"
```

> Verás `saved /Home`. El sitio en <http://localhost:8080/> sigue como estaba.

### Míralo

Pide la dirección que muestra el sitio tal como está en el espacio de trabajo.

```sh
bunx crombolo workspace address "Visit us"
```

> Verás una dirección. Ábrela: la página de inicio dice *Fresh every morning*.

## Incorpóralo al sitio

### Mira qué cambia

Muestra lo que cambia el espacio de trabajo y comprueba que todas las páginas modificadas se siguen generando.

```sh
bunx crombolo workspace diff "Visit us"
bunx crombolo workspace check "Visit us"
```

> Verás la página de inicio y qué ha cambiado en ella.

### Publícalo

Pruébalo primero y después publica el cambio en el sitio con el que trabajan todos.

```sh
bunx crombolo workspace publish "Visit us" --dry-run
bunx crombolo workspace publish "Visit us" --yes
```

> Verás lo que haría publicarlo y después que está hecho. El sitio dice *Fresh every morning*.

## Deshazte de uno

### Descarta un espacio de trabajo

Abre otro espacio de trabajo y descártalo con todo lo que contiene.

```sh
bunx crombolo workspace open "Try a banner"
bunx crombolo workspace discard "Try a banner" --yes
```

> Verás `opened "Try a banner"` y después `discarded "Try a banner"`. Sin `--yes` no se borra nada.

### Y ahora qué

[Los comandos de espacios de trabajo](/docs/reference/command-line/workspaces/) también sirven para compartir un espacio de trabajo y enviarlo a otra copia del sitio.
