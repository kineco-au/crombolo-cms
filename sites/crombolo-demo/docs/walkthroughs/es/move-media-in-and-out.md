---
title: Traer y llevarse medios
summary: Importa una carpeta de imágenes, reemplaza una, vuelve a la anterior y llévate una copia de todo.
---

Traerás una carpeta de imágenes a la biblioteca de medios, cambiarás una y las volverás a escribir todas en una carpeta.

## Trae imágenes

### Crea una carpeta para ellas

```sh
bunx crombolo media folder new /Bakery --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `made /Bakery`.

### Importa tus imágenes

Usa cualquier carpeta de imágenes que tengas; aquí es `photos`, con `shopfront.jpg` y una carpeta `bread`. Pruébalo primero.

```sh
bunx crombolo media import ./photos --under /Bakery --dry-run --workspace "My changes" --new
bunx crombolo media import ./photos --under /Bakery --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás cada archivo y cada carpeta que crearía, y después cada uno con `created`. Ejecútalo otra vez y estarán `already here`.

### Describe una imagen

Di qué muestra la imagen, para quien no puede verla.

```sh
bunx crombolo media update /Bakery/shopfront.jpg --alt "The shop from the quay" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `Changed the alternative text of /Bakery/shopfront.jpg.`

## Cambia una y deshaz el cambio

### Reemplaza el archivo

Da a la imagen un archivo nuevo. Todas las páginas que la usan muestran el nuevo.

```sh
bunx crombolo media update /Bakery/shopfront.jpg --file ./photos/new-shopfront.jpg \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `Changed the file of /Bakery/shopfront.jpg.`

### Mira qué ha cambiado

```sh
bunx crombolo media history /Bakery/shopfront.jpg
bunx crombolo media history compare /Bakery/shopfront.jpg previous
```

> Verás cada versión, las más recientes primero, y después los nombres de los dos archivos lado a lado.

### Vuelve a poner la anterior

```sh
bunx crombolo media rollback /Bakery/shopfront.jpg previous --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `restored shopfront.jpg`. El archivo que la reemplazó sigue en el historial.

## Llévate una copia

### Expórtalas

```sh
bunx crombolo media export /Bakery --out ./copy
```

> Verás cuántos archivos escribió, junto a `wrote`. Las carpetas se conservan. Ejecútalo otra vez y solo escribe lo nuevo.

### Y ahora qué

[Los comandos de medios](/docs/reference/command-line/content/#media-update) también dan a una imagen una versión para cada idioma.
