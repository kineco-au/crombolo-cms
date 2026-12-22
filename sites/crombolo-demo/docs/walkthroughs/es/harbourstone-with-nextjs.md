---
title: Harbourstone con Next.js
summary: Harbourstone con un front end de Next.js en web/, con el front end y el panel en marcha.
choice: Base de datos: SQLite, Postgres
---

En unos minutos tendrás Harbourstone, el sitio de ejemplo de una destilería costera, con sus páginas dibujadas por una aplicación de Next.js en `web/`. Crombolo guarda el contenido y el panel; la aplicación de Next.js lee de él las páginas y las muestra a los visitantes, con los borradores en Draft Mode y su caché vaciada cuando se publica una página. Cada paso es un comando que puedes copiar y pegar. El sitio guarda su contenido en SQLite, que no necesita instalar nada aparte de [Bun](https://bun.sh), o en Postgres si lo prefieres: elige uno al principio.

## Antes de empezar

### Comprueba tu sistema

Crombolo funciona en macOS y Linux, y en Windows a través de WSL 2, así que en Windows abre una terminal de WSL y ejecuta en ella todos los pasos.

```sh
uname -s
```

> Verás `Darwin` en un Mac, o `Linux` en Linux y en WSL.

> **¿Estás en Windows sin WSL?** Ejecuta `wsl --install` en PowerShell como administrador, reinicia y abre la terminal de Ubuntu que añade.

### Comprueba Bun

Comprueba que Bun 1.3 o posterior está instalado, ya que ejecuta el sitio, su línea de comandos y la aplicación de Next.js.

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

Crea una carpeta y prepara en ella Harbourstone con su aplicación de Next.js, con su contenido en un archivo a su lado.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone-next
```

> Verás `A site called "Harbourstone", on SQLite, from the template "demo/harbourstone-next", with a Next.js front end in web/.` y después los comandos que debes ejecutar a continuación.

### Crea el sitio [Postgres]

Crea una carpeta y prepara en ella Harbourstone con su aplicación de Next.js, con su contenido en Postgres.

```sh
mkdir harbourstone && cd harbourstone
bunx @crombolo/cli@latest init --name "Harbourstone" --template demo/harbourstone-next --postgres
```

> Verás `A site called "Harbourstone", on Postgres, from the template "demo/harbourstone-next", with a Next.js front end in web/.` y después los comandos que debes ejecutar a continuación. La dirección de la base de datos está en `.env`; cambia allí `CROMBOLO_POSTGRES_URL` si la tuya está en otro lugar.

### Instálalo

Instala los paquetes del sitio y de su aplicación de Next.js, en `web/`.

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

### Arranca los dos

Arranca juntos el sitio y la aplicación de Next.js. El primer arranque añade las páginas y las imágenes de la plantilla y las publica.

```sh
bun run dev
```

> Verás `Crombolo is running`, con un usuario y una contraseña en `Sign in with`, y después el `Ready in` de Next.js para la aplicación, en `http://localhost:3000`. Ctrl+C detiene los dos.

> **Anota ahora el usuario y la contraseña.** La contraseña se genera de nuevo cada vez que arranca el sitio y no se muestra en ningún otro lugar.

### Te damos la bienvenida a Harbourstone

Harbourstone está en marcha, con sus páginas dibujadas por Next.js.

- **Tu sitio:** <http://localhost:3000/> es la aplicación de Next.js de `web/`, que muestra las páginas de la destilería, su tienda y una comparación de las botellas.
- **El panel:** <http://localhost:8080/crombolo> es donde escribes y publicas contenido. Publica un cambio y la aplicación lo muestra; Preview abre un borrador en el Draft Mode de la aplicación.
- **Iniciar sesión:** abre el panel e introduce el usuario y la contraseña que anotaste. Si los has perdido, detenlo con Ctrl+C y ejecuta `bun run dev` de nuevo para obtener una contraseña nueva.
- **A continuación:** las páginas de la aplicación están en `web/app`, y las vistas con las que las dibuja en `web/components`. [Plantillas](/docs/getting-started/templates/) muestra las demás formas de empezar un sitio.
