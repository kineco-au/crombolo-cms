import { html, page } from '@crombolo/crombolo/content'
import { contentPage } from '../../../components/content-types/contentPage.type.ts'
import { expandableBlock } from '../../../components/content-types/expandableBlock.type.ts'
import { textBlock } from '../../../components/content-types/textBlock.type.ts'

export default page(contentPage, {
  name: { 'en-US': 'Getting started', 'es-ES': 'Primeros pasos' },
  order: 6,
  values: {
    umbracoUrlAlias: 'docs/getting-started',
    steps: true,
    'en-US': {
      title: 'Getting started',
      intro: 'Getting started with Crombolo in 5 minutes',
      sections: [
        {
          type: textBlock,
          alias: 'start',
          values: {
            body: html`<p>Crombolo's API is built on <a href="https://bun.sh">Bun</a>, its templates are server-rendered tsx components, and runs on Postgres or SQLite. We recommend Postgres for production sites.</p><h2>What you need</h2><p>Bun 1.3 or later.</p><pre><code>curl -fsSL https://bun.sh/install | bash</code></pre>`,
          },
        },
        {
          type: expandableBlock,
          alias: 'postgres',
          values: {
            title: 'Optional: configure Postgres connection',
            body: html`<p>A new site uses SQLite unless you choose Postgres. <a href="https://www.postgresql.org/download/">Install Postgres</a> and create an empty database:</p><pre><code>createdb my-site</code></pre><p>Add <code>--postgres</code> when you make the site:</p><pre><code>bunx @crombolo/cli@latest init --name "My site" --empty --postgres</code></pre><p>Then set its address in the site's <code>.env</code> file, with your own user and password:</p><pre><code>CROMBOLO_POSTGRES_URL=postgres://&lt;user&gt;:&lt;password&gt;@localhost:5432/my-site</code></pre><p>The first start creates everything in it.</p>`,
          },
        },
        {
          type: textBlock,
          alias: 'ways',
          values: {
            body: html`<h2>Developer system support</h2><ul><li>Mac</li><li>Linux</li><li>Windows on WSL</li></ul><h2>Choose a way in</h2><ul><li><strong><a href="/getting-started/use-a-template">Use a template</a>:</strong> Types, views, styles and starting content, so there is something on the page at once.</li><li><strong><a href="/getting-started/a-fresh-site">A fresh site</a>:</strong> An empty site you add your own types and pages to, to learn how one is put together.</li><li><strong><a href="/getting-started/start-from-source">Start from source</a>:</strong> Run Crombolo itself from its source code, to change it or try what isn't released yet.</li></ul><p>Not the one setting it up? <a href="/contact">Ask for a tour</a></p>`,
          },
        },
        {
          type: expandableBlock,
          alias: 'folder',
          values: {
            title: "What's in a site",
            body: html`<p>Every new site has these folders. Crombolo looks for them by name.</p><pre><code>my-site/
├── components/         views, in any folders you like
│   ├── actions/        code your pages and forms call on the server
│   ├── content-types/  what pages, blocks and forms hold, with their views
│   ├── data-types/     the editors fields use
│   ├── forms/          each form, and how it looks
│   ├── media-types/    types of media
│   └── workflows/      approvals
├── content/            content kept as files, if you want any
│   ├── pages/          pages, in folders as the site's tree is
│   ├── library/        shared content
│   └── media/          pictures and other files
├── schema/             the site's own settings
│   └── schema.ts       the version of these definitions
├── css/                stylesheets
├── scripts/            scripts for the browser
├── public/             files served as they are
├── crombolo.config.ts  the site's settings
├── package.json        packages and scripts
├── server.ts           starts the site for development
├── tsconfig.json       TypeScript settings
├── AGENTS.md           a guide for coding agents
├── .env                secrets and local settings: never commit it
└── .gitignore          what git leaves out</code></pre><p>Optional, when you need them: <code>schema/languages.ts</code>, <code>domains.ts</code>, <code>content/dictionary.ts</code>. A site with a front end of its own in <code>web/</code> has no <code>components/actions/</code>.</p><p>The first start adds the database, <code>media/</code>, <code>logs/</code> and <code>.crombolo/</code>.</p>`,
          },
        },
      ],
      body: html``,
    },
    'es-ES': {
      title: 'Primeros pasos',
      intro: 'Empieza con Crombolo en 5 minutos',
      sections: [
        {
          type: textBlock,
          alias: 'start',
          values: {
            body: html`<p>La API de Crombolo está construida sobre <a href="https://bun.sh">Bun</a>, sus plantillas son componentes tsx renderizados en el servidor y funciona con Postgres o SQLite. Recomendamos Postgres para los sitios en producción.</p><h2>Lo que necesitas</h2><p>Bun 1.3 o posterior.</p><pre><code>curl -fsSL https://bun.sh/install | bash</code></pre>`,
          },
        },
        {
          type: expandableBlock,
          alias: 'postgres',
          values: {
            title: 'Opcional: configura la conexión con Postgres',
            body: html`<p>Un sitio nuevo usa SQLite salvo que elijas Postgres. <a href="https://www.postgresql.org/download/">Instala Postgres</a> y crea una base de datos vacía:</p><pre><code>createdb my-site</code></pre><p>Añade <code>--postgres</code> al crear el sitio:</p><pre><code>bunx @crombolo/cli@latest init --name "My site" --empty --postgres</code></pre><p>Después define su dirección en el archivo <code>.env</code> del sitio, con tu usuario y contraseña:</p><pre><code>CROMBOLO_POSTGRES_URL=postgres://&lt;user&gt;:&lt;password&gt;@localhost:5432/my-site</code></pre><p>El primer arranque crea todo lo necesario en ella.</p>`,
          },
        },
        {
          type: textBlock,
          alias: 'ways',
          values: {
            body: html`<h2>Sistemas compatibles para desarrollar</h2><ul><li>Mac</li><li>Linux</li><li>Windows con WSL</li></ul><h2>Elige un camino</h2><ul><li><strong><a href="/es/primeros-pasos/usar-una-plantilla">Usar una plantilla</a>:</strong> Tipos, vistas, estilos y contenido inicial, para que haya algo en la página desde el principio.</li><li><strong><a href="/es/primeros-pasos/un-sitio-nuevo">Un sitio nuevo</a>:</strong> Un sitio vacío al que añades tus propios tipos y páginas, para aprender cómo se compone.</li><li><strong><a href="/es/primeros-pasos/empezar-desde-el-codigo-fuente">Empezar desde el código fuente</a>:</strong> Ejecuta el propio Crombolo desde su código fuente, para cambiarlo o probar lo que aún no se ha publicado.</li></ul><p>¿No eres quien lo instala? <a href="/es/contacto">Pide una visita guiada</a></p>`,
          },
        },
        {
          type: expandableBlock,
          alias: 'folder',
          values: {
            title: 'Qué hay en un sitio',
            body: html`<p>Todo sitio nuevo tiene estas carpetas. Crombolo las busca por su nombre.</p><pre><code>my-site/
├── components/         vistas, en las carpetas que quieras
│   ├── actions/        código que tus páginas y formularios llaman en el servidor
│   ├── content-types/  lo que contienen páginas, bloques y formularios, con sus vistas
│   ├── data-types/     los editores que usan los campos
│   ├── forms/          cada formulario y su aspecto
│   ├── media-types/    tipos de medios
│   └── workflows/      aprobaciones
├── content/            contenido en archivos, si lo quieres
│   ├── pages/          páginas, en carpetas como el árbol del sitio
│   ├── library/        contenido compartido
│   └── media/          imágenes y otros archivos
├── schema/             los ajustes propios del sitio
│   └── schema.ts       la versión de estas definiciones
├── css/                hojas de estilo
├── scripts/            scripts para el navegador
├── public/             archivos que se sirven tal cual
├── crombolo.config.ts  los ajustes del sitio
├── package.json        paquetes y scripts
├── server.ts           arranca el sitio para desarrollo
├── tsconfig.json       ajustes de TypeScript
├── AGENTS.md           una guía para agentes de código
├── .env                secretos y ajustes locales: no lo confirmes nunca
└── .gitignore          lo que git deja fuera</code></pre><p>Opcionales, cuando los necesites: <code>schema/languages.ts</code>, <code>domains.ts</code>, <code>content/dictionary.ts</code>. Un sitio con su propio front end en <code>web/</code> no tiene <code>components/actions/</code>.</p><p>El primer arranque añade la base de datos, <code>media/</code>, <code>logs/</code> y <code>.crombolo/</code>.</p>`,
          },
        },
      ],
      body: html``,
    },
  },
})
