---
title: Preparar las aprobaciones en el panel
summary: Haz que los editores del sitio aprueben los cambios antes de publicarlos.
---

Crearás un grupo de editores y después un flujo de trabajo con el que aprueban cada cambio en las páginas del sitio. Aquí todo se hace en el panel, en <http://localhost:8080/crombolo>.

## Prepáralo

### Añade un grupo de editores

Abre **Settings**, luego **Users and groups**, luego **User Groups**, y elige **Create**. Llámalo *Page editors*, porque el sitio ya tiene un grupo *Editors*. En **Access**, activa **Site**, **Pages** y **Approvals**, y dentro de **Pages**, **Everywhere** y **All languages**. En **Permissions**, elige **Edit and publish** para las páginas. Añádete en **People** y elige **Save**.

> Verás *Page editors* en la lista de grupos. Ábrelo y aparecerás en **People**.

### Crea un flujo de trabajo

Abre **Settings**, luego **Workflows**, y elige **Create workflow**. Llámalo *Sign off* y, en **Covers**, elige el tipo de página **Page**. En **Stages**, elige **Page editors** como **Approvers** de la primera etapa: basta con que apruebe cualquiera de ellos. Elige **Save**.

> Verás *Sign off* en la lista, con su interruptor activado.

### Añade una segunda etapa

Crea un grupo *Legal* como creaste *Page editors*, eligiendo **See** para las páginas. De vuelta en **Workflows**, elige **Edit** junto a *Sign off*, luego **Stages**, y elige **Add a stage**. Llámala *Legal*, elige **Legal** como quienes aprueban y, en **How many**, elige **All of them**. Elige **Connect stages**, luego la primera etapa y luego *Legal*. Elige **Save**.

> Verás la etapa legal después de la de los editores.

### Añade a quien apruebe

Nadie aprueba un cambio que ha enviado, así que añade a alguien para que apruebe contigo. Abre **Settings**, luego **Users and groups**, elige **Create** y después **User...**. Ponle el nombre *Maya Ortiz*, el correo maya@example.com y los grupos **Page editors** y **Legal**, y elige **Create user**.

> Verás la contraseña creada para Maya. Anótala: iniciarás sesión como Maya en [Revisar y aprobar](/docs/walkthroughs/review-and-approve-in-the-back-office/).

### Qué cambia

A partir de ahora, un cambio en una página se hace en un espacio de trabajo y se envía a aprobación. En una página cubierta por el flujo de trabajo, **Save** ofrece **Save as new workspace** y, cuando haya uno en el que guardar, **Save into workspace**.

### Y ahora qué

[Enviar un espacio de trabajo a aprobación](/docs/walkthroughs/send-for-approval-in-the-back-office/) hace el primer cambio.
