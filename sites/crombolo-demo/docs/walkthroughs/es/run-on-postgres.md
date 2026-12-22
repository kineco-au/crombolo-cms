---
title: Pasar a Postgres
summary: Pasa el sitio de SQLite a una base de datos Postgres, en su propia carpeta, con sus páginas, sus personas y todo lo demás.
---

Arrancarás una base de datos Postgres y pasarás a ella el sitio sin moverlo de donde está: la misma carpeta y el mismo repositorio de git.

## Pásalo

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que nada lo cambie mientras se traslada.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Arranca una base de datos Postgres

Arranca Postgres en Docker, o usa tu propio servidor con una base de datos vacía creada para el sitio.

```sh
docker run -d --name riverside-db -p 5432:5432 \
  -e POSTGRES_USER=crombolo -e POSTGRES_PASSWORD=crombolo \
  -e POSTGRES_DB=riverside-bakery postgres:18-alpine
```

> Verás un identificador largo mientras Docker arranca la base de datos en segundo plano.

### Pasa el sitio a ella

Copia todo a la nueva base de datos: páginas, medios, historial, usuarios y miembros. `--yes` sigue adelante sin preguntar; `--dry-run`, en cambio, dice lo que copiaría.

```sh
bunx crombolo database move --to postgres \
  --url postgres://crombolo:crombolo@localhost:5432/riverside-bakery --yes
```

> Verás `every count matches` y después `Set CROMBOLO_DB and CROMBOLO_POSTGRES_URL in .env.` El archivo de SQLite se queda, con el nombre `crombolo.sqlite.moved`, hasta que lo borres.

### Arráncalo

Arranca el sitio, ya en Postgres.

```sh
bun start
```

> Verás `Crombolo is running`, con `database postgres` debajo de las direcciones, y una contraseña nueva en `Sign in with`. La página de inicio está como estaba, y quien podía iniciar sesión sigue pudiendo.

### Y ahora qué

Para volver a SQLite, cambia el nombre de `crombolo.sqlite.moved` a `crombolo.sqlite` y quita las dos líneas de `.env`. [Configuración](/docs/guides/configuration/) explica los ajustes de la base de datos, y [Operaciones](/docs/guides/operations/) cómo funcionan las copias de seguridad en Postgres.
