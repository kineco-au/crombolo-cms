/** What each remote route is handed (story 543), so one table mounts another's. */
import type { Principal } from '@crombolo/api-management/domain'

export interface RemoteContext {
  request: Request
  url: URL
  principal: Principal
}
