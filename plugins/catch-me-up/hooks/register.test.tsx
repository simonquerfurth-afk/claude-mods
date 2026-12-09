import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { CommandRunInput, On, SessionMessage } from 'claude-code'

const SURFACES = ['terminal', 'desktop'] as const

const PANE = {
  plugin: 'catch-me-up',
  component: 'Pane',
  requestId: 'catch-me-up',
  props: {
    title: 'Catch me up',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const msg = (role: 'user' | 'assistant', text: string): SessionMessage => ({ role, text, toolUses: [] })

// Verschachtelte Texte (die Zähler) erscheinen in findAll einzeln.

// Eine Sitzung mit den bisherigen Nachrichten `history`; zurück kommen
// registrierte Befehle und wie oft die Seitenleiste geöffnet wurde.
function world(on: On, history: SessionMessage[] = []) {
  const commands: string[] = []
  let opened = 0
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.messages', () => ({ value: history }))
  on('command.register', (_, e) => {
    commands.push(e.name)
    return { value: { command: e.name } }
  })
  on('ui.open', () => {
    opened++
    return { value: { isPlaced: true } }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  let nextId = 1
  on('tool.call', { tool: 'TaskCreate' }, (_, e) => ({
    result: { task: { id: String(nextId++), subject: e.subject } },
  }))
  on('tool.call', { tool: 'TaskUpdate' }, (_, e) => ({
    result: { success: true, taskId: e.taskId, updatedFields: [] },
  }))
  on('tool.call', { tool: 'TodoWrite' }, (_, e) => ({ result: { oldTodos: [], newTodos: e.todos } }))
  on('tool.call', { tool: 'Edit' }, (_, e) => ({ result: { filePath: e.file_path } as never }))
  on('tool.call', { tool: 'Write' }, (_, e) => ({ result: { filePath: e.file_path } as never }))
  return { commands, opened: () => opened }
}

const start = ($: Engine) => $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

// Ein Slash-Befehl, wie ihn die Person eintippt (Herkunft und Darstellung sind hier egal).
const run = ($: Engine, command: string) => $.command.run({ command, args: '' } as CommandRunInput)
const send = ($: Engine, text: string) => $.prompt.submit({ text } as never)

async function pane($: Engine, surface: (typeof SURFACES)[number] = 'terminal') {
  const ui = await $.ui.mount({ ...PANE, surface })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  await ui.unmount()
  return texts
}

test('beim Start: /catchup registrieren und die Seitenleiste öffnen', async ($, on) => {
  const w = world(on)
  await start($)
  expect(w.commands).toEqual(['catchup'])
  expect(w.opened()).toBe(1)

  const r = await run($, 'catchup')
  expect(r.text).toBe('Catch me up geöffnet.')
  expect(w.opened()).toBe(2)
})

test('eine leere Sitzung zeigt Platzhalter', async ($, on) => {
  world(on)
  await start($)
  for (const surface of SURFACES) {
    expect(await pane($, surface)).toEqual([
      'Warum du hier bist',
      'Noch keine Aufgabe gestellt.',
      'Steht noch an (0)',
      '(0)',
      'Keine offenen Aufgaben erfasst.',
      'Erledigt (0)',
      '(0)',
      'Noch nichts abgehakt.',
    ])
  }
})

test('erste Aufgabe wird zum Ziel, spätere zur letzten Frage; Befehle zählen nicht', async ($, on) => {
  world(on)
  await start($)
  await send($, 'Baue eine Seitenleiste für Mods')
  await send($, '/compact')
  await send($, 'Und jetzt   bitte\nTests dazu')
  await send($, '<system-reminder>intern</system-reminder>')

  const texts = await pane($)
  expect(texts.slice(0, 4)).toEqual([
    'Warum du hier bist',
    'Baue eine Seitenleiste für Mods',
    'Zuletzt gefragt',
    'Und jetzt bitte Tests dazu',
  ])
})

test('lange Aufgaben werden gekürzt', async ($, on) => {
  world(on)
  await start($)
  await send($, 'a'.repeat(400))
  expect((await pane($))[1]).toBe(`${'a'.repeat(219)}…`)
})

test('eine fortgesetzte Sitzung holt Ziel und letzte Frage aus dem Verlauf', async ($, on) => {
  world(on, [
    msg('user', '/model opus'),
    msg('user', 'Richte die Cloud-Umgebung ein'),
    msg('assistant', 'Erledigt.'),
    msg('user', 'Jetzt Tests anlegen'),
  ])
  await start($)
  expect((await pane($)).slice(0, 4)).toEqual([
    'Warum du hier bist',
    'Richte die Cloud-Umgebung ein',
    'Zuletzt gefragt',
    'Jetzt Tests anlegen',
  ])
})

test('Tasks und Todos erscheinen als offen bzw. erledigt', async ($, on) => {
  world(on)
  await start($)
  await $.tool.call({ tool: 'TaskCreate', subject: 'Tests schreiben', description: '' })
  await $.tool.call({ tool: 'TaskCreate', subject: 'Bug fixen', description: '' })
  await $.tool.call({ tool: 'TaskCreate', subject: 'Verwerfen', description: '' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '1', status: 'in_progress' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '2', status: 'completed', subject: 'Bug gefixt' })
  await $.tool.call({ tool: 'TaskUpdate', taskId: '3', status: 'deleted' })
  await $.tool.call({
    tool: 'TodoWrite',
    todos: [
      { content: 'Doku', status: 'pending', activeForm: 'Doku' },
      { content: 'Review', status: 'completed', activeForm: 'Review' },
    ],
  })

  const texts = await pane($)
  expect(texts.slice(2)).toEqual([
    'Steht noch an (2)',
    '(2)',
    '▶ Tests schreiben',
    '○ Doku',
    'Erledigt (2)',
    '(2)',
    '✔ Bug gefixt',
    '✔ Review',
  ])
})

test('geänderte Dateien: neueste zuerst, ohne Doppelte, höchstens 8', async ($, on) => {
  world(on)
  await start($)
  for (let i = 1; i <= 9; i++) {
    await $.tool.call({ tool: 'Write', file_path: `/repo/src/f${i}.ts`, content: '' })
  }
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/f3.ts', old_string: 'a', new_string: 'b' })

  const texts = await pane($)
  const i = texts.indexOf('Zuletzt geänderte Dateien')
  expect(texts.slice(i + 1)).toEqual([
    'src/f3.ts',
    'src/f9.ts',
    'src/f8.ts',
    'src/f7.ts',
    'src/f6.ts',
    'src/f5.ts',
    'src/f4.ts',
    'src/f2.ts',
  ])
})

test('/clear setzt alles zurück', async ($, on) => {
  world(on)
  await start($)
  await send($, 'Erste Aufgabe')
  await $.tool.call({ tool: 'TaskCreate', subject: 'Etwas', description: '' })
  await $.tool.call({ tool: 'Write', file_path: '/a/b.ts', content: '' })
  await $.session.end({ reason: 'clear' } as never)
  expect((await pane($))[1]).toBe('Noch keine Aufgabe gestellt.')
  expect(await pane($)).not.toContain('Zuletzt geänderte Dateien')
})
