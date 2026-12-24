/**
 * The parts of this checkout its generating scripts read, copied to a folder of their own, so
 * a test can change a source and generate from it. Its packages link to each other within the
 * copy; everything installed, and the vendored back office, is the checkout's own.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { ROOT } from '../../scripts/packages.ts'

const COPIED = [
  '.gitignore',
  'biome.json',
  'package.json',
  'tsconfig.json',
  'docs/api',
  'docs/cli',
  'docs/configuration.md',
  'packages',
  'scripts',
  'sites',
]
/** Never copied: what is linked instead, and what a site writes as it runs. */
const LEFT =
  /(^|\/)(node_modules|\.crombolo|\.next|\.env[^/]*)$|^packages\/[^/]+\/dist$|^sites\/[^/]+\/(media|output|logs|backups)$/

function linkModules(from: string, to: string): void {
  if (!existsSync(from)) return
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    if (name === '@crombolo') {
      mkdirSync(join(to, name))
      for (const own of readdirSync(join(from, name)))
        symlinkSync(readlinkSync(join(from, name, own)), join(to, name, own))
    } else symlinkSync(realpathSync(join(from, name)), join(to, name))
  }
}

export function checkoutCopy(): string {
  const copy = mkdtempSync(join(realpathSync(tmpdir()), 'crombolo-checkout-'))
  for (const path of COPIED) {
    mkdirSync(dirname(join(copy, path)), { recursive: true })
    cpSync(join(ROOT, path), join(copy, path), {
      recursive: true,
      filter: (source) => !LEFT.test(relative(ROOT, source)),
    })
  }
  linkModules(join(ROOT, 'node_modules'), join(copy, 'node_modules'))
  for (const folder of ['packages', 'sites'])
    for (const name of readdirSync(join(ROOT, folder)))
      linkModules(
        join(ROOT, folder, name, 'node_modules'),
        join(copy, folder, name, 'node_modules'),
      )
  const dist = 'packages/backoffice-dist/dist'
  symlinkSync(realpathSync(join(ROOT, dist)), join(copy, dist))
  return copy
}
