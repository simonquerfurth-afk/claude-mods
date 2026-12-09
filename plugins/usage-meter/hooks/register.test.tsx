import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, SessionUsage } from 'claude-code'

const SURFACES = ['terminal', 'desktop'] as const

const ROW = {
  plugin: 'usage-meter',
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

// Die Sitzung beginnt und meldet `usage`.
function world(on: On, usage: Partial<SessionUsage>) {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200000 }, rateLimits: [], ...usage },
  }))
}

const TURN = { answer: 'ok', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

const start = ($: Engine) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

test('zeigt Kosten, Limits und warmen Cache', async ($, on) => {
  world(on, {
    cost: { usd: 1.234 } as never,
    rateLimits: [
      { kind: 'five_hour', percentUsed: 42.4 } as never,
      { kind: 'seven_day', percentUsed: 75 } as never,
    ],
    promptCache: { isWarm: true, ttl: '1h' } as never,
  })
  await start($)

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...ROW, surface })
    const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    expect(texts).toEqual([
      'Kosten ',
      '$1.23',
      ' · 5h-Limit ',
      '42%',
      ' · Woche ',
      '75%',
      ' · Cache ',
      'warm (1h)',
    ])
    await ui.unmount()
  }
})

test('fehlende Werte erscheinen als Strich, kalter Cache als „kalt“', async ($, on) => {
  world(on, { promptCache: { isWarm: false } as never })
  await start($)
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  expect(texts).toEqual(['Kosten ', '–', ' · 5h-Limit ', '–', ' · Woche ', '–', ' · Cache ', 'kalt'])
  await ui.unmount()
})

test('die Zahl wird nach turn.complete aktualisiert, nicht für Subagenten', async ($, on) => {
  let usd = 1
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 1 }, rateLimits: [], cost: { usd } as never },
  }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await start($)

  usd = 2
  await $.turn.complete({ ...TURN, agentId: 'sub-1' })
  let ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^\$/ }))?.text).toBe('$1.00')
  await ui.unmount()

  await $.turn.complete(TURN)
  ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /^\$/ }))?.text).toBe('$2.00')
  await ui.unmount()
})

test('ohne Messung oder bei einer Umfrage bleibt die Zeile leer', async ($, on) => {
  world(on, {})
  // Noch keine Sitzung gestartet: keine Messung
  let ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  expect(await ui.keepsBeneath()).toBe(true)
  expect(await ui.find({ type: 'Text', text: /Kosten/ })).toBeUndefined()
  await ui.unmount()

  await start($)
  ui = await $.ui.mount({ ...ROW, surface: 'terminal', props: { ...ROW.props, hasSurvey: true } })
  expect(await ui.find({ type: 'Text', text: /Kosten/ })).toBeUndefined()
  await ui.unmount()
})
