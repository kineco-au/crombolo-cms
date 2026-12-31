import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { ACTIONS_DIR } from '@crombolo/common'
import {
  isClientModule,
  type LoadedMiddleware,
  loadActions,
  loadMiddleware,
} from '@crombolo/render'
import {
  CONTENT_TYPES_DIR,
  DATA_TYPES_DIR,
  definesForm,
  FORM_EXTENSION,
  FORMS_DIR,
  loadSchemaDirectory,
  MEDIA_TYPES_DIR,
  WORKFLOWS_DIR,
} from '@crombolo/schema'
import { type AlteredValue, alteredIn } from './altered-values.ts'
import { decisionProblems } from './entry-decisions.ts'
import { isServerOnly, serverImportRefusal } from './islands.ts'
import { type LiveInterceptions, liveInterceptions } from './live-interceptions.ts'
import type { DeclaredRoute } from './routes.ts'
import { siteFormFindings } from './site-forms.ts'
import { chainProblems, notRunWords } from './site-middleware.ts'
import { checkRoutes } from './site-routes.ts'

/**
 * A `.tsx` under the site's `components/` directory.
 *
 * There is one root and one kind of file. A *template* is the one named for a
 * page or block type under `content-types/` (stories 498, 520); everything else is reached by an import.
 *
 * (Umbraco splits these into Templates and Partial Views because Razor needed
 * the distinction for master-template inheritance. A TSX layout is an import,
 * so the split bought nothing and cost a rule about where a file may live.)
 */
export interface ComponentFile {
  /**
   * Its path under the root without the extension, slash-separated — which is
   * exactly the alias a content type names.
   */
  alias: string
  path: string
}

const SOURCE = /\.(tsx|jsx)$/

/** Folders whose files are one component each, where a `page.tsx` is just a component named page. */
const FLAT_FOLDERS = new Set(['blocks', 'emails'])

/** Whether a file under `components/` is a definition: a type's, a form's or a workflow's (story 527). */
function isDefinitionFile(componentsDir: string, file: string): boolean {
  const [folder] = relative(componentsDir, file).split(sep)
  if (folder === FORMS_DIR) return file.endsWith(FORM_EXTENSION)
  if (folder === WORKFLOWS_DIR) return file.endsWith('.ts') && !file.endsWith('.d.ts')
  if (!file.endsWith('.type.ts')) return false
  if (folder === DATA_TYPES_DIR || folder === MEDIA_TYPES_DIR) return true
  if (folder !== CONTENT_TYPES_DIR) return false
  try {
    return /=\s*(pageType|blockType|composition)\s*\(/.test(readFileSync(file, 'utf8'))
  } catch {
    return false
  }
}

/** An alias that stays inside the root: no climbing, no absolute path, no drive. */
export function isSafeAlias(alias: string): boolean {
  if (alias.length === 0 || alias.startsWith('/') || alias.includes('\\')) return false
  if (/^[a-zA-Z]:/.test(alias)) return false
  return !alias.split('/').some((part) => part === '' || part === '.' || part === '..')
}

/** Every component on disk, at any depth, in a stable order. */
export function listComponents(root: string): ComponentFile[] {
  if (!existsSync(root)) return []
  const out: ComponentFile[] = []
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        walk(path)
        continue
      }
      if (!SOURCE.test(name)) continue
      out.push({ alias: aliasOf(root, path), path })
    }
  }
  walk(root)
  // `x.tsx` wins over `x/page.tsx`, as it does when rendering.
  const seen = new Set<string>()
  return out
    .sort((a, b) => a.alias.localeCompare(b.alias) || a.path.length - b.path.length)
    .filter((file) => !seen.has(file.alias) && Boolean(seen.add(file.alias)))
}

/**
 * The alias a file answers to: its path under the root, without the extension.
 * A folder's `page.tsx` answers to the folder, as a Next.js route does (story 206).
 */
export function aliasOf(root: string, path: string): string {
  const alias = relative(root, path).split(sep).join('/').replace(SOURCE, '')
  const folder = alias.endsWith('/page') ? alias.slice(0, -'/page'.length) : undefined
  // Under content-types/ a file is its type's template by its own name (stories 498, 520).
  if (!folder || FLAT_FOLDERS.has(folder) || alias.startsWith(`${CONTENT_TYPES_DIR}/`)) return alias
  return folder
}

