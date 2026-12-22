---
title: Conectar Shopify
summary: Vende las botellas de Harbourstone desde tu propia tienda de Shopify, en lugar de su tienda de muestra.
---

La tienda de Harbourstone vende desde `catalogue.ts`, un catálogo de muestra. Crearás una tienda de Shopify, la llenarás desde ese mismo archivo y dirigirás el sitio a ella. Necesitas una cuenta de Shopify: basta con una tienda de desarrollo gratuita, del Dev Dashboard de Shopify.

## Prepara la tienda

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Mira qué vende

La tienda vende lo que nombra `catalogue.ts`. Compáralo con la tienda de muestra, sin cambiar nada.

```sh
bunx crombolo commerce stock catalogue.ts --dry-run
```

> Verás `Sample, held in memory`, porque todavía no hay ninguna tienda preparada, después cada producto `unchanged`, `14 products: 0 created, 0 updated, 14 unchanged.` y `Nothing was changed (--dry-run).`

### Crea una tienda

En el Dev Dashboard de Shopify, crea una tienda de desarrollo cuya moneda sea el dólar australiano, la del catálogo.

> Verás la tienda nueva en el Dev Dashboard. Su nombre es la parte de su dirección que va antes de `.myshopify.com`.

### Añade el canal Headless

Desde la App Store de Shopify, añade a la tienda el canal Headless y crea en él un storefront. El sitio lee los productos a través de él, así que hazlo antes de llenar la tienda.

> Verás los tokens del storefront. Guarda su token privado: el sitio lee la tienda con él.

### Crea una aplicación que lea

En el Dev Dashboard, crea una aplicación con los permisos `read_products`, `read_inventory` y `read_publications`, e instálala en la tienda. El sitio lee la tienda con ella.

> Verás el client ID y el client secret de la aplicación. Guarda los dos.

### Crea una aplicación que escriba

Crea una segunda aplicación, con los permisos `write_products`, `write_inventory` y `write_publications`, e instálala también en la tienda. Solo la usas tú, para llenar la tienda: el sitio nunca la necesita.

> Verás su client ID y su client secret. Guarda los dos, separados de los de la primera aplicación.

## Conecta el sitio

### Indica al sitio cuál es la tienda

Escribe en el `.env` del sitio el nombre de la tienda, el token privado del storefront y el client ID y el client secret de la aplicación que lee.

```sh
bunx crombolo commerce set --store your-store \
  --storefront-token your-storefront-private-token \
  --client-id your-reading-app-client-id --client-secret your-reading-app-client-secret
```

> Verás `Set SHOPIFY_STORE, SHOPIFY_STOREFRONT_TOKEN, SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET in .env.` Las demás líneas de `.env` se conservan. No guardes `.env` en git: contiene los secretos del sitio.

> **¿Prefieres que los secretos no queden en el historial de tu terminal?** Omite `--storefront-token` y `--client-secret`, añade `--stdin` y escribe el token y el secreto en dos líneas.

### Mira desde dónde vende

Pide a la tienda sus productos, con los ajustes del sitio.

```sh
bunx crombolo commerce show
```

> Verás `Shopify your-store.myshopify.com`, que responde, sin productos hasta que la llenes: el sitio vende ya desde tu tienda. Si no responde, dice por qué: comprueba los cuatro ajustes.

### Comprueba qué añadirá

Pregunta a la tienda qué cambiaría al llenarla, con la aplicación que escribe, sin cambiar nada.

```sh
bunx crombolo commerce stock catalogue.ts --dry-run \
  --client-id your-writing-app-client-id --client-secret your-writing-app-client-secret
```

> Verás `Shopify your-store.myshopify.com:`, cada producto `created`, y después `14 products: 14 created, 0 updated, 0 unchanged.` y `Nothing was changed (--dry-run).`

> **¿Prefieres que el secreto no quede en el historial de tu terminal?** Define antes `SHOPIFY_WRITE_CLIENT_ID` y `SHOPIFY_WRITE_CLIENT_SECRET` en la terminal y omite las dos opciones.

### Llena la tienda

Añade a la tienda las colecciones y los productos, con sus precios, existencias y fotografías, y publícalos en el canal Headless.

```sh
bunx crombolo commerce stock catalogue.ts \
  --client-id your-writing-app-client-id --client-secret your-writing-app-client-secret
```

> Verás cada producto `created`, las existencias de cada uno de sus tamaños, y después `14 products: 14 created, 0 updated, 0 unchanged.` Si lo ejecutas otra vez, no cambia nada.

### Arráncalo

Arranca el sitio, que ahora vende desde tu tienda.

```sh
bun start
```

> Verás `Crombolo is running` y una contraseña nueva en `Sign in with`.

### Y ahora qué

Abre <http://localhost:8080/shop>: las mismas botellas, con los precios y las existencias de tu tienda. La página de cada botella encuentra su producto en tu tienda por su identificador, así que no hay que cambiar ninguna página. Añade una al carrito y finaliza la compra: el pago es el de tu propia tienda. Una tienda de desarrollo pide antes su contraseña, en Online Store, Preferences, y solo acepta pagos de prueba: activa "(for testing) Bogus Gateway" en Settings, Payments, y paga con el número de tarjeta 1.

Para mostrar al momento un cambio de precio o de existencias, la tienda debe poder llegar al sitio: cuando tenga una dirección pública, `bunx crombolo commerce connect --url` con esa dirección lo suscribe a los cambios de la tienda.
