/**
 * Story 625: a stand-in for Google, as far as `googleAnalytics()` asks of it. It gives a token
 * only for an assertion signed by its service account's key, for Google's audience, with the
 * narrowest scope and an hour at most; answers the Data API's reports with that token; and
 * serves a tag that sends each page it is told of, and sets a cookie, as Google's does.
 */
import { generateKeyPairSync } from 'node:crypto'
import { importSPKI, jwtVerify } from 'jose'

export const GOOGLE_PROPERTY = '412883907'
const EMAIL = 'figures@example-project.iam.gserviceaccount.com'
const AUDIENCE = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'

/** A service account's key as Google gives it, made here, and the public half that checks it. */
export function serviceAccount() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })
  const json = JSON.stringify({
    type: 'service_account',
    project_id: 'example-project',
    private_key_id: 'key-id-1',
    private_key: privateKey,
    client_email: EMAIL,
    token_uri: AUDIENCE,
  })
  return { json, privateKey, publicKey }
}

export interface GoogleReport {
  dimensions?: Array<{ name: string }>
  metrics: Array<{ name: string }>
  dateRanges: Array<{ startDate: string; endDate: string; name?: string }>
  dimensionFilter?: unknown
  limit?: number
  returnPropertyQuota?: boolean
}

export type GoogleAnswering =
  | 'ok'
  | 'busy'
  | 'down'
  | 'api-off'
  | 'no-property'
  | 'token-withdrawn'
  | 'key-disabled'
  | 'clock'

/** Google's tag, as far as Crombolo uses it: what is queued on `dataLayer`, then each push. */
const tag = (origin: string) => `document.documentElement.dataset.google = 'yes';
document.cookie = '_ga=GA1.1.1.1; path=/';
(function () {
  function take(given) {
    if (given[0] !== 'event') return;
    fetch(${JSON.stringify(`${origin}/g/collect`)}, { method: 'POST', body: JSON.stringify([given[1], given[2]]), mode: 'no-cors', keepalive: true });
  }
  var queued = window.dataLayer || [];
  for (var i = 0; i < queued.length; i++) take(queued[i]);
  queued.push = function (given) { take(given); return Array.prototype.push.call(queued, given); };
})();
`

/** A path with its views and visitors, and its views in the period before. */
export type PageFigures = [path: string, views: number, visitors: number, before: number]

const PAGES: PageFigures[] = [
  ['/', 120, 80, 50],
  ['/ferry', 60, 50, 40],
  ['/products/gift-box', 20, 15, 10],
]