export interface ComponentProblem {
  /** Relative to the site, so the message is one somebody can act on. */
  file: string
  message: string
}

export interface ComponentCheckReport {
  components: ComponentFile[]
  /** The aliases a content type names; the rest are only ever imported. */
  declared: readonly string[]
  /** One that does not compile, or a template a type declares and nothing provides. */
  problems: ComponentProblem[]
  /** Whether types were checked, and what the compiler said. */
  types: { checked: boolean; problems: string[]; note?: string }
  /** The gaps marked in the templates: work left, never a problem. */
  gaps: ComponentGap[]
  /** The fields a template writes altered (story 582), which a click in the preview does not find. */
  altered: AlteredField[]
  /** Something a server action, route or middleware module starts as it loads (story 644): warned of, never refused. */
  actionWarnings: string[]
  /** The site's own routes, as its files have them (story 767). */
  routes: readonly DeclaredRoute[]
  /** And its middleware (story 770), in the order it runs. */
  middleware: readonly LoadedMiddleware[]
  /** Why middleware kept in the site's files is not run (story 770): said, never refused. */
  middlewareNotRun: string[]
  /** Story 727: what would be intercepted on the live site, by the config's rule and each action's. */
  interceptOnLive: LiveInterceptions
}

/** A problem with an action, route or middleware module, as each is loaded and worded: its file first. */
function actionProblem(siteDir: string, componentsDir: string, text: string): ComponentProblem {
  const found = /^components\/(\S+?\.[jt]sx?)(?::| did not load| and )/.exec(text)
  const file = found
    ? relative(siteDir, join(componentsDir, ...(found[1] as string).split('/')))
    : relative(siteDir, join(componentsDir, ACTIONS_DIR))
  return { file, message: text.replace(/^components\/\S+?\.[jt]sx?:?\s*/, '') }
}

/**
 * Compiles every component, and reports the templates the schema expects.
 *
 * Each file is transpiled first, because that gives the line a syntax error is
 * on, and then imported, because that is what a render does: an import that
 * cannot be resolved is as fatal as a syntax error and shows up nowhere else.
 */
