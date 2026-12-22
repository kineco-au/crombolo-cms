---
title: Trabajar en un espacio de trabajo
summary: Cambia el sitio sin afectar a los demás, mantente al día con Main e incorpora tus cambios cuando estén listos.
---

Un espacio de trabajo es tu propia copia del sitio para hacer cambios. Ni los visitantes ni los demás editores ven nada hasta que se fusiona.

## Haz un cambio

### Abre un espacio de trabajo

Abre un espacio de trabajo con el nombre de la tarea.

```sh
bunx crombolo workspace open "Visit us"
```

> Verás `opened "Visit us"` y su clave. En el sitio no ha cambiado nada.

### Cambia algo en él

Cambia el título de la página de inicio en el espacio de trabajo y publícalo allí.

```sh
bunx crombolo content update /Home --workspace "Visit us" --set title="Fresh every morning" --publish
```

> Verás `saved /Home` y después `published`. El sitio en <http://localhost:8080/> sigue como estaba.

### Míralo

Pide la dirección que muestra el sitio tal como está en el espacio de trabajo.

```sh
bunx crombolo workspace address "Visit us"
```

> Verás una dirección. Añade *:8080* después de *localhost* en ella y ábrela: la página de inicio dice *Fresh every morning*.

## Mantente al día con Main

### Cambia también Main

Otra persona cambia el mismo título en Main mientras trabajas. Haz tú su papel: cámbialo sin `--workspace`.

```sh
bunx crombolo content update /Home --set title="Baked every morning" --publish
```

> Verás `saved /Home` y después `published`. El sitio dice ahora *Baked every morning*.

### Encuentra el conflicto

Muestra lo que ha cambiado tanto en tu espacio de trabajo como en Main.

```sh
bunx crombolo workspace conflicts "Visit us"
```

> Verás el título de la página de inicio, con la clave de la página y `#title||`, y después el nombre de la página, `(Home)`.

### Resuélvelo

Quédate con tu título. Indica el elemento tal como lo nombró `conflicts`.

```sh
bunx crombolo workspace resolve "Visit us" "<the item it named>" --mine
```

> Verás `resolved` y después el elemento. `bunx crombolo workspace conflicts "Visit us"` dice ahora `No conflicts.`

> **¿Prefieres ir incorporando los cambios de Main?** `bunx crombolo workspace update "Visit us" /Home --keep mine` los trae a la página y conserva los tuyos donde haya cambiado lo mismo en los dos.

## Incorpóralo al sitio

### Mira qué cambia

Muestra lo que cambia el espacio de trabajo y comprueba que todas las páginas modificadas se siguen generando.

```sh
bunx crombolo workspace diff "Visit us"
bunx crombolo workspace check "Visit us"
```

> Verás la página de inicio y qué ha cambiado en ella.

### Fusiónalo

Prueba primero la fusión y después lleva el cambio al sitio con el que trabajan todos.

```sh
bunx crombolo workspace merge "Visit us" --dry-run
bunx crombolo workspace merge "Visit us" --yes
```

> Verás lo que haría la fusión y después que está hecha. El sitio vuelve a decir *Fresh every morning*.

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
