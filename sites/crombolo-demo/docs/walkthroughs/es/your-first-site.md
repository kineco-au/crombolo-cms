---
title: Tu primer sitio
summary: De una carpeta vacía a un sitio de Crombolo en marcha en unos minutos, con la sesión iniciada en el panel.
choice: Base de datos: SQLite, Postgres
---

En unos minutos pasarás de una carpeta vacía a un sitio de Crombolo en marcha: una página de inicio servida en tu propio ordenador y un panel donde tú y tus editores pueden escribir y publicar contenido. Cada paso es un comando que puedes copiar y pegar. El sitio guarda su contenido en SQLite, que no necesita instalar nada aparte de [Bun](https://bun.sh), o en Postgres si lo prefieres: elige uno al principio.

Los demás tutoriales parten de este sitio: una panadería llamada Riverside.

## Antes de empezar

### Comprueba tu sistema

Crombolo funciona en macOS y Linux, y en Windows a través de WSL 2, así que en Windows abre una terminal de WSL y ejecuta en ella todos los pasos.

```sh
uname -s
```

> Verás `Darwin` en un Mac, o `Linux` en Linux y en WSL.

> **¿Estás en Windows sin WSL?** Ejecuta `wsl --install` en PowerShell como administrador, reinicia y abre la terminal de Ubuntu que añade.

### Comprueba Bun

Comprueba que Bun 1.3 o posterior está instalado, ya que ejecuta el sitio y su línea de comandos.

```sh
bun --version
```

> Verás una versión como `1.3.4`.

> **¿No está, o es anterior a la 1.3?** Instálalo con `curl -fsSL https://bun.sh/install | bash`, o actualízalo con `bun upgrade`, y abre una terminal nueva.

### Comprueba Docker [Postgres]

Comprueba que Docker está en marcha, para arrancar en él la base de datos, a menos que tengas tu propio servidor de Postgres.

```sh
docker info --format '{{.ServerVersion}}'
```

> Verás la versión de Docker. Un error que dice que no puede conectar significa que Docker no está en marcha: arranca Docker Desktop, o el servicio de Docker, y vuelve a intentarlo.

## En marcha

### Arranca una base de datos Postgres [Postgres]

Arranca Postgres en Docker, o usa tu propio servidor con una base de datos creada para el sitio.

```sh
docker run -d --name riverside-db -p 5432:5432 \
  -e POSTGRES_USER=crombolo -e POSTGRES_PASSWORD=crombolo \
  -e POSTGRES_DB=riverside-bakery postgres:18-alpine
```

> Verás un identificador largo mientras Docker arranca la base de datos en segundo plano.

### Crea el sitio [SQLite]

Crea una carpeta y prepara en ella un sitio nuevo, todavía sin páginas (`--empty`), con su contenido en un archivo a su lado.

```sh
mkdir riverside-bakery && cd riverside-bakery
bunx @crombolo/cli@latest init --name "Riverside Bakery" --empty
```

> Verás `A site called "Riverside Bakery", on SQLite.` y después los comandos que debes ejecutar a continuación.

### Crea el sitio [Postgres]

Crea una carpeta y prepara en ella un sitio nuevo, con su contenido en Postgres.

```sh
mkdir riverside-bakery && cd riverside-bakery
bunx @crombolo/cli@latest init --name "Riverside Bakery" --postgres --empty
```

> Verás `A site called "Riverside Bakery", on Postgres.` y después los comandos que debes ejecutar a continuación. La dirección de la base de datos está en `.env`; cambia allí `CROMBOLO_POSTGRES_URL` si la tuya está en otro lugar.

### Instálalo

Instala los paquetes del sitio.

```sh
bun install
```

> Verás que Bun instala los paquetes. A partir de aquí, `bunx crombolo` ejecuta la línea de comandos de tu propio sitio.

### Añade un tipo de página

Indica qué contiene una página: esta tiene un título y una vista que lo muestra.

```sh
bunx crombolo types new content-type contentPage --name Page --at-root \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `added the content type "Page"` y `created components/content-types/contentPage.tsx`.

### Escribe la página de inicio

Crea la página de inicio y publícala.

```sh
bunx crombolo content new /Home --type contentPage --set title=Home --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `made /Home (Page)` y después `published`.

### Arráncalo

Arranca el sitio.

```sh
bun start
```

> Verás `Crombolo is running`, con las direcciones del panel y del sitio, y un usuario y una contraseña en `Sign in with`.

> **Anota ahora el usuario y la contraseña.** La contraseña se genera de nuevo cada vez que arranca el sitio y no se muestra en ningún otro lugar.

### Te damos la bienvenida a Crombolo

¡Enhorabuena! Tu nuevo sitio de Crombolo está en marcha y listo para recibir contenido.

- **Tu sitio:** <http://localhost:8080/> muestra la página de inicio.
- **El panel:** <http://localhost:8080/crombolo> es donde escribes y publicas contenido.
- **Iniciar sesión:** abre el panel e introduce el usuario y la contraseña que anotaste. Si los has perdido, detén el sitio con Ctrl+C y ejecuta `bun start` de nuevo para obtener una contraseña nueva.
- **A continuación:** elige un [tutorial](/docs/walkthroughs/) para ampliarlo. Las [plantillas](/docs/getting-started/templates/) dan comienzo a un sitio con páginas ya hechas, y las [guías](/docs/guides/) explican cada parte a fondo.
