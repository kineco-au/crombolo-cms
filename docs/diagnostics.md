# Diagnostics in the backoffice

What the Settings section's health checks and the system information dialog
tell an administrator, and what became of Umbraco's telemetry and profiling screens, and
why each answer is the one it is. Built in story `047`. For the request trace and heap
report that `docker compose up` turns on, see [`operations.md`](operations.md); for what
the log files and the console hold, [`logging.md`](logging.md); for the log viewer,
[`stories/05_completed/040-the-log-viewer.md`](stories/05_completed/040-the-log-viewer.md).

## Health checks

Umbraco's checks are about IIS, `web.config` and HTTPS headers. None of that
exists here, so the checks are for what actually goes wrong on this kind of
site. They live in `packages/server/src/adapters/health.ts` behind the
`DiagnosticsPort` (`packages/api-management/src/ports-diagnostics.ts`), and need
the Settings section.

| Group | Check | Says |
| --- | --- | --- |
| Database | Database connection | whether the database answers, which dialect, and where (credentials left out) |
| Database | Database upgrades | framework migrations and bundle steps still to run, and a schema state ahead of or behind this node; a Warning, naming them, for a database a newer release moved on by steps that only add, which this release runs on (story 468) |
| Media | Media storage | a small file written, read back and removed — on disk, S3 or Azure alike |
| E-mail | E-mail delivery | whether a provider is configured, and which features are off until one is |
| Servers | Servers | every node seen in the last minute, its role, release and schema, and a warning when releases or schema files disagree |
| Servers | Outgoing changes | whether changes are reaching webhooks and the people who asked to hear of them |
| Search | Search providers | which search the back office and the site use, and whether each answers ([`search.md`](search.md)) |
| Content | Approval workflows | each workflow stage nobody could approve, its groups, and how many pages wait at it (story 229) |
| Content | Blocks | each page and Library item whose blocks its next save would refuse, with the path into its value and Umbraco's words for each problem; they keep rendering meanwhile. `crombolo content check` lists the same (story 456, [`api-contract.md`](api-contract.md), "Blocks are validated as Umbraco's are") |
| Content | Workspaces | each open workspace made before 0.94, which is neither opened nor published until `crombolo upgrade definitions` converts it; it can still be discarded; and each file whose text is lost, in a workspace, in Main's list or in a recorded change (story 529) |
| Content | Member groups | each page and media item in Main, outside the recycle bin, whose access names a member group that doesn't exist, as a rename before 0.115.0 left it; and each setting, sign-in service and route of the site's code that names one. An Error for `members.groups`, whose missing groups the site's code can't add members to. Where the live site holds the members, its groups are asked for, and a Warning says when it isn't answering (story 850). From the command line, routes are not looked at |
| Site | Routes and pages | a route in the site's code answering at an address a published page also has, which hides the page |
| Site | Site settings | each site has at most one settings page, directly below its top page |
| Site | Installing code | who may install code, code waiting for a restart, and installed extensions that cannot be used |

The Servers check reads `server.crombolo_version` (migration 034), written by
every node at boot and on each poll beside the schema version it already wrote.
A row from before 0.12.0 reads "of an unknown release" until that node upgrades.

**No check offers an action.** Each reports; the fix is a configuration change,
not something a button should do to a running site, so
`POST /health-check/execute-action` answers 400 saying so.

## Telemetry and profiling

Both are gone, deliberately rather than missing: neither screen is vendored
([Nothing sent out](backoffice-hosting.md#nothing-sent-out)), and their
endpoints answer **410 Gone** with a problem detail saying why.

- **Telemetry** is not collected, and nothing is sent anywhere. Its three
  endpoints (`GET /telemetry`, `GET` and `POST /telemetry/level`) answer
  **410 Gone** with a problem detail saying so, rather than pretending to a
  level. The back office has no screen for it: Umbraco's consent dashboard is
  not vendored ([Nothing sent out](backoffice-hosting.md#nothing-sent-out)).
- **Profiling**: there is no profiler (Umbraco's is MiniProfiler, which is
  .NET). `GET` and `PUT /profiling/status` answer 410 Gone, and the Settings
  section has no Profiling dashboard. What one page's time went on, by component
  and lookup, is in Page tools in preview and in `crombolo content
  inspect <page> --timing` (story 804,
  [`rendering.md`](rendering.md#what-a-page-cost-to-draw)).

## Troubleshooting

`GET /server/troubleshooting` is the system information dialog's list: the
Crombolo, backoffice and Bun versions, the operating system, the mode, the node
and its role, the database and where it is, the schema, the upgrade policy, the
media store, e-mail, the log level, the time zone and the server time.

**Secrets are omitted by construction:** each line is built from a value that
holds none (a store's `description`, `describeDatabase`, which drops the
Postgres user and password), rather than by filtering a dump of the
configuration. The admin password, API keys and the Git settings are
never read.
