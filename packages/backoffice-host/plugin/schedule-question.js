/**
 * Story 778: the site's one merge choice asked in Umbraco's schedule dialog, below the times, the
 * person's default picked. Drawn in the place the fork's dialog keeps for it, only while
 * *Schedule publish* of *Publish to Main* asks it; any other schedule shows the dialog as it was.
 */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { UmbLitElement } from '@umbraco-cms/backoffice/lit-element'
import { choiceGroupStyles, choiceGroups } from './merge-choices.js'

/** The choice being asked and the option picked, `{ choice, option }`. */
let asking

/** Asks `choice` in the next schedule dialog; the function answered ends that, giving the option picked. */
export function askInSchedule(choice) {
  const asked = { choice, option: choice.default }
  asking = asked
  return () => {
    if (asking === asked) asking = undefined
    return asked.option
  }
}

export class CromboloScheduleQuestionElement extends UmbLitElement {
  render() {
    const asked = asking
    if (!asked) return nothing
    return html`${choiceGroups(
      [asked.choice],
      { [asked.choice.key]: asked.option },
      (_choice, option) => {
        asked.option = option
        this.requestUpdate()
      },
    )}`
  }

  static styles = [
    choiceGroupStyles,
    css`
      .merge-choice {
        margin-top: var(--uui-size-space-5, 18px);
      }
    `,
  ]
}

if (!customElements.get('crombolo-schedule-question'))
  customElements.define('crombolo-schedule-question', CromboloScheduleQuestionElement)