export async function checkComponents(options: {
  componentsDir: string
  siteDir: string
  /** Component aliases the schema declares, from `allProperties`'s neighbours. */
  declaredComponents?: readonly string[]
  /** The site's definitions, for the types its forms are over; `schema` beside `components` unsaid. */
  schemaDir?: string
  /** Story 727: `interceptIn` in the site's config. */
  siteRule?: unknown
  /** What else answers on the site, which its own routes may not clash with (story 767). */
  routesBeside?: readonly DeclaredRoute[]
  backOfficePath?: string
  /** Story 770: the site's `middleware` as its config has it, and whether the files' may run. */
  middleware?: Parameters<typeof chainProblems>[0]
  componentMiddleware?: boolean
  /** Whether to run the TypeScript compiler too, which takes over 600 MB; it does unless told not to. */
  types?: boolean
}): Promise<ComponentCheckReport> {
  const components = listComponents(options.componentsDir)
  const problems: ComponentProblem[] = []
  const transpiler = new Bun.Transpiler({ loader: 'tsx' })

  for (const component of components) {
    const where = relative(options.siteDir, component.path)
    const source = await Bun.file(component.path).text()
    try {
      transpiler.transformSync(source)
    } catch (error) {
      // Bun's message is a bare "Syntax Error"; the line it is on hangs off
      // `position`, and without it the report says nothing anybody can act on.
      const at = (error as { position?: { line?: number; column?: number; lineText?: string } })
        .position
      const where_ = at?.line ? `:${at.line}${at.column === undefined ? '' : `:${at.column}`}` : ''
      const text = at?.lineText?.trim()
      problems.push({
        file: `${where}${where_}`,
        message: `${(error as Error).message.trim()}${text ? `  (${text})` : ''}`,
      })
      continue
    }
    // A relative import that climbs out of the root resolves today and breaks
    // the moment the component is rendered from a snapshot, which is a copy of
    // the tree and nothing above it. Refused here, where the message can say why.
    const isForm = component.alias.startsWith(`${FORMS_DIR}/`) && definesForm(source)
    for (const specifier of transpiler.scanImports(source)) {
      if (!specifier.path.startsWith('.')) continue
      const target = resolve(join(component.path, '..'), specifier.path)
      // A form names its type's file, which is read; its views are drawn without it (story 741).
      if (isForm && /\.type(\.ts)?$/.test(specifier.path)) continue
      // A type's definition is read and never run (story 499): only its type is imported.
      if (isDefinitionFile(options.componentsDir, target))
        problems.push({
          file: where,
          message:
            `imports "${specifier.path}", a type's definition, which is read and never run: ` +
            'import its type alone, as `import type { … }`.',
        })
      if (!relative(options.componentsDir, target).startsWith('..')) continue
      problems.push({
        file: where,
        message:
          `imports "${specifier.path}", which is outside components/. A component is rendered ` +
          'from a snapshot of the tree, so it can only import what the tree contains.',
      })
    }

    for (const found of unawaitedMedia(source))
      problems.push({ file: `${where}:${found.line}`, message: found.message })

    // Browser code (story 209): never imported here, where React or Vue would
    // load into the CMS, and held to the boundary instead.
    if (isClientModule(source) || component.alias.startsWith('client/')) {
      for (const specifier of transpiler.scanImports(source)) {
        if (isServerOnly(specifier.path))
          problems.push({
            file: where,
            message: `imports ${specifier.path}, which only runs on the server. Code that runs in the browser cannot use it.`,
          })
        const refusal = serverImportRefusal(options.componentsDir, component.path, specifier.path)
        if (refusal) problems.push({ file: where, message: refusal })
      }
      continue
    }

    if (where.includes('?')) {
      problems.push({
        file: where,
        message: 'has a ? in its path, so it can’t be loaded. Rename the file or its folder.',
      })
      continue
    }
    try {
      // A query does not bust Bun's module cache, so a path imported once in
      // this process answers from the registry. Harmless: the CLI checks each
      // component once and exits, and each test uses a directory of its own.
      await import(component.path)
    } catch (error) {
      problems.push({ file: where, message: (error as Error).message.trim() })
    }
  }

  // Story 644: the server actions, as a generation of the views loads them.
  const actions = await loadActions(options.componentsDir)
  for (const problem of actions.problems)
    problems.push(actionProblem(options.siteDir, options.componentsDir, problem))
  // Story 767: the routes, against each other and whatever else answers.
  const routes = await checkRoutes(
    options.componentsDir,
    options.routesBeside ?? [],
    options.backOfficePath ?? '/umbraco',
  )
  for (const problem of routes.problems)
    problems.push(actionProblem(options.siteDir, options.componentsDir, problem))
  // Story 770: the middleware kept beside them.
  const middleware = await loadMiddleware(options.componentsDir)
  for (const problem of middleware.problems)
    problems.push(actionProblem(options.siteDir, options.componentsDir, problem))
  for (const message of chainProblems(options.middleware))
    problems.push({ file: 'crombolo.config.ts', message })
  const { componentsDir, siteDir } = options
  const schemaDir = options.schemaDir ?? join(componentsDir, '..', 'schema')
  // Story 745: what runs on a decision, whose type has to ask for one.
  if (actions.decisions.length > 0) {
    const { set } = loadSchemaDirectory(schemaDir, { componentsDir })
    for (const { file, message } of decisionProblems(set, actions.decisions))
      problems.push(actionProblem(siteDir, componentsDir, `${file}: ${message}`))
  }
  // Story 741: the forms, one that does not load having been said above.
  const broken = new Set(problems.map((problem) => problem.file.replace(/:\d.*$/, '')))
  for (const found of await siteFormFindings({
    componentsDir,
    siteDir,
    set: () => loadSchemaDirectory(schemaDir, { componentsDir }).set,
    ...(actions.problems.length === 0 ? { actions: actions.ids } : {}),
  }))
    if (!broken.has(found.file))
      problems.push({ file: `${found.file}:${found.line}`, message: found.message })
  for (const folder of strayActionFolders(options.componentsDir))
    problems.push({
      file: relative(options.siteDir, folder),
      message: `server actions live in ${relative(options.siteDir, join(options.componentsDir, ACTIONS_DIR))}/, and nowhere else under components/.`,
    })

  const present = new Set(components.map((component) => component.alias))
  const declared = [...new Set(options.declaredComponents ?? [])]
  for (const alias of declared) {
    if (!isSafeAlias(alias)) {
      problems.push({
        file: relative(options.siteDir, options.componentsDir),
        message: `a content type declares the component "${alias}", which is not a path inside components/`,
      })
      continue
    }
    if (present.has(alias)) continue
    problems.push({
      file: relative(options.siteDir, componentFileFor(options.componentsDir, alias)),
      message: `a content type declares the component "${alias}", and there is no file for it`,
    })
  }

  return {
    components,
    declared: declared.filter((alias) => present.has(alias)),
    problems,
    types:
      options.types === false
        ? { checked: false, problems: [], note: 'types were not checked: nobody asked for them' }
        : await checkTypes(options.siteDir),
    gaps: findGaps(options.componentsDir, options.siteDir),
    altered: findAltered(options.componentsDir, options.siteDir),
    actionWarnings: [...actions.warnings, ...routes.warnings, ...middleware.warnings],
    routes: routes.routes,
    middleware: middleware.middleware,
    middlewareNotRun: notRunWords(
      options.middleware,
      middleware.middleware,
      options.componentMiddleware ?? true,
    ),
    interceptOnLive: liveInterceptions(options.siteRule, actions),
  }
}

