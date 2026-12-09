import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, PromptChangeInput } from 'claude-code'

const SURFACES = ['terminal', 'desktop'] as const

const ROW = {
  plugin: 'model-advisor',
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

// Die Sitzung läuft auf `model`; zurück kommen ausgeführte Befehle und Toasts.
function world(on: On, opts: { model?: string; commandsFail?: boolean } = {}) {
  const ran: string[] = []
  const toasts: string[] = []
  on('prompt.change', (_, e) => ({ text: e.text }))
  on('session.model', () => ({ value: opts.model ?? 'claude-sonnet-5-5' }))
  on('command.run', (_, e) => {
    if (opts.commandsFail) throw new Error('nope')
    ran.push(`/${e.command} ${e.args}`)
    return {}
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  return { ran, toasts }
}

// prompt.change ist im Test-Engine-Typ nicht als Aufruf aufgeführt, läuft aber.
type PromptChange = { change: (e: PromptChangeInput) => Promise<unknown> }
const type = ($: Engine, text: string) =>
  ($.prompt as unknown as PromptChange).change({ text, cursor: text.length, origin: { kind: 'app' } })

async function shown($: Engine, surface: (typeof SURFACES)[number] = 'terminal') {
  const ui = await $.ui.mount({ ...ROW, surface })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  await ui.unmount()
  return texts
}

const CASES: [string, string][] = [
  ['Bau mir das komplett neu, from scratch, mit allem', 'opus · max'],
  ['Hier ist eine race condition im Worker, bitte finden', 'opus · max'],
  ['Kannst du die Architektur des Moduls überdenken?', 'opus · high'],
  ['Bitte debug das Login, es hängt manchmal', 'opus · high'],
  ['Implementier einen neuen Endpoint für Nutzer', 'sonnet · medium'],
  ['Schreib Tests für den Parser bitte', 'sonnet · medium'],
  ['Korrigier den Tippfehler in der Überschrift', 'haiku · low'],
  ['Was ist der Unterschied zwischen map und forEach?', 'haiku · low'],
  ['Hallo Claude, wie geht es so heute?', 'sonnet · medium'],
]

test('empfiehlt Modell und Effort nach Stichwörtern', async ($, on) => {
  world(on)
  for (const [text, want] of CASES) {
    await type($, text)
    expect((await shown($))[1], text).toBe(want)
  }
})

test('zeigt den Grund und passt auf allen Oberflächen', async ($, on) => {
  world(on, { model: 'claude-opus-5-5' })
  await type($, 'Bitte refactor das ganze Modul gründlich')
  for (const surface of SURFACES) {
    const texts = await shown($, surface)
    expect(texts).toEqual([
      'Empfehlung ',
      'opus · high',
      ' – komplex: Architektur, Debugging, viele Dateien',
      ' (Modell passt)',
    ])
  }
})

test('kurze Eingaben und Befehle ändern die Empfehlung nicht', async ($, on) => {
  world(on)
  await type($, 'kurz')
  expect(await shown($)).toEqual([])
  await type($, '/compact bitte jetzt sofort')
  expect(await shown($)).toEqual([])

  await type($, 'Implementier das neue Feature bitte')
  await type($, 'ok')
  expect((await shown($))[1]).toBe('sonnet · medium')
})

test('sehr lange Aufgaben werden hochgestuft', async ($, on) => {
  world(on)
  await type($, `Korrigier den Tippfehler ${'und noch mehr Kontext '.repeat(15)}`)
  expect((await shown($))[1]).toBe('sonnet · medium')
  await type($, `Korrigier den Tippfehler ${'und noch mehr Kontext '.repeat(30)}`)
  expect((await shown($))[1]).toBe('opus · high')
})

test('„übernehmen“ setzt Modell und Effort', async ($, on) => {
  const w = world(on, { model: 'claude-sonnet-5-5' })
  await type($, 'Korrigier den Tippfehler im README bitte')
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  await ui.press({ key: 'apply' })
  await ui.unmount()
  expect(w.ran).toEqual(['/model haiku', '/effort low'])
  expect(w.toasts).toEqual(['Gesetzt: haiku · low'])
})

test('scheitert das Setzen, gibt es eine Anleitung', async ($, on) => {
  const w = world(on, { commandsFail: true })
  await type($, 'Korrigier den Tippfehler im README bitte')
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal' })
  await ui.press({ key: 'apply' })
  await ui.unmount()
  expect(w.toasts).toEqual(['Bitte selbst setzen: /model haiku und /effort low'])
})

test('bei einer Umfrage bleibt die Zeile leer', async ($, on) => {
  world(on)
  await type($, 'Implementier das neue Feature bitte')
  const ui = await $.ui.mount({ ...ROW, surface: 'terminal', props: { ...ROW.props, hasSurvey: true } })
  expect(await ui.keepsBeneath()).toBe(true)
  expect(await ui.find({ type: 'Text', text: /Empfehlung/ })).toBeUndefined()
  await ui.unmount()
})
