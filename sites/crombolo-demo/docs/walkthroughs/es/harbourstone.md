---
title: Harbourstone
summary: De una carpeta vacía a Harbourstone, un sitio de ejemplo de una destilería costera con tienda, en marcha y con la sesión iniciada en el panel.
choice: Base de datos: SQLite, Postgres
---

En unos minutos pasarás de una carpeta vacía a tener Harbourstone en marcha en tu propio ordenador: un sitio de ejemplo de una destilería costera, con su gama de whisky, un formulario de contacto y una tienda que vende desde un catálogo de muestra, así que todavía no hace falta ninguna tienda propia. Cada paso es un comando que puedes copiar y pegar. El sitio guarda su contenido en SQLite, que no necesita instalar nada aparte de [Bun](https://bun.sh), o en Postgres si lo prefieres: elige uno al principio.

Los tutoriales que amplían Harbourstone parten de este sitio.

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
docker run -d --name harbourstone-db -p 5432:5432 \
  -e POSTGRES_USER=crombolo -e POSTGRES_PASSWORD=crombolo \
  -e POSTGRES_DB=harbourstone postgres:18-alpine
```

> Verás un identificador largo mientras Docker arranca la base de datos en segundo plano.

### Crea el sitio [SQLite]

Crea una carpeta y prepara en ella Harbourstone, a partir de su plantilla, con su contenido en un archivo a su lado.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone
```

> Verás `A site called "Harbourstone", on SQLite, from the template "demo/harbourstone".` y después los comandos que debes ejecutar a continuación.

### Crea el sitio [Postgres]

Crea una carpeta y prepara en ella Harbourstone, a partir de su plantilla, con su contenido en Postgres.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone --postgres
```

> Verás `A site called "Harbourstone", on Postgres, from the template "demo/harbourstone".` y después los comandos que debes ejecutar a continuación. La dirección de la base de datos está en `.env`; cambia allí `CROMBOLO_POSTGRES_URL` si la tuya está en otro lugar.

### Instálalo

Instala los paquetes del sitio.

```sh
bun install
```

> Verás que Bun instala los paquetes. A partir de aquí, `bunx crombolo` ejecuta la línea de comandos de tu propio sitio.

### Instala su extensión

Instala la extensión que el sitio usa para sus redirecciones, que guarda sus paquetes en una carpeta propia.

```sh
bunx crombolo install
```

> Verás `with @crombolo/simple-redirects; it builds.`

### Arráncalo

Arranca el sitio. El primer arranque añade las páginas y las imágenes de la plantilla y las publica.

```sh
bun start
```

> Verás `Crombolo is running`, con las direcciones del panel y del sitio, un usuario y una contraseña en `Sign in with`, y `Database created and seeded.`

> **Anota ahora el usuario y la contraseña.** La contraseña se genera de nuevo cada vez que arranca el sitio y no se muestra en ningún otro lugar.

### Te damos la bienvenida a Harbourstone

Harbourstone está en marcha, con sus páginas, sus imágenes y su tienda.

- **Tu sitio:** <http://localhost:8080/> muestra la página de inicio de la destilería, con su gama en Bottlings.
- **La tienda:** <http://localhost:8080/shop> vende las botellas, un set de cata y una copa. Vende desde `catalogue.ts`, un catálogo de muestra, así que puedes llenar un carrito sin tener una tienda propia.
- **El panel:** <http://localhost:8080/crombolo> es donde escribes y publicas contenido.
- **Iniciar sesión:** abre el panel e introduce el usuario y la contraseña que anotaste. Si los has perdido, detén el sitio con Ctrl+C y ejecuta `bun start` de nuevo para obtener una contraseña nueva.
- **A continuación:** elige un [tutorial](/docs/walkthroughs/) que amplíe Harbourstone, como [Conectar Shopify](/docs/walkthroughs/connect-shopify/), para vender desde tu propia tienda.