/** Folders named `actions` anywhere but at the top of `components/` (story 644). */
function strayActionFolders(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string, depth: number) => {
    if (!existsSync(dir)) return
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name)
      if (!statSync(path).isDirectory()) continue
      if (name === ACTIONS_DIR && depth > 0) out.push(path)
      else if (!(name === ACTIONS_DIR && depth === 0)) walk(path, depth + 1)
    }
  }
  walk(root, 0)
  return out
}

/** A `<Gap>` in a file. A reason or `was` worked out in code cannot be read, so is null. */
export interface GapMark {
  line: number
  reason: string | null
  was: string | null
}

export interface ComponentGap extends GapMark {
  /** Relative to the site, as a problem's is. */
  file: string
}

const PACKAGE_IMPORT = /import\s*\{([^}]*)\}\s*from\s*['"]@crombolo\/crombolo['"]/g
const COMMENT = /\/\*[\s\S]*?\*\/|^[ \t]*\/\/.*$/gm
const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'" }

const decodeEntities = (text: string) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (entity, decimal, hex, name) => {
    if (decimal) return String.fromCodePoint(Number(decimal))
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16))
    return ENTITIES[name] ?? entity
  })

/** What a site calls `Gap` here: undefined when it comes from anywhere but crombolo. */
function gapName(source: string): string | undefined {
  for (const match of source.matchAll(PACKAGE_IMPORT))
    for (const part of (match[1] as string).split(',')) {
      const name = /^\s*Gap(?:\s+as\s+([\w$]+))?\s*$/.exec(part)
      if (name) return name[1] ?? 'Gap'
    }
  return undefined
}

/** The index just past the brace that closes the one at `from`, strings skipped. */
function closingBrace(source: string, from: number): number {
  let depth = 0
  for (let at = from; at < source.length; at++) {
    const c = source[at] as string
    if (c === '"' || c === "'" || c === '`') {
      for (at++; at < source.length && source[at] !== c; at++) if (source[at] === '\\') at++
    } else if (c === '{') depth += 1
    else if (c === '}' && --depth === 0) return at + 1
  }
  return source.length
}

