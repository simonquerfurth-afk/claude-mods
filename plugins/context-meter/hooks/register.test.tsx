import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { CommandRunInput, On } from 'claude-code'

const SURFACES = ['terminal', 'desktop'] as const

const ROW = {
  plugin: 'context-meter',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 4,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const

const TURN = { answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

// Eine Sitzung, deren Kontext `ctx.percent` % voll ist; zurück kommen Toasts,
// registrierte Befehle und wie oft compact lief.
function world(on: On, ctx: { percent: number; compactFails?: boolean }) {
  const toasts: string[] = []
  const commands: string[] = []
  let compacts = 0
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => {
    commands.push(e.name)
    return { value: { command: e.name } }
  })
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { percent: ctx.percent, tokens: ctx.percent * 2000, window: 200000 },
      rateLimits: [],
    },
  }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.compact', () => {
    compacts++
    if (ctx.compactFails) throw new Error('busy')
    return { skip: 'test' }
  })
  return { toasts, commands, compacts: () => compacts }
}

const start = ($: Engine) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

// Ein Slash-Befehl, wie ihn die Person eintippt (Herkunft und Darstellung sind hier egal).
const run = ($: Engine, command: string) => $.command.run({ command, args: '' } as CommandRunInput)

test('registriert /kontext und /cc', async ($, on) => {
  const w = world(on, { percent: 10 })
  await start($)
  expect(w.commands).toEqual(['kontext', 'cc'])
})

test('die Leiste zeigt Füllstand und Farbe je Schwelle', async ($, on) => {
  const ctx = { percent: 30 }
  world(on, ctx)
  await start($)

  for (const [percent, color, hint] of [
    [30, 'green', undefined],
    [65, 'yellow', ' compact sinnvoll '],
    [85, 'red', ' compact dringend empfohlen '],
  ] as const) {
    ctx.percent = percent
    await $.turn.complete(TURN)
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...ROW, surface })
      const bar = await ui.find({ type: 'Text', text: /^[█░]+$/ })
      expect(bar?.text).toBe('█'.repeat(Math.round(percent / 5)) + '░'.repeat(20 - Math.round(percent / 5)))
      expect(bar?.props.color).toBe(color)
      expect((await ui.find({ type: 'Text', text: new RegExp(`${percent}%`) }))?.text).toContain(
        `${percent}% (${percent * 2}k/200k)`,
      )
      if (hint) expect((await ui.find({ type: 'Text', text: hint }))?.props.color).toBe(color)
      expect(await ui.find({ type: 'Button', key: 'compact' })).toBeDefined()
      await ui.unmount()
    }
  }
})

test('Pop-up-Hinweis kommt einmal pro Schwelle, nach compact wieder', async ($, on) => {
  const ctx = { percent: 10 }
  const w = world(on, ctx)
  await start($)

  ctx.percent = 62
  await $.turn.complete(TURN)
  await $.turn.complete(TURN)
  ctx.percent = 81
  await $.turn.complete(TURN)
  await $.turn.complete(TURN)
  expect(w.toasts).toEqual([
    'Kontext 62% voll – /compact wird bald sinnvoll',
    'Kontext 81% voll – jetzt /compact (Taste 0) empfohlen',
  ])

  // Nach einem compact wird zurückgesetzt
  ctx.percent = 20
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'hi', toolUses: [] }] })
  ctx.percent = 70
  await $.turn.complete(TURN)
  expect(w.toasts.at(-1)).toBe('Kontext 70% voll – /compact wird bald sinnvoll')
})

test('Subagenten-Turns lösen keine Messung aus', async ($, on) => {
  const ctx = { percent: 10 }
  const w = world(on, ctx)
  await start($)
  ctx.percent = 90
  await $.turn.complete({ ...TURN, agentId: 'sub' })
  expect(w.toasts).toEqual([])
})

test('/kontext meldet die genaue Zahl', async ($, on) => {
  world(on, { percent: 42 })
  await start($)
  const r = await run($, 'kontext')
  expect(r.text).toBe('Kontext: 42% (84k / 200k Tokens)')
})

test('/cc und der Button starten compact', async ($, on) => {
  const w = world(on, { percent: 70 })
  await start($)

  const r = await run($, 'cc')
  expect(r.text).toBe('Compact gestartet…')

  const ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  await ui.press({ key: 'compact' })
  await ui.unmount()
  expect(w.compacts()).toBe(2)
})

test('scheitert compact, gibt es einen Hinweis', async ($, on) => {
  const w = world(on, { percent: 70, compactFails: true })
  await start($)
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  await ui.press({ key: 'compact' })
  await ui.unmount()
  expect(w.toasts).toContain('Compact geht erst, wenn Claude fertig ist')
})

test('während Claude arbeitet, gibt es keinen Button', async ($, on) => {
  world(on, { percent: 70 })
  await start($)
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal', props: { ...ROW.props, isWorking: true } })
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

test('ohne Messung oder bei einer Umfrage bleibt die Zeile leer', async ($, on) => {
  world(on, { percent: 70 })
  let ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  expect(await ui.keepsBeneath()).toBe(true)
  expect(await ui.find({ type: 'Text', text: /Kontext/ })).toBeUndefined()
  await ui.unmount()

  await start($)
  ui = await $.ui.mount({ ...ROW, surface: 'terminal', props: { ...ROW.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text', text: /Kontext/ })).toBeUndefined()
  await ui.unmount()
})
