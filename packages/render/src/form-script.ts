/**
 * The progressive-enhancement script for a rendered form: conditions, and a form
 * drawn with `<FormStep>` (story 741) one step at a time.
 *
 * Held as a string rather than a file so it travels with the package and needs
 * no build step or path resolution. It is small on purpose: the server
 * re-evaluates every condition anyway, so this only decides what a visitor
 * *sees* between keystrokes. A visitor without JavaScript gets the server's
 * answer when they submit, which is the same answer.
 *
 * Mirrors `conditionApplies`/`ruleHolds` in `@crombolo/core`. The two are kept in
 * step by `tests/forms-conditions.test.ts`, which runs the same cases through
 * both.
 */
import { ACTION_STEP_FIELD } from '@crombolo/common'

export const FORM_SCRIPT_PATH = '/crombolo/forms.js'

export const FORM_SCRIPT = `/* crombolo forms: conditions and steps */
(function () {
  if (window.__cromboloForms) return

  function valuesOf(form, alias) {
    var out = []
    var inputs = form.querySelectorAll('[name="' + alias.replace(/"/g, '\\\\"') + '"]')
    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i]
      if ((input.type === 'checkbox' || input.type === 'radio') && !input.checked) continue
      if (input.value !== undefined && String(input.value).trim() !== '') out.push(String(input.value).trim())
    }
    return out
  }

  function numeric(a, b) {
    var x = Number(a)
    var y = Number(b)
    return isFinite(x) && isFinite(y) ? x - y : undefined
  }

  function rule(form, r) {
    var values = valuesOf(form, r.field)
    var target = r.value === undefined ? '' : r.value
    var first = values.length > 0 ? values[0] : ''
    switch (r.operator) {
      case 'equals': return values.indexOf(target) !== -1
      case 'notEquals': return values.indexOf(target) === -1
      case 'contains': return values.some(function (v) { return v.indexOf(target) !== -1 })
      case 'notContains': return !values.some(function (v) { return v.indexOf(target) !== -1 })
      case 'startsWith': return first.indexOf(target) === 0
      case 'endsWith': return first.length >= target.length && first.slice(first.length - target.length) === target
      case 'greaterThan': {
        var g = numeric(first, target)
        return g === undefined ? first > target : g > 0
      }
      case 'lessThan': {
        var l = numeric(first, target)
        return l === undefined ? first < target : l < 0
      }
      case 'isEmpty': return values.length === 0
      case 'isNotEmpty': return values.length > 0
      default: return true
    }
  }

  function shown(form, condition) {
    if (!condition || !condition.rules || condition.rules.length === 0) return true
    var matched = condition.match === 'any'
      ? condition.rules.some(function (r) { return rule(form, r) })
      : condition.rules.every(function (r) { return rule(form, r) })
    return condition.action === 'hide' ? !matched : matched
  }

  function apply(form) {
    var conditional = form.querySelectorAll('[data-condition]')
    for (var i = 0; i < conditional.length; i++) {
      var element = conditional[i]
      var condition
      try {
        condition = JSON.parse(element.getAttribute('data-condition'))
      } catch (error) {
        continue
      }
      var visible = shown(form, condition)
      element.hidden = !visible
      // A hidden field must not be required, or the browser refuses to submit a
      // form over something nobody can see.
      var wasRequired = element.getAttribute('data-required') === 'true'
      var inputs = Array.prototype.slice.call(element.querySelectorAll('input, select, textarea'))
      // A field's input drawn apart from it carries the condition itself.
      if (element.matches && element.matches('input, select, textarea')) inputs.push(element)
      for (var j = 0; j < inputs.length; j++) {
        var input = inputs[j]
        if (visible) {
          if (input.dataset.cromboloRequired === 'true' || wasRequired) input.required = true
        } else {
          if (input.required) input.dataset.cromboloRequired = 'true'
          input.required = false
        }
      }
    }
  }

  /** Drawn with <FormStep>: each step has buttons of its own. */
  function stepped(form) {
    return form.getAttribute('data-steps') === 'true'
  }

  function stepsOf(form) {
    return Array.prototype.slice.call(form.querySelectorAll('[data-form-step]'))
  }

  /** The inputs of a step that are answers, by the names they are sent under. */
  function namesIn(step) {
    var names = []
    var inputs = step.querySelectorAll('[name]')
    for (var i = 0; i < inputs.length; i++)
      if (names.indexOf(inputs[i].name) === -1) names.push(inputs[i].name)
    return names
  }

  /** Whether a condition hides an input, itself or through what it is in. */
  function hiddenByCondition(input) {
    for (var at = input; at && !at.hasAttribute('data-form-step'); at = at.parentElement)
      if (at.hasAttribute('data-condition') && at.hidden) return true
    return false
  }

  /** A step is closed when it asks something and a condition hides all it asks. */
  function open(step) {
    var inputs = step.querySelectorAll('[name]')
    for (var i = 0; i < inputs.length; i++) if (!hiddenByCondition(inputs[i])) return true
    return inputs.length === 0
  }

  /** The next step a visitor can reach from \`from\`, going \`step\` (1 or -1); -1 when none. */
  function neighbour(form, from, step) {
    var steps = stepsOf(form)
    for (var i = from + step; i >= 0 && i < steps.length; i += step) if (open(steps[i])) return i
    return -1
  }

  function current(form) {
    return Number(form.getAttribute('data-step-current') || 0)
  }

  function layout(form) {
    if (!stepped(form)) return
    var steps = stepsOf(form)
    var at = current(form)
    // A condition can close the step a visitor is on: go back to one that is open.
    if (!steps[at] || !open(steps[at])) {
      var back = neighbour(form, at, -1)
      at = back === -1 ? neighbour(form, -1, 1) : back
      form.setAttribute('data-step-current', String(at))
    }
    for (var i = 0; i < steps.length; i++) steps[i].hidden = i !== at
    var last = neighbour(form, at, 1) === -1
    layoutStep(form, steps[at], neighbour(form, at, -1) === -1, last)
  }

  function layoutStep(form, step, first, last) {
    var back = step.querySelector('[data-step="back"]')
    var next = step.querySelector('[data-step="next"]')
    if (back) back.hidden = first
    if (next) next.hidden = last
    // What sends the form, and the fields its markup left out, come with the last step.
    var ends = form.querySelectorAll(
      'button[type="submit"], button:not([type]), input[type="submit"], input[type="image"], .crombolo-form__left-out'
    )
    for (var i = 0; i < ends.length; i++) ends[i].hidden = !last
    // The browser would refuse to go on for a field of a step not reached yet.
    form.noValidate = !last
  }

  /** Where a field's message goes: the field, else beside its input, else the step. */
  function placeFor(step, alias) {
    var field = step.querySelector('[data-field="' + alias + '"]')
    if (field) return field
    var input = step.querySelector('[name="' + alias + '"]')
    return (input && input.parentElement) || step
  }

  function showErrors(step, errors) {
    var old = step.querySelectorAll('[data-step-error]')
    for (var i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i])
    var marked = step.querySelectorAll('.crombolo-form__field--invalid')
    for (var j = 0; j < marked.length; j++) marked[j].classList.remove('crombolo-form__field--invalid')
    var first = null
    for (var k = 0; k < errors.length; k++) {
      var field = placeFor(step, errors[k].field)
      if (field !== step) field.classList.add('crombolo-form__field--invalid')
      var message = document.createElement('p')
      message.className = 'crombolo-form__error'
      message.setAttribute('role', 'alert')
      message.setAttribute('data-step-error', 'true')
      message.textContent = errors[k].message
      field.appendChild(message)
      if (!first) first = field.querySelector('input, select, textarea')
    }
    if (first) first.focus()
  }

  function go(form, to) {
    form.setAttribute('data-step-current', String(to))
    layout(form)
    var step = stepsOf(form)[to]
    if (step && step.scrollIntoView) step.scrollIntoView({ block: 'start' })
    var input = step && step.querySelector('input:not([type="hidden"]), select, textarea')
    if (input) input.focus()
  }

  /** Checks this step on the server, then moves on. A failure to reach it moves on too: the submit checks everything. */
  function next(form) {
    var at = current(form)
    var to = neighbour(form, at, 1)
    if (to === -1) return
    var step = stepsOf(form)[at]
    var button = step.querySelector('[data-step="next"]')
    if (button) button.disabled = true
    var data = new FormData(form)
    var names = namesIn(step)
    for (var n = 0; n < names.length; n++) data.append('${ACTION_STEP_FIELD}', names[n])
    fetch(form.getAttribute('action'), {
      method: 'POST',
      body: data,
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    })
      .then(function (response) {
        return response.json().catch(function () { return { ok: response.ok } })
      })
      .catch(function () { return { ok: true } })
      .then(function (result) {
        if (button) button.disabled = false
        if (result && result.ok === false && result.errors) return showErrors(step, result.errors)
        showErrors(step, [])
        go(form, to)
      })
  }

  function attachSteps(form) {
    if (!stepped(form)) return
    // After a refused submission, open on the first step the server complained about.
    var steps = stepsOf(form)
    for (var i = 0; i < steps.length; i++)
      if (steps[i].querySelector('.crombolo-form__field--invalid, [aria-invalid="true"]')) {
        form.setAttribute('data-step-current', String(i))
        break
      }
    layout(form)
    var nextButtons = form.querySelectorAll('[data-step="next"]')
    var backButtons = form.querySelectorAll('[data-step="back"]')
    for (var n = 0; n < nextButtons.length; n++)
      nextButtons[n].addEventListener('click', function () { next(form) })
    for (var b = 0; b < backButtons.length; b++)
      backButtons[b].addEventListener('click', function () {
        var to = neighbour(form, current(form), -1)
        if (to !== -1) go(form, to)
      })
    // Enter on an earlier step means "next", not "submit".
    form.addEventListener('submit', function (event) {
      if (neighbour(form, current(form), 1) === -1) return
      event.preventDefault()
      next(form)
    })
  }

  function attach(form) {
    apply(form)
    attachSteps(form)
    form.addEventListener('input', function () { apply(form); layout(form) })
    form.addEventListener('change', function () { apply(form); layout(form) })
  }

  // Also the guard against running twice, which two forms on a page would
  // otherwise do. Exposed rather than a bare flag so the suite can hold these
  // two functions against the server's own -- see tests/forms-conditions.
  window.__cromboloForms = { rule: rule, shown: shown, apply: apply, layout: layout, neighbour: neighbour }

  var forms = document.querySelectorAll('form.crombolo-form')
  for (var i = 0; i < forms.length; i++) attach(forms[i])
})();
`
