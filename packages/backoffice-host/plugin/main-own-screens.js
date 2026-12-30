/**
 * Story 1114: the plugin's own screens in Main: forms, server code, and the settings a workspace
 * holds. Each is read only there, with *Edit in workspace* where its Save would be.
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { actionMenu } from './dialog-actions.js'
import './edit-in-workspace.js'
import { askedFor } from './main-read-only-model.js'

/** The file a workspace keeps each settings screen's values in (story 544), its name as an item. */
export const SETTINGS_FILES = {
  seo: 'settings/seo.jsonl',
  mediaAccess: 'settings/media-access.jsonl',
  synonyms: 'settings/synonyms.jsonl',
}

/** *Edit in workspace*, for a footer or a header; nothing where it isn't offered. */
export const editButton = (
  stands,
  { kind, item, named, placement = 'top-end', stay = false, onThere },
) =>
  stands?.edit
    ? actionMenu(html`<crombolo-edit-in-workspace
        placement=${placement}
        ?stay=${stay}
        @crombolo-in-workspace=${onThere}
        .asked=${askedFor({ kind, unique: item })}
        .named=${named}
      ></crombolo-edit-in-workspace>`)
    : nothing
