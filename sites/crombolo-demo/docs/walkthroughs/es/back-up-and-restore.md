---
title: Copia de seguridad y restauración
summary: Haz una copia de seguridad del sitio, cámbialo y recupera después la copia.
---

Harás una copia de seguridad de todo el sitio, cambiarás la página de inicio, restaurarás la copia y verás que el cambio ha desaparecido, y después desharás la restauración. Una copia de seguridad contiene la base de datos, con sus páginas, usuarios, miembros y ajustes, y los archivos y medios del sitio.

## Haz una copia de seguridad

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Copia el sitio

Escribe todo el sitio en un solo archivo, con una nota que diga para qué es.

```sh
bunx crombolo backup --note "before the holidays"
```

> Verás `wrote backups/` y después el nombre del archivo. Está en `backups/`, que git ignora: contiene las contraseñas de tus usuarios, cifradas, así que guarda cualquier copia donde solo tú puedas leerla.

## Cambia algo

### Cambia la página de inicio

Da a la página de inicio un título nuevo y publícala.

```sh
bunx crombolo content update /Home --set "title=Closed for the holidays" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `saved /Home` y después `published`.

### Mira el cambio

Arranca el sitio y mira la página de inicio.

```sh
bun start
```

> Verás `Crombolo is running`, y la página de inicio dice ahora Closed for the holidays.

## Recupéralo

### Detén otra vez el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio: una restauración espera a que nada sirva el sitio.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Mira las copias de seguridad

Muestra las copias de seguridad del sitio, las más recientes primero.

```sh
bunx crombolo backup list
```

> Verás una, que termina en `before the holidays`.

### Restaura la copia

Recupera la copia más reciente. Pregunta antes de reemplazar el sitio, y `--yes` responde.

```sh
bunx crombolo restore --last --yes
```

> Verás `Restoring` y después `Restored`. Antes de cambiar nada hizo una copia del sitio tal como estaba, que se nombra en `backup`. Los usuarios, los miembros y los ajustes también vuelven a estar como estaban.

### Mira que ha vuelto

Arranca el sitio de nuevo.

```sh
bun start
```

> Verás `Crombolo is running`, y la página de inicio vuelve a decir Home.

## Deshaz la restauración

### Detén el sitio una vez más

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Recupera el cambio

Restaura otra vez la copia más reciente, que ahora es la que la restauración hizo del sitio tal como estaba.

```sh
bunx crombolo restore --last --yes
```

> Verás `before restore` y después `Restored`.

### Mira otra vez el cambio

Arranca el sitio.

```sh
bun start
```

> Verás `Crombolo is running`, y la página de inicio vuelve a decir Closed for the holidays.

### Y ahora qué

[Operaciones](/docs/guides/operations/) explica dónde se guardan las copias de seguridad y cuántas, y cómo copiar un sitio en Postgres.
