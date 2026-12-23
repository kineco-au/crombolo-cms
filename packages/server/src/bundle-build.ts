/**
 * A bundle from a site directory (story 164): its schema, components, styles,
 * scripts and seed, as one bundle that installs into a bare site — types,
 * views and content in one transaction. The seed is compiled against that
 * directory's own schema, booted in a throwaway database, so building needs no
 * site or database of its own.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ensureSystemContentTypes } from '@crombolo/data'
import { loadSchemaDirectory } from '@crombolo/schema'
import {
  type BundleFile,
  bundleIdFor,
  codePatternsOf,
  type PublicFile,
  readCodeFiles,
  selectCodeFiles,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { createComponentsPort, createFileSystemPort } from './adapters/file-system.ts'
import { createTemplateFileStore } from './adapters/template-files.ts'
import { loadConfig, VERSION } from './config.ts'
import { bootstrapDatabase } from './database.ts'
import { applyDictionaryEntries } from './dictionary-transfer.ts'
import { formComponentFindings } from './form-components.ts'
import { syncSchemaDirectory } from './schema.ts'
import { compileSeed, type SeedBuild } from './seed/compile.ts'
import { siteFormFindings } from './site-forms.ts'
import { publicSources } from './site-public.ts'
import { siteSections } from './site-sections.ts'

export interface BundleBuildOptions {
  /** The npm package name; default, from the directory's `site.json` or `package.json`. */
  name?: string
  /** What a person calls it; default, the site's name. */
  label?: string
  /**
   * Globs naming the site's own code, in place of `crombolo.code` in its
   * `package.json` (story 192). Neither: the bundle carries `package.json`,
   * `bun.lock` and `crombolo.config.ts` alone, when the site has a lockfile.
   */
  code?: readonly string[]
  /**
   * Carry the seed's media files (story 195). On unless turned off, so seeding
   * a site still brings its media; `crombolo site build` turns it off unless
   * `--with-media` is passed.
   */
  media?: boolean
}

export interface BundleBuildResult {
  /** What stops it being built: the schema refused, or the seed's findings. */
  problems: string[]
  seed?: SeedBuild
  files?: BundleFile[]
  name: string
  /** The site's code the bundle carries, by path; absent when it carries none. */
  code?: string[]
  /** The files it carries from `public/`. */
  publicFiles?: PublicFile[]
}

/** What a directory calls its site: `site.json`, then `package.json`, then its folder. */
function siteIdentity(dir: string): { name: string; label: string } {
  const read = (file: string) =>
    existsSync(join(dir, file))
      ? (JSON.parse(readFileSync(join(dir, file), 'utf8')) as Record<string, unknown>)
      : undefined
  const site = read('site.json') ?? read('template.json')
  const pkg = read('package.json')
  const label =
    (typeof site?.name === 'string' && site.name) ||
    (typeof pkg?.name === 'string' && pkg.name) ||
    (dir.split(/[\\/]/).at(-1) as string)
  const slug = (typeof site?.id === 'string' ? site.id : label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return { name: slug || 'site', label }
}

export async function buildBundleFromDirectory(
  sourceDir: string,
  options: BundleBuildOptions = {},
): Promise<BundleBuildResult> {
  const dir = resolve(sourceDir)
  const identity = siteIdentity(dir)
  const name = options.name ?? identity.name
  if (!existsSync(join(dir, 'schema')))
    return { problems: [`${dir} has no schema/ directory, so it is not a site`], name }
  // A site that names no code of its own still sends what installing and
  // wiring a bundle changes (story 241), once it has the lockfile to install from.
  const carriesInstall = existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'bun.lock'))
  const patterns = options.code ?? codePatternsOf(dir) ?? (carriesInstall ? [] : undefined)
  const code = patterns ? selectCodeFiles(dir, patterns) : undefined
  if (code && code.problems.length > 0)
    return { problems: code.problems.map((problem) => `its code: ${problem}`), name }
  const work = mkdtempSync(join(tmpdir(), 'crombolo-bundle-build-'))
  try {
    const config = loadConfig(
      {
        siteName: options.label ?? identity.label,
        dialect: 'sqlite',
        sqliteFile: join(work, 'build.sqlite'),
        siteDir: dir,
        schemaDir: join(dir, 'schema'),
        componentsDir: join(dir, 'components'),
        stylesheetsDir: join(dir, 'css'),
        scriptsDir: join(dir, 'scripts'),
        publicDir: join(dir, 'public'),
        mediaDir: join(work, 'media'),
        logsDir: join(work, 'logs'),
        development: true,
      },
      work,
    )
    const { db } = await bootstrapDatabase(config)
    try {
      // The shop's two built-in types (stories 570, 572), which a site naming a shop has:
      // the build names none, but its content may place a Cart or a catalogue (story 576).
      await ensureSystemContentTypes(db, { commerce: true })
      const report = await syncSchemaDirectory(db, config, {
        nodeId: config.nodeId,
        revision: config.schemaRevision,
      })
      if (report.action === 'refused')
        return {
          problems: [
            `the schema was refused: ${report.reason ?? report.problems.map((p) => `${p.file}: ${p.message}`).join('; ')}`,
          ],
          name,
        }
      const seed = await compileSeed(db, config)
      // A form's component against its form (story 096), reported as a content file is.
      seed.findings.push(
        ...(await formComponentFindings({
          componentsDir: config.componentsDir,
          siteDir: dir,
          forms:
            loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir }).set
              .forms ?? [],
        })),
      )
      // Story 741: the forms `defineForm` makes, likewise.
      seed.findings.push(
        ...(
          await siteFormFindings({
            componentsDir: config.componentsDir,
            siteDir: dir,
            set: () =>
              loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir }).set,
          })
        ).map((found) => ({ ...found, code: 'form-component' as const })),
      )
      if (seed.findings.length > 0 || !seed.set)
        return {
          problems: seed.findings.map((f) => `${f.file}:${f.line}  ${f.message}`),
          seed,
          name,
        }
      if (seed.dictionary) await applyDictionaryEntries(db, seed.dictionary)
      const sections = await siteSections(
        {
          db,
          componentFiles: createTemplateFileStore(config.componentsDir),
          componentsDir: config.componentsDir,
          components: createComponentsPort(config.componentsDir),
          stylesheets: createFileSystemPort(config.stylesheetsDir, { extension: '.css' }),
          scripts: createFileSystemPort(config.scriptsDir, { extension: '.js' }),
          schemaDir: config.schemaDir,
        },
        'all',
      )
      const set = {
        ...seed.set,
        manifest: {
          ...seed.set.manifest,
          label: config.siteName,
          createdBy: 'crombolo site build',
        },
      }
      const publicFiles = publicSources(config.publicDir)
      const files = writeBundlePackage(
        writeBundle(
          set,
          options.media === false ? new Map() : seed.blobs,
          [...sections, ...(code ? readCodeFiles(dir, code.paths) : [])],
          { public: publicFiles, bundleType: 'site' },
        ),
        {
          name,
          version: '1.0.0',
          id: bundleIdFor(name),
          label: config.siteName,
          private: true,
          // As `release:version` writes it into every committed bundle.
          peerRange: `>=${VERSION}`,
          bundleType: 'site',
        },
      )
      return {
        problems: [],
        seed,
        files,
        name,
        publicFiles,
        ...(code ? { code: code.paths } : {}),
      }
    } finally {
      await db.close()
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
