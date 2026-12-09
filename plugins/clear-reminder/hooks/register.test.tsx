import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, PromptChangeInput } from 'claude-code'

const SURFACES = ['terminal', 'desktop'] as const

const ROW = {
  plugin: 'clear-reminder',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 4,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const

// Der Kontext ist `ctx.percent` % voll; zurück kommen ausgeführte Befehle.
function world(on: On, ctx: { percent: number }) {
  const ran: string[] = []
  on('prompt.change', (_, e) => ({ text: e.text }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.compact', () => ({ skip: 'test' }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { percent: ctx.percent, tokens: ctx.percent * 2000, window: 200000 },
      rateLimits: [],
    },
  }))
  on('command.run', (_, e) => {
    ran.push(e.command)
    return {}
  })
  return { ran }
}

// prompt.change ist im Test-Engine-Typ nicht als Aufruf aufgeführt, läuft aber.
type PromptChange = { change: (e: PromptChangeInput) => Promise<unknown> }
const type = ($: Engine, text: string) =>
  ($.prompt as unknown as PromptChange).change({ text, cursor: text.length, origin: { kind: 'app' } })
const send = ($: Engine, text: string) => $.prompt.submit({ text } as never)

const FIRST = 'Bitte baue einen Parser für Rechnungen im PDF-Format mit Tabellen und Beträgen'
const SAME = 'Der Parser soll bei Rechnungen auch Tabellen mit Beträgen in Euro erkennen'
const OTHER = 'Erkläre mir die Geschichte des Römischen Reiches und seiner Kaiser'

async function hint($: Engine, surface: (typeof SURFACES)[number] = 'terminal') {
  const ui = await $.ui.mount({ ...ROW, surface })
  const found = await ui.find({ type: 'Text', text: /Neues Thema/ })
  const detail = await ui.find({ type: 'Text', text: /alte Kontext/ })
  await ui.unmount()
  return found === undefined ? null : detail?.text
}

test('ein Themenwechsel bei vollem Kontext schlägt /clear vor', async ($, on) => {
  world(on, { percent: 40 })
  await send($, FIRST)
  await type($, OTHER)
  for (const surface of SURFACES) {
    expect(await hint($, surface)).toBe('Der alte Kontext (80k Tokens, 40%) würde mitgeschickt. ')
  }
})

test('beim selben Thema kommt kein Hinweis', async ($, on) => {
  world(on, { percent: 40 })
  await send($, FIRST)
  await type($, SAME)
  expect(await hint($)).toBeNull()
})

test('bei wenig Kontext lohnt sich der Hinweis nicht', async ($, on) => {
  world(on, { percent: 10 })
  await send($, FIRST)
  await type($, OTHER)
  expect(await hint($)).toBeNull()
})

test('ohne bekanntes Thema, bei kurzen Entwürfen und Befehlen kein Hinweis', async ($, on) => {
  world(on, { percent: 60 })
  await type($, OTHER)
  expect(await hint($)).toBeNull()

  await send($, FIRST)
  await type($, 'Römer Kaiser')
  expect(await hint($)).toBeNull()
  await type($, '/model opus für Römische Geschichte und Kaiserzeit')
  expect(await hint($)).toBeNull()
})

test('„/clear zuerst“ führt /clear aus, danach ist das Thema vergessen', async ($, on) => {
  const w = world(on, { percent: 40 })
  await send($, FIRST)
  await type($, OTHER)
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  await ui.press({ key: 'clear' })
  await ui.unmount()
  expect(w.ran).toEqual(['clear'])

  await $.session.end({ reason: 'clear' } as never)
  expect(await hint($)).toBeNull()
  await type($, OTHER)
  expect(await hint($)).toBeNull()
})

test('„passt schon“ blendet den Hinweis bis zum nächsten Senden aus', async ($, on) => {
  world(on, { percent: 40 })
  await send($, FIRST)
  await type($, OTHER)
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  await ui.press({ key: 'dismiss' })
  await ui.unmount()
  expect(await hint($)).toBeNull()
  await type($, `${OTHER} und Augustus`)
  expect(await hint($)).toBeNull()

  // Nach dem Senden wird wieder geprüft
  await send($, SAME)
  await type($, 'Wie funktioniert Photosynthese bei grünen Pflanzen genau?')
  expect(await hint($)).not.toBeNull()
})

test('Senden und compact setzen den Hinweis zurück', async ($, on) => {
  world(on, { percent: 40 })
  await send($, FIRST)
  await type($, OTHER)
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'x', toolUses: [] }] })
  expect(await hint($)).toBeNull()

  await type($, OTHER)
  expect(await hint($)).not.toBeNull()
  await send($, OTHER)
  expect(await hint($)).toBeNull()
})

test('während Claude arbeitet oder bei einer Umfrage wird nichts gezeigt', async ($, on) => {
  world(on, { percent: 40 })
  await send($, FIRST)
  await type($, OTHER)
  for (const props of [{ isWorking: true }, { hasSurvey: true }]) {
    const ui = await $.ui.mount({ ...ROW, surface: 'terminal', props: { ...ROW.props, ...props } })
    expect(await ui.keepsBeneath()).toBe(true)
    expect(await ui.find({ type: 'Text', text: /Neues Thema/ })).toBeUndefined()
    await ui.unmount()
  }
})
