---
title: Publicar varios espacios de trabajo juntos en el panel
summary: Reúne varios espacios de trabajo en una versión y publícalos todos a la vez.
---

Una versión (*release*) es un conjunto de espacios de trabajo que se publican juntos. Aquí todo se hace en el panel, en <http://localhost:8080/crombolo>.

## Prepara dos espacios de trabajo

### Permite páginas debajo de Home

Permite que haya una página debajo de otra. Abre **Site**, después **Components**, y elige **Page** en **Content types**. Elige **Edit in workspace**. En **Settings**, elige **Choose** en **Allowed child node types**, marca **Page** y elige **Choose** otra vez. Elige **Save**. Elige **Publish** junto al nombre del espacio de trabajo y después **Publish** en la página que se abre.

> Verás que está *Published*. Ahora una página puede ir debajo de otra.

### Crea el primero

Abre **Site**. Al final del menú que hay debajo, elige el signo más, **New workspace**. Llámalo *Spring menu* y elige **Create**. Abre **Home**, cambia su título a *Our spring menu is here* y elige **Save**.

> Verás la página guardada en *Spring menu*. El sitio sigue como estaba.

### Crea el segundo

Crea otro espacio de trabajo, *Opening hours*. Cambia el título de la página de inicio a *Open until six* y elige **Save**. Después añade una página debajo de **Home** llamada *Opening hours* y guárdala.

> Verás los dos cambios en *Opening hours*.

## Reúnelos

### Empieza una versión

Abre **Releases**, la última pestaña de arriba, y elige **New release**. Llámala *Spring opening*, marca *Spring menu* y *Opening hours*, y elige **Create**.

> Verás *Spring opening*, con los dos espacios de trabajo.

> **¿Un espacio de trabajo necesita aprobación?** La versión la espera e indica qué espacio de trabajo falta.

## Resuelve un conflicto

### Elige un título

Hay un conflicto cuando dos espacios de trabajo cambian lo mismo de forma distinta, como el título de una página. Puede surgir al reunirlos en una versión, o más tarde si alguien cambia uno de ellos. Los cambios en partes distintas de una página no entran en conflicto.

Los dos cambian el título de la página de inicio, así que la versión indica **1 conflict**. Elige **Resolve**, después el título de *Spring menu*, y elige **Resolve**.

> Verás que la versión está **Ready**. *Opening hours* tiene ahora el título que elegiste. Si ya estaba aprobado, necesitaría aprobación de nuevo.

## Publícalos

### Prográmala

Selecciona **At a time**, indica una fecha y una hora y elige **Schedule**.

> Verás **Scheduled** y cuándo se publicará. Mientras espera, ninguno de los dos espacios de trabajo se puede cambiar.

### Publícala ahora

Elige **Unschedule**. Después deja **Now** seleccionado y elige **Publish**.

> Verás el título nuevo y la página *Opening hours* en el sitio, publicados a la vez. La versión está en **Published**.

> **¿Un espacio de trabajo va con retraso?** Elige **Take out** a su lado y publica el resto sin él.
