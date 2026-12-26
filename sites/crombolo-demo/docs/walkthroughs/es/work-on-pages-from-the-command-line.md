---
title: Trabajar con páginas desde la línea de comandos
summary: Encuentra páginas, cámbialas, cópialas y muévelas, mantén un menú y devuelve una página a como estaba.
---

Todo lo que un editor hace con una página tiene un comando. Añadirás una página a la panadería, la cambiarás y la dejarás como estaba.

## Crea algunas páginas

### Añade una segunda página

Permite que haya páginas debajo de otra y añade una debajo de la página de inicio.

```sh
bunx crombolo types update contentPage --allow-child contentPage
bunx crombolo content new "/Home/Visit us" --type contentPage --set title="Visit us" --publish
```

> Verás `made  /Home/Visit us  (Page)` y después `published`.

### Vuelve a encontrarla

Busca páginas por su nombre, por su tipo o según estén publicadas o no.

```sh
bunx crombolo content find --name visit
bunx crombolo content find --state draft
```

> Verás *Home / Visit us* y después `No pages match.`, porque no hay nada pendiente de publicar.

### Copia una página

Prueba la copia primero, después hazla y dale un nombre propio.

```sh
bunx crombolo content copy "/Home/Visit us" --to /Home --dry-run
bunx crombolo content copy "/Home/Visit us" --to /Home
bunx crombolo content update "/Home/Visit us (1)" --name Parking --set title="Where to park" --publish
```

> Verás `would copy`, después `copied` y después `named "Parking"`.

### Muévela

Mueve la página nueva debajo de *Visit us*.

```sh
bunx crombolo content move /Home/Parking --to "/Home/Visit us"
```

> Verás que la página se ha movido. Su dirección también cambia, y quien visite la antigua llega a la nueva.

## Mantén un menú

### Crea un menú

Los menús se guardan en la Biblioteca. Las plantillas piden este por su alias, *main*.

```sh
bunx crombolo content new library:/Main --type menu --set alias=main --publish
bunx crombolo content menu add main "/Home/Visit us" --publish
bunx crombolo content menu add main /Home --label "The bakery" --first --publish
```

> Verás `added "Visit us"` y después `added "The bakery"`.

### Míralo

```sh
bunx crombolo content menu show main
```

> Verás *The bakery* y después *Visit us*, cada uno con la página que abre.

## Deja las cosas como estaban

### Vuelve a una versión anterior

Cambia el título, muestra las versiones de la página y vuelve a la anterior al cambio. Usa el número que da la lista.

```sh
bunx crombolo content update "/Home/Visit us" --set title="Find us by the river" --publish
bunx crombolo content history "/Home/Visit us"
bunx crombolo content rollback "/Home/Visit us" <the version's number> --publish
```

> Verás cada versión, con quién la guardó y qué cambió, y después `restored`; la página vuelve a decir *Visit us*.

### Retira una página y recupérala

Retira la página. Después cámbiala en un espacio de trabajo y pide que vuelva.

```sh
bunx crombolo content unpublish "/Home/Visit us"
bunx crombolo content update "/Home/Visit us" --workspace "Reopening" --set title="Open again"
bunx crombolo content bring-back "/Home/Visit us" --workspace "Reopening"
bunx crombolo workspace publish "Reopening" --yes
```

> Verás `brought back Visit us` y después `goes live   Visit us`. Sin `bring-back`, la página seguiría retirada aunque se publicara su espacio de trabajo.

### ¿Cuál necesito?

- **`content bring-back`** vuelve a publicar una página que retiraste.
- **`content rollback`** devuelve una página a una versión anterior.
- **`workspace undo`** descarta un cambio de un espacio de trabajo que no has publicado.
- **`revert`** deshace un espacio de trabajo que has publicado.
- **`recycle-bin restore`** recupera una página que eliminaste.

### Y ahora qué

[Deshacer un espacio de trabajo publicado](/docs/walkthroughs/undo-a-published-workspace/) retira de una vez todo un conjunto de cambios.
