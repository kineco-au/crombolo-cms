import { listAssets } from '@crombolo/server'
import { here } from '../../support/describe.ts'
import { workspaceFlag } from '../../support/in-workspace.ts'
import { inMain, TypesCommand } from '../../support/workspace-types.ts'

/** The stylesheets and scripts the backoffice also edits. */
export default class AssetsList extends TypesCommand {
  static override summary = 'the stylesheets and scripts this site has'
  static override flags = { workspace: workspaceFlag }
  static override access = 'none' as const
  static override spec = {
    effects: 'read_only',
    cardinality: 'bounded',
    // One item of `items`, as clispec reads a collection.
    outputFields: [
      { name: 'kind', type: 'string' },
      { name: 'path', type: 'string' },
    ],
  } as const

  async run() {
    const { flags } = await this.parse(AssetsList)
    const config = await this.typesIn(flags.workspace, { reading: true })
    const found = listAssets(config)
    if (found.length === 0) this.say('No stylesheets or scripts here.')
    const items = found.map((asset) => ({
      kind: asset.kind,
      path: here(inMain(config, asset.path)),
    }))
    for (const asset of items) this.say(`  ${asset.kind.padEnd(10)} ${asset.path}`)
    return { items }
  }
}
