/** Story 1045: what a workspace did to what another has since binned, taken on a second site. */
import { tryOnBinned, tryRestored } from './support/operation-carried-bin.ts'
import { TREES } from './support/operation-site.ts'

for (const tree of TREES) {
  tryOnBinned(tree)
  tryRestored(tree)
}
