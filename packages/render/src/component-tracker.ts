/**
 * What the JSX runtime calls for each component: only while component stacks are recorded
 * (story 214) or a developer render is under way (story 799), and otherwise not there.
 */
import { recordStacks, trackComponent, tracking } from './component-stack.ts'
import { countRenders, Drawing, startDrawn } from './developer-render.ts'
import {
  COMPONENT_TRACKER,
  type Component,
  type ComponentTracker,
  type ElementProps,
  type Html,
  renderChild,
  toHtml,
} from './jsx-runtime.ts'

const shared = globalThis as Record<symbol, unknown>

const track: ComponentTracker = (type: Component, props: ElementProps): Html => {
  const call = () => trackComponent(type.name || 'Anonymous', () => type(props))
  const recording = startDrawn({ kind: 'component', type, props })
  if (!recording) return toHtml(renderChild(call()))
  try {
    return toHtml(
      recording.run(() => renderChild(call())),
      recording.done,
      recording.failed,
    )
  } catch (error) {
    return recording.failed(error)
  }
}

function setTracker(by: 1 | -1 | 0): void {
  if (countRenders(by) || tracking()) shared[COMPONENT_TRACKER] = track
  else delete shared[COMPONENT_TRACKER]
}

/** Starts recording component stacks in this process. */
export function enableComponentStack(): void {
  recordStacks()
  setTracker(0)
}

/** Draws a page as a developer render, with what it recorded; `draw` never throws. */
export async function developerRender<T>(
  draw: () => Promise<T>,
): Promise<{ result: T; drawing: Drawing; ms: number }> {
  const drawing = new Drawing()
  setTracker(1)
  try {
    const result = await drawing.run(draw)
    return { result, drawing, ms: performance.now() - drawing.started }
  } finally {
    drawing.over = true
    setTracker(-1)
  }
}
