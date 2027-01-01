/** A site's own `.env`, for a test whose shell gives the settings that only one site can have (story 1264). */
const OWN = [
  'CROMBOLO_DB',
  'CROMBOLO_POSTGRES_URL',
  'DATABASE_URL',
  'CROMBOLO_SQLITE_FILE',
  'CROMBOLO_SECRET_KEY',
]

export const ownSettings = (env: Record<string, string | undefined>): string =>
  OWN.filter((name) => env[name])
    .map((name) => `${name}=${env[name]}\n`)
    .join('')
