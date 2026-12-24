import { html, page } from '@crombolo/crombolo/content'
import { callToActionBlock } from '../../../components/content-types/callToActionBlock.type.ts'
import { featureRowBlock } from '../../../components/content-types/featureRowBlock.type.ts'
import { heroBlock } from '../../../components/content-types/heroBlock.type.ts'
import { landingPage } from '../../../components/content-types/landingPage.type.ts'

export default page(landingPage, {
  name: { 'en-US': 'For developers', 'es-ES': 'Para desarrolladores' },
  order: 3,
  values: {
    umbracoUrlAlias: 'developers',
    'en-US': {
      title: 'For developers',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'For developers',
            heading: 'Crombolo: a CMS for agent-assisted development',
            text: `Every part of a site is a command your coding agent can run, each site comes with a guide written for it, and its work arrives in a workspace for a person to look at before it goes live.`,
            image: '/crombolo-logo.png',
            imageAsItIs: true,
            primaryLink: [{ path: '/home/getting-started', name: 'Get started' }],
            secondaryLink: [{ path: '/home/documentation', name: 'Documentation' }],
          },
        },
        {
          type: featureRowBlock,
          alias: 'start',
          values: {
            heading: 'Get started',
            text: html`<p>Make a site from a template or an empty folder. Each comes with an <code>AGENTS.md</code>: Crombolo's guide for the coding agent working beside you.</p>`,
            image: '/cli-agents.jpg',
            links: [
              { path: '/home/getting-started/use-a-template', name: 'Use a template' },
              { path: '/home/getting-started/a-fresh-site', name: 'A fresh site' },
              { path: '/home/getting-started/start-from-source', name: 'Start from source' },
              {
                path: '/home/getting-started/building-your-changes',
                name: 'Building your changes',
              },
              {
                path: '/home/getting-started/deploying-your-changes',
                name: 'Deploying your changes',
              },
            ],
          },
        },
        {
          type: featureRowBlock,
          alias: 'build',
          values: {
            heading: 'Build',
            text: html`<p>Write views in TSX, or put a front end of your own in front of the same content. Views become plain HTML on the server, so pages load quickly.</p><pre><code class="language-tsx">export default function Article({ model }: PageProps&lt;typeof article&gt;) {
  return (
    &lt;main&gt;
      &lt;h1&gt;{model.text('title')}&lt;/h1&gt;
      {model.html('body')}
    &lt;/main&gt;
  )
}</code></pre><p>A form describes its data, its layout and what sending it does, each in a file of its own, and your code is given the answers checked and typed. Page types and approval workflows are files too, so every change can be reviewed in Git.</p><p>Add code of your own where a page isn't enough: a route for an app to call, or middleware that runs around every page. Write them in your editor or in the back office, try them in a workspace, and they go live with no restart.</p>`,
            image: '/site-search.jpg',
            stage: ['build'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'run',
          values: {
            heading: 'Run',
            text: html`<p>Check a release before it's applied, deploy in one command, and tell your other systems when something is published.</p><p>Run more than one server, and visitors keep seeing the site while a new version rolls out.</p>`,
            image: '/cli-deploy.jpg',
            stage: ['run'],
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'Start a site',
            text: `bunx @crombolo/cli@latest init sets one up, and crombolo --help lists everything else.`,
            link: [{ path: '/home/getting-started', name: 'Get started' }],
          },
        },
      ],
      intro: `Crombolo, a CMS for agent-assisted development: every part of a site is a command, from a terminal, a pipeline or a coding agent.`,
    },
    'es-ES': {
      title: 'Para desarrolladores',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'Para desarrolladores',
            heading: 'Crombolo: un CMS para desarrollar con agentes',
            text: `Cada parte de un sitio es un comando que tu agente de programación puede ejecutar, cada sitio trae una guía escrita para él, y su trabajo llega a un espacio de trabajo para que una persona lo revise antes de publicarse.`,
            image: '/crombolo-logo.png',
            imageAsItIs: true,
            primaryLink: [{ path: '/home/getting-started', name: 'Empezar' }],
            secondaryLink: [{ path: '/home/documentation', name: 'Documentación' }],
          },
        },
        {
          type: featureRowBlock,
          alias: 'start',
          values: {
            heading: 'Empezar',
            text: html`<p>Crea un sitio desde una plantilla o una carpeta vacía. Cada uno trae un <code>AGENTS.md</code>: la guía de Crombolo para el agente de programación que trabaja a tu lado.</p>`,
            image: '/cli-agents.jpg',
            links: [
              { path: '/home/getting-started/use-a-template', name: 'Usar una plantilla' },
              { path: '/home/getting-started/a-fresh-site', name: 'Un sitio nuevo' },
              {
                path: '/home/getting-started/start-from-source',
                name: 'Empezar desde el código fuente',
              },
              { path: '/home/getting-started/building-your-changes', name: 'Crear tus cambios' },
              {
                path: '/home/getting-started/deploying-your-changes',
                name: 'Desplegar tus cambios',
              },
            ],
          },
        },
        {
          type: featureRowBlock,
          alias: 'build',
          values: {
            heading: 'Construir',
            text: html`<p>Escribe las vistas en TSX, o pon tu propio front end delante del mismo contenido. Las vistas se convierten en HTML sencillo en el servidor, así que las páginas cargan rápido.</p><pre><code class="language-tsx">export default function Article({ model }: PageProps&lt;typeof article&gt;) {
  return (
    &lt;main&gt;
      &lt;h1&gt;{model.text('title')}&lt;/h1&gt;
      {model.html('body')}
    &lt;/main&gt;
  )
}</code></pre><p>Un formulario describe sus datos, su diseño y qué pasa al enviarlo, cada cosa en su archivo, y tu código recibe las respuestas comprobadas y con su tipo. Los tipos de página y los flujos de aprobación también son archivos, así que cada cambio se puede revisar en Git.</p><p>Añade código propio donde no basta con una página: una ruta a la que llame una aplicación, o middleware que se ejecute alrededor de cada página. Escríbelo en tu editor o en el panel, pruébalo en un espacio de trabajo y publícalo sin reiniciar nada.</p>`,
            image: '/site-search.jpg',
            stage: ['build'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'run',
          values: {
            heading: 'Mantener en marcha',
            text: html`<p>Comprueba una versión antes de aplicarla, despliega con un solo comando y avisa a tus otros sistemas cuando se publica algo.</p><p>Con más de un servidor, los visitantes siguen viendo el sitio mientras se instala una versión nueva.</p>`,
            image: '/cli-deploy.jpg',
            stage: ['run'],
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'Crea un sitio',
            text: `bunx @crombolo/cli@latest init crea uno, y crombolo --help enumera todo lo demás.`,
            link: [{ path: '/home/getting-started', name: 'Empezar' }],
          },
        },
      ],
      intro: `Crombolo, un CMS para desarrollar con agentes: cada parte de un sitio es un comando, desde una terminal, un pipeline o un agente de programación.`,
    },
  },
})
