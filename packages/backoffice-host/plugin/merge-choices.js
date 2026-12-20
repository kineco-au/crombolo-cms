/**
 * Story 696: the choices the site's extensions ask at a merge, as radio groups in *Send for
 * approval* and the merge view, each at its default, and the request's menu in the Inbox. The
 * words are each extension's own; only "Changed by <name>" is the back office's.
 */
import { css, html } from '@umbraco-cms/backoffice/external/lit'

/** One radio group per choice, its legend the choice's label. */
export function choiceGroups(choices, picks, onPick) {
  return (choices ?? []).map(
    (choice) =>
      html`<fieldset class="field merge-choice">
        <legend class="label">${choice.label}</legend>
        ${choice.options.map(
          (option) =>
            html`<label class="choice">
              <input
                type="radio"
                name=${`choice-${choice.key}`}
                .checked=${(picks[choice.key] ?? choice.default) === option.key}
                @change=${() => onPick(choice.key, option.key)}
              />
              ${option.label}
            </label>`,
        )}
      </fieldset>`,
  )
}

export const choiceGroupStyles = css`
  .merge-choice {
    display: flex;
    flex-direction: column;
    gap: var(--uui-size-space-2);
    margin: 0;
    padding: 0;
    border: 0;
  }
  .merge-choice .label {
    margin: 0;
    padding: 0;
    font-weight: 700;
  }
  .merge-choice .choice {
    display: inline-flex;
    align-items: center;
    gap: var(--uui-size-space-3);
    min-height: 36px;
    font-weight: normal;
  }
`