/** The string in an attribute's `{…}`, when it is only a string. */
function literal(expression: string): string | null {
  const string = /^\s*(["'`])((?:\\[\s\S]|(?!\1)[^\\])*)\1\s*$/.exec(expression)
  if (!string || (string[1] === '`' && (string[2] as string).includes('${'))) return null
  return (string[2] as string).replace(/\\([\s\S])/g, (_, c) => (c === 'n' ? '\n' : c))
}

/** `reason` and `was` from the tag whose attributes start at `from`. */
function gapAttributes(source: string, from: number): Pick<GapMark, 'reason' | 'was'> {
  const found: Record<string, string | null> = {}
  let at = from
  while (at < source.length) {
    const rest = /^\s*(?:([\w-]+)\s*(=\s*)?)?/.exec(source.slice(at)) as RegExpExecArray
    at += rest[0].length
    const quote = source[at]
    if (rest[2] && (quote === '"' || quote === "'")) {
      const end = source.indexOf(quote, at + 1)
      if (end < 0) break
      found[rest[1] as string] = decodeEntities(source.slice(at + 1, end))
      at = end + 1
    } else if (quote === '{') {
      const end = closingBrace(source, at)
      if (rest[2]) found[rest[1] as string] = literal(source.slice(at + 1, end - 1))
      at = end
    } else if (!rest[1]) break
  }
  return { reason: found.reason ?? null, was: found.was ?? null }
}

/** Every `<Gap>` in a file's source, read rather than compiled. Pure. */
export function gapsIn(source: string): GapMark[] {
  const name = gapName(source)
  if (!name) return []
  // Blanked rather than removed, so what is left keeps its lines.
  const code = source.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, ' '))
  const tag = new RegExp(`<${name.replace(/\$/g, '\\$')}(?=[\\s/>])`, 'g')
  return [...code.matchAll(tag)].map((match) => ({
    line: code.slice(0, match.index).split('\n').length,
    ...gapAttributes(code, match.index + match[0].length),
  }))
}

/** The gaps marked across `components/`, without compiling anything. */
export function findGaps(componentsDir: string, siteDir: string): ComponentGap[] {
  return listComponents(componentsDir).flatMap((component) =>
    gapsIn(readFileSync(component.path, 'utf8')).map((gap) => ({
      file: relative(siteDir, component.path),
      ...gap,
    })),
  )
}

/** A field a component's file writes altered. */
export interface AlteredField extends AlteredValue {
  file: string
}

/** The fields written altered across `components/` (story 582), without compiling anything. */
export function findAltered(componentsDir: string, siteDir: string): AlteredField[] {
  return listComponents(componentsDir).flatMap((component) =>
    alteredIn(readFileSync(component.path, 'utf8')).map((one) => ({
      file: relative(siteDir, component.path),
      ...one,
    })),
  )
}

