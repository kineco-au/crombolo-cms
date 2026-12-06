import { element } from '@crombolo/crombolo/content'
import { step } from '../../components/content-types/step.type.ts'

export default element(step, {
  key: '6fbd32fd-64ea-4cc1-867d-a453a3fc6d7a',
  name: 'Create a site',
  order: 20,
  values: {
    heading: 'Create a site',
    detail: `Scaffold a site in an empty folder: it opens on a welcome page you can edit. Add --template list to see the starter sites, or --postgres to use Postgres.`,
    command: `mkdir my-site && cd my-site
bunx @crombolo/cli@latest init --name "My Site"`,
  },
})
