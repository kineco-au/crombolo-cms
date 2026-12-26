/** Two versions of a page side by side, as the History tab and the Inbox draw them. */
import { css, html, nothing } from '@umbraco-cms/backoffice/external/lit'

const sides = (row, above) =>
  [row.from, row.to].map(
    (side, at) =>
      html`<td>${above?.(row, at)}${side.map((s) => html`<span class=${s.k}>${s.t}</span>`)}</td>`,
  )

/**
 * A table for each language's changes.
 *
 * @param {ReturnType<typeof import('./history-model.js').compareGroups>} groups
 * @param {{ before: string, after: string, varies?: boolean, named?: (row: any) => unknown,
 *   removed?: string, above?: (row: any, side: 0 | 1) => unknown }} words
 *   the two columns' headings, what a row's first cell holds in place of its name, what is said
 *   of a property gone since, and what a side shows above its words
 */
export const comparisonTables = (
  groups,
  { before, after, varies = false, named, removed = 'No longer on the page', above },
) =>
  groups.map(
    (group) => html`${varies ? html`<h3>${group.name}</h3>` : nothing}
      <table>
        <thead>
          <tr>
            <th scope="col">Property</th>
            <th scope="col">${before}</th>
            <th scope="col">${after}</th>
          </tr>
        </thead>
        <tbody>
          ${group.rows.map(
            (row) => html`<tr>
                <th scope="row">
                  ${
                    row.removed
                      ? html`${row.name}<br /><small>${removed}</small>`
                      : (named?.(row) ?? row.name)
                  }
                </th>
                ${row.blocks ? html`<td></td><td></td>` : sides(row, above)}
              </tr>
              ${(row.blocks ?? []).map(
                (block) => html`<tr class="block">
                  <th scope="row">${block.name}<br /><small>${block.state}</small></th>
                  ${sides(block)}
                </tr>`,
              )}`,
          )}
        </tbody>
      </table>`,
  )

export const comparisonStyles = css`
  h3 {
    margin: var(--uui-size-space-5) 0 var(--uui-size-space-2);
    font-size: var(--uui-type-default-size);
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    text-align: left;
    vertical-align: top;
    padding: var(--uui-size-space-3);
    border-bottom: 1px solid var(--uui-color-divider);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  th {
    white-space: normal;
    overflow-wrap: break-word;
  }
  .block th {
    padding-left: var(--uui-size-space-6);
    font-weight: normal;
  }
  .del {
    background: #fde7d3;
    color: #7c2d12;
    text-decoration: line-through;
  }
  .add {
    background: #dbeafe;
    color: #1e3a8a;
    text-decoration: underline;
    text-decoration-thickness: 2px;
  }
`