const MEDIA_CALL = /(\bawait\s+)?((?:[A-Za-z_$][\w$]*)(?:\??\.[A-Za-z_$][\w$]*)*)\.media\(/g

/** The index just past the parenthesis that closes the one opened before `from`. */
function closingParen(source: string, from: number): number {
  let depth = 1
  for (let at = from; at < source.length; at++) {
    const c = source[at]
    if (c === '(') depth += 1
    else if (c === ')' && --depth === 0) return at + 1
  }
  return source.length
}

/**
 * `media()` read as if it were not a promise (story 197): indexed, a property
 * read off it, destructured or iterated without `await`. Without the type
 * checker this is the check that catches a view written before media was read
 * asynchronously. A promise passed on, or returned, is left alone. Pure.
 */
export function unawaitedMedia(source: string): Array<{ line: number; message: string }> {
  const out: Array<{ line: number; message: string }> = []
  for (const match of source.matchAll(MEDIA_CALL)) {
    if (match[1]) continue
    const start = match.index ?? 0
    const end = closingParen(source, start + match[0].length)
    const call = source.slice(start, end)
    const after = source.slice(end).trimStart()
    const before = source.slice(Math.max(0, start - 200), start)
    const synchronous =
      /^(\[|\??\.(?!\.|then\b|catch\b|finally\b))/.test(after) ||
      /\[[^\]=]*\]\s*=\s*$/.test(before) ||
      /\bof\s+$/.test(before) ||
      /\.\.\.\s*$/.test(before)
    if (!synchronous) continue
    out.push({
      line: source.slice(0, start).split('\n').length,
      message:
        `${call} is read asynchronously: write (await ${call}) in an async component. ` +
        'Media is looked up as it is read, so it is awaited like any other promise.',
    })
  }
  return out
}

/** The values read asynchronously since media left the page snapshot (story 197). */
const ASYNC_VALUE = /Promise<(?:MediaWithCrops|Link|PublishedContent|RawHtml|string)\b/

/** A compiler message about one of them, with the change to make. Pure. */
export function withAwaitHint(line: string): string {
  return ASYNC_VALUE.test(line)
    ? `${line} (media, rich text and link values are read asynchronously: await them in an async component)`
    : line
}

/** The compiler to run: the site's own where it has one, else the one the CLI ships (story 499). */
function compilerFor(siteDir: string): string | undefined {
  const own = join(siteDir, 'node_modules', 'typescript', 'bin', 'tsc')
  if (existsSync(own)) return own
  try {
    const shipped = createRequire(import.meta.url).resolve('typescript/package.json')
    const tsc = join(dirname(shipped), 'bin', 'tsc')
    return existsSync(tsc) ? tsc : undefined
  } catch {
    return undefined
  }
}

/** The site's folders that are projects of their own, such as the app in `web/`: each has its own tsconfig. */
export function ownProjects(siteDir: string): string[] {
  return readdirSync(siteDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
    .filter((entry) => existsSync(join(siteDir, entry.name, 'tsconfig.json')))
    .map((entry) => entry.name)
}

/** A check's config, by the process running it; one without is an earlier release's. */
const CHECK_CONFIG = /^\.tsconfig\.check-(?:(\d+)-)?\w+\.json$/
const checkConfigs = new Set<string>()
let removesOnExit = false

function removeCheckConfig(file: string): void {
  checkConfigs.delete(file)
  rmSync(file, { force: true })
}

const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Configs a check left behind when its process was killed before it could remove them. */
function removeStaleCheckConfigs(siteDir: string): void {
  for (const name of readdirSync(siteDir)) {
    const match = CHECK_CONFIG.exec(name)
    if (!match) continue
    const pid = Number(match[1])
    const file = join(siteDir, name)
    const stale = !pid || (pid === process.pid ? !checkConfigs.has(file) : !running(pid))
    if (stale) rmSync(file, { force: true })
  }
}

/**
 * A config beside the site's that compiles all it does but its content files, which the
 * CMS's own reader checks at any size (story 504), and the projects beside it, which
 * their own configs compile. Anything the site's config already leaves out stays out.
 * It is removed after the check, and when the process exits while one runs.
 */
function withoutContent(siteDir: string): string {
  const own = readFileSync(join(siteDir, 'tsconfig.json'), 'utf8')
  const listed = /"exclude"\s*:\s*\[([^\]]*)\]/.exec(own)?.[1] ?? '"node_modules"'
  const excluded = [...listed.matchAll(/"([^"]+)"/g)].map((m) => m[1] as string)
  removeStaleCheckConfigs(siteDir)
  if (!removesOnExit) {
    removesOnExit = true
    process.on('exit', () => {
      for (const file of checkConfigs) rmSync(file, { force: true })
    })
  }
  const file = join(
    siteDir,
    `.tsconfig.check-${process.pid}-${crypto.randomUUID().slice(0, 8)}.json`,
  )
  checkConfigs.add(file)
  writeFileSync(
    file,
    JSON.stringify({
      extends: './tsconfig.json',
      exclude: [...excluded, 'content', ...ownProjects(siteDir)],
    }),
  )
  return file
}

/** `tsc --noEmit` with the site's own tsconfig: its templates against its types' definitions. */
export async function checkTypes(
  siteDir: string,
  options: {
    signal?: AbortSignal
    /** Why the compiler may not start, asked just before it would; undefined where it may. */
    refuse?: () => Promise<string | undefined>
  } = {},
): Promise<ComponentCheckReport['types']> {
  const tsc = compilerFor(siteDir)
  if (!tsc)
    return {
      checked: false,
      problems: [],
      note: 'types were not checked: `bun add -d typescript` to check them too',
    }
  if (!existsSync(join(siteDir, 'tsconfig.json')))
    return { checked: false, problems: [], note: 'types were not checked: no tsconfig.json here' }
  const refused = options.refuse && (await options.refuse())
  if (refused || options.signal?.aborted)
    return {
      checked: false,
      problems: [],
      note: `types were not checked: ${refused || 'the check was stopped'}`,
    }

  const config = withoutContent(siteDir)
  let out: string
  let err: string
  let code: number
  try {
    const proc = Bun.spawn(['bun', tsc, '--noEmit', '-p', config], {
      cwd: siteDir,
      stdout: 'pipe',
      stderr: 'pipe',
    })
    // A newer change has made this check's answer stale (story 214).
    options.signal?.addEventListener(
      'abort',
      () => {
        proc.kill()
        removeCheckConfig(config)
      },
      { once: true },
    )
    ;[out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    code = await proc.exited
  } finally {
    removeCheckConfig(config)
  }
  const lines = `${out}${err}`
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^Found \d+ error/.test(line))
    .map(withAwaitHint)
  if (code !== 0 && lines.length === 0)
    return {
      checked: false,
      problems: [],
      note: 'types were not checked: the compiler stopped before it finished',
    }
  return { checked: true, problems: lines }
}

/** Where a component with this alias lives: `<alias>.tsx`, or `<alias>/page.tsx` as a folder. */
export function componentFileFor(
  root: string,
  alias: string,
  options: { folder?: boolean } = {},
): string {
  if (!isSafeAlias(alias)) throw new Error(`"${alias}" is not a path inside components/`)
  if (
    !options.folder &&
    existsSync(join(root, alias, 'page.tsx')) &&
    !existsSync(join(root, `${alias}.tsx`))
  )
    return join(root, alias, 'page.tsx')
  return options.folder ? join(root, alias, 'page.tsx') : join(root, `${alias}.tsx`)
}

/** What an e-mail template looks like: a default export over `EmailProps`. */
export function emailScaffold(alias: string): string {
  const name = componentName(alias)
  return `import type { EmailProps } from '@crombolo/crombolo'

export default function ${name}({ form, fields, site }: EmailProps) {
  return (
    <html lang="en">
      <body>
        <h1>{form.name}</h1>
        <table>
          {fields.map((field) => (
            <tr>
              <th>{field.caption}</th>
              <td>
                {field.leftOut
                  ? 'Not included'
                  : field.answered
                    ? field.values.join(', ')
                    : 'Not answered'}
              </td>
            </tr>
          ))}
        </table>
        <p>
          Sent from <a href={site.url}>{site.name}</a>
        </p>
      </body>
    </html>
  )
}
`
}

/** The folder e-mail templates live in, as an alias prefix. */
export const EMAIL_FOLDER = 'emails/'

/** What a component looks like: a function, taking whatever imports it hands it. */
export function componentScaffold(alias: string): string {
  const name = componentName(alias)
  return `import type { PublishedContent } from '@crombolo/crombolo'

export function ${name}({ model }: { model: PublishedContent }) {
  return <p>{model.name}</p>
}
`
}

/** A PascalCase identifier from an alias, which may be a path. */
export function componentName(alias: string): string {
  const base = alias.split('/').pop() ?? alias
  const cleaned = base.replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) =>
    next ? next.toUpperCase() : '',
  )
  const name = cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
  return /^[A-Za-z]/.test(name) ? name : `Component${name}`
}

