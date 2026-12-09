/**
 * The person's workspace, for back-office code (story 553): which one they work in, a switch
 * to another, and the event each switch fires. Its own subpath because the consumer is a
 * browser bundle; nothing here imports anything server-side.
 *
 *   import { chooseWorkspace, currentWorkspace, WORKSPACE_CHOSEN } from '@crombolo/crombolo/workspace'
 */
export {
  type ChosenWorkspace,
  chooseWorkspace,
  currentWorkspace,
  WORKSPACE_CHOSEN,
} from '@crombolo/backoffice-host/workspace'
