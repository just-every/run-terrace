import assert from 'node:assert/strict'

export async function assertDelayedPeopleTooltip(page, people) {
  await people.blur()
  await page.mouse.move(0, 0)

  // Read the initial style in the pointer event so a slow test runner cannot
  // sample it after the browser has already completed the hover transition.
  const initial = await people.evaluateHandle(control => {
    const state = {}
    control.addEventListener('mouseenter', () => {
      const style = getComputedStyle(control.querySelector('[role="tooltip"]'))
      state.visibility = style.visibility
      state.delay = style.transitionDelay
    }, { once: true })
    return state
  })
  try {
    await people.hover()
    const { visibility, delay } = await initial.jsonValue()
    assert.equal(visibility, 'hidden', 'hover tooltip starts hidden')
    assert.equal(delay, '0.3s', 'hover tooltip has a 300 ms delay')
    await people.locator('[role="tooltip"]').waitFor({ state: 'visible' })
  } finally {
    await initial.dispose()
  }
}