export type AssetKind = 'stylesheet' | 'script'

export interface AssetFile {
  kind: AssetKind
  name: string
  path: string
}

/** Umbraco's places, which the backoffice's own editors read and write. */
export function assetDirs(config: {
  stylesheetsDir: string
  scriptsDir: string
}): Record<AssetKind, { dir: string; extension: string }> {
  return {
    stylesheet: { dir: config.stylesheetsDir, extension: '.css' },
    script: { dir: config.scriptsDir, extension: '.js' },
  }
}

export function listAssets(config: { stylesheetsDir: string; scriptsDir: string }): AssetFile[] {
  const out: AssetFile[] = []
  for (const [kind, where] of Object.entries(assetDirs(config)) as Array<
    [AssetKind, { dir: string; extension: string }]
  >) {
    if (!existsSync(where.dir)) continue
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir).sort()) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) {
          walk(path)
          continue
        }
        if (name.endsWith(where.extension))
          out.push({ kind, name: relative(where.dir, path), path })
      }
    }
    walk(where.dir)
  }
  return out
}

/** The file `assets new` writes: enough to be valid and obviously a starting point. */
export function assetScaffold(kind: AssetKind, name: string): string {
  return kind === 'stylesheet'
    ? `/* ${name} — linked from a view with <link rel="stylesheet" href="/css/${name}"> */\n`
    : `// ${name} — loaded by a view with <script src="/scripts/${name}"></script>\n`
}

/** The site's components a `layout` setting may name: all but types' templates (stories 312, 520). */
export const siteLayouts = (componentsDir: string): string[] =>
  listComponents(componentsDir)
    .map((component) => component.alias)
    .filter((alias) => !alias.startsWith(`${CONTENT_TYPES_DIR}/`))
    .sort()