export function serveGoogle(
  publicKey: string,
  port = 0,
  ownProperty = GOOGLE_PROPERTY,
  pages: readonly PageFigures[] = PAGES,
) {
  const asked: GoogleReport[] = []
  const requests: string[] = []
  const assertions: string[] = []
  const tokens: string[] = []
  const state = {
    answering: 'ok' as GoogleAnswering,
    thresholded: false,
    empty: false,
    remaining: { day: 190_000, hour: 39_000, project: 13_000 },
    expiresIn: 3599,
  }

  const row = (dimensions: string[], metrics: number[]) => ({
    dimensionValues: dimensions.map((value) => ({ value })),
    metricValues: metrics.map((value) => ({ value: String(value) })),
  })
  const rowsFor = (report: GoogleReport) => {
    const names = (report.dimensions ?? []).map((d) => d.name).join()
    const first = report.dateRanges[0]
    if (names === '')
      return report.dateRanges.map((r) =>
        row([r.name ?? ''], r.name === 'before' ? [80, 60] : [100, 70]),
      )
    if (names === 'date') return [row([first?.startDate.replaceAll('-', '') ?? ''], [9])]
    if (names === 'sessionSource')
      return [row(['(direct)'], [10]), row(['google'], [30]), row(['(not set)'], [2])]
    if (names === 'deviceCategory')
      return [row(['mobile'], [25]), row(['desktop'], [15]), row(['smart tv'], [1])]
    if (names === 'hostName,pagePath') {
      const before = report.metrics.length === 1
      return [
        row(['(not set)', '(other)'], before ? [500] : [500, 400]),
        ...pages.map(([path, views, visitors, viewsBefore]) =>
          row(['localhost', path], before ? [viewsBefore] : [views, visitors]),
        ),
      ].slice(0, report.limit)
    }
    return []
  }
  const report = (given: GoogleReport) => {
    asked.push(given)
    const rows = state.empty ? [] : rowsFor(given)
    return {
      ...(rows.length > 0 ? { rows } : {}),
      rowCount: rows.length,
      metadata: {
        currencyCode: 'AUD',
        timeZone: 'Australia/Brisbane',
        ...(state.thresholded ? { subjectToThresholding: true } : {}),
      },
      ...(given.returnPropertyQuota
        ? {
            propertyQuota: {
              tokensPerDay: { consumed: 4, remaining: state.remaining.day },
              tokensPerHour: { consumed: 4, remaining: state.remaining.hour },
              tokensPerProjectPerHour: { consumed: 4, remaining: state.remaining.project },
            },
          }
        : {}),
      kind: 'analyticsData#runReport',
    }
  }
  const error = (code: number, status: string, message: string, reason?: string) =>
    Response.json(
      { error: { code, status, message, ...(reason ? { details: [{ reason }] } : {}) } },
      { status: code },
    )

  async function token(request: Request): Promise<Response> {
    const form = new URLSearchParams(await request.text())
    const given = form.get('assertion') ?? ''
    assertions.push(given)
    const refused = (error_description: string) =>
      Response.json({ error: 'invalid_grant', error_description }, { status: 400 })
    if (state.answering === 'key-disabled') return refused('Invalid JWT Signature.')
    if (state.answering === 'clock')
      return refused(
        'Invalid JWT: Token must be a short-lived token (60 minutes) and in a reasonable timeframe. Check your iat and exp values in the JWT claim.',
      )
    if (form.get('grant_type') !== 'urn:ietf:params:oauth:grant-type:jwt-bearer')
      return refused('Bad grant')
    try {
      const { payload } = await jwtVerify(given, await importSPKI(publicKey, 'RS256'), {
        algorithms: ['RS256'],
        audience: AUDIENCE,
        issuer: EMAIL,
        typ: 'JWT',
        requiredClaims: ['iat', 'exp'],
      })
      const { iat = 0, exp = 0, scope } = payload
      if (scope !== SCOPE) return refused(`Scope ${String(scope)}`)
      if (exp - iat > 3600 || Math.abs(Date.now() / 1000 - iat) > 60) return refused('Bad times')
    } catch {
      return refused('Invalid JWT Signature.')
    }
    const made = `ya29.stand-in-token-${tokens.length + 1}`
    tokens.push(made)
    return Response.json({
      access_token: made,
      expires_in: state.expiresIn,
      token_type: 'Bearer',
    })
  }

  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    async fetch(request) {
      const url = new URL(request.url)
      requests.push(url.pathname)
      const open = { 'access-control-allow-origin': '*' }
      if (url.pathname === '/gtag/js')
        return new Response(tag(url.origin), {
          headers: { 'content-type': 'text/javascript', ...open },
        })
      if (url.pathname === '/g/collect') return new Response(null, { status: 204, headers: open })
      if (url.pathname === '/token') return token(request)
      const found = /^\/v1beta\/properties\/(\d+):(runReport|batchRunReports)$/.exec(url.pathname)
      if (!found) return new Response('Not Found', { status: 404 })
      const bearer = request.headers.get('authorization')?.replace('Bearer ', '') ?? ''
      if (!tokens.includes(bearer)) return error(401, 'UNAUTHENTICATED', `Bad token ${bearer}`)
      if (state.answering === 'token-withdrawn' && bearer === tokens[0])
        return error(401, 'UNAUTHENTICATED', 'Token revoked')
      if (state.answering === 'busy') return error(429, 'RESOURCE_EXHAUSTED', 'Exhausted tokens')
      if (state.answering === 'down') return new Response('', { status: 503 })
      if (state.answering === 'api-off')
        return error(403, 'PERMISSION_DENIED', 'API has not been used', 'SERVICE_DISABLED')
      if (state.answering === 'no-property') return error(404, 'NOT_FOUND', 'No such property')
      if (found[1] !== ownProperty)
        return error(403, 'PERMISSION_DENIED', 'User does not have sufficient permissions')
      const body = (await request.json()) as GoogleReport & { requests?: GoogleReport[] }
      if (found[2] === 'runReport') return Response.json(report(body))
      return Response.json({ reports: (body.requests ?? []).map(report) })
    },
  })
  return {
    address: `http://127.0.0.1:${server.port}`,
    /** Every report asked for. */
    asked,
    /** Every path asked for, the token's included. */
    requests,
    /** What it was given and gave, none of which may be shown. */
    assertions,
    tokens,
    state,
    stop: () => server.stop(true),
  }
}
