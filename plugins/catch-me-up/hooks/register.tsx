import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CatchTask } from '../types'

const PANE = 'catch-me-up'
const TITLE = 'Catch me up'

const goal = atom({ plugin: 'catch-me-up', key: 'goal' } as const, null)
const lastAsk = atom({ plugin: 'catch-me-up', key: 'lastAsk' } as const, null)
const tasks = atom({ plugin: 'catch-me-up', key: 'tasks' } as const, [])
const todos = atom({ plugin: 'catch-me-up', key: 'todos' } as const, [])
const touched = atom({ plugin: 'catch-me-up', key: 'touched' } as const, [])

const short = (text: string, max = 220) => {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

const isRealPrompt = (text: string) => text.trim().length > 0 && !text.trim().startsWith('/') && !text.includes('<system-reminder>')

// Bei einer fortgesetzten Sitzung: Ziel aus der ersten eigenen Nachricht holen
async function seed($: EngineInterface) {
  if ((await read($, goal)) !== null) return
  const msgs = await $.session.messages()
  if ('deny' in msgs) return
  const users = msgs.filter(m => m.role === 'user' && isRealPrompt(m.text))
  const first = users[0]
  const last = users.at(-1)
  if (first) await update($, goal, () => short(first.text))
  if (last && last !== first) await update($, lastAsk, () => short(last.text, 160))
}

async function touch($: EngineInterface, path: string) {
  const name = path.split('/').slice(-2).join('/')
  await update($, touched, list => [name, ...list.filter(p => p !== name)].slice(0, 8))
}

const ICON = { completed: '✔', in_progress: '▶', pending: '○' } as const

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({ name: 'catchup', description: 'Seitenleiste „Catch me up“ öffnen' })
    await seed($)
    void $.ui.open({ id: PANE, title: TITLE })
    return result
  })

  on('command.run', { command: 'catchup' }, async $ => {
    await seed($)
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'Catch me up geöffnet.' }
  })

  on('prompt.submit', async ($, e, next) => {
    const result = await next(e)
    if (isRealPrompt(e.text)) {
      if ((await read($, goal)) === null) await update($, goal, () => short(e.text))
      else await update($, lastAsk, () => short(e.text, 160))
    }
    return result
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await update($, goal, () => null)
      await update($, lastAsk, () => null)
      await update($, tasks, () => [])
      await update($, todos, () => [])
      await update($, touched, () => [])
    }
    return next(e)
  })

  on('tool.call', { tool: 'TaskCreate' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && ran.isError !== true) {
      const t: CatchTask = { id: ran.result.task.id, subject: ran.result.task.subject, status: 'pending' }
      await update($, tasks, list => [...list.filter(x => x.id !== t.id), t])
    }
    return ran
  })

  on('tool.call', { tool: 'TaskUpdate' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && ran.isError !== true) {
      const status = e.status
      await update($, tasks, list =>
        status === 'deleted'
          ? list.filter(t => t.id !== e.taskId)
          : list.map(t =>
              t.id === e.taskId ? { ...t, subject: e.subject ?? t.subject, status: status ?? t.status } : t,
            ),
      )
    }
    return ran
  })

  on('tool.call', { tool: 'TodoWrite' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && ran.isError !== true) {
      await update($, todos, () => e.todos.map((t, i) => ({ id: `todo-${i}`, subject: t.content, status: t.status })))
    }
    return ran
  })

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && ran.isError !== true) await touch($, e.file_path)
    return ran
  })

  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && ran.isError !== true) await touch($, e.file_path)
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const g = await read($, goal)
    const ask = await read($, lastAsk)
    const all = [...(await read($, tasks)), ...(await read($, todos))]
    const files = await read($, touched)
    const done = all.filter(t => t.status === 'completed')
    const open = all.filter(t => t.status !== 'completed')

    return (
      <Box flexDirection="column">
        <Text bold>Warum du hier bist</Text>
        <Text dimColor={g === null}>{g ?? 'Noch keine Aufgabe gestellt.'}</Text>
        {ask !== null && (
          <Box flexDirection="column" marginTop={1}>
            <Text bold>Zuletzt gefragt</Text>
            <Text>{ask}</Text>
          </Box>
        )}
        <Box flexDirection="column" marginTop={1}>
          <Text bold>
            Steht noch an <Text dimColor>({open.length})</Text>
          </Text>
          {open.length === 0 && <Text dimColor>Keine offenen Aufgaben erfasst.</Text>}
          {open.map(t => (
            <Text key={`o-${t.id}`} color={t.status === 'in_progress' ? 'yellow' : undefined}>
              {ICON[t.status]} {t.subject}
            </Text>
          ))}
        </Box>
        <Box flexDirection="column" marginTop={1}>
          <Text bold>
            Erledigt <Text dimColor>({done.length})</Text>
          </Text>
          {done.length === 0 && <Text dimColor>Noch nichts abgehakt.</Text>}
          {done.map(t => (
            <Text key={`d-${t.id}`} color="green">
              {ICON.completed} {t.subject}
            </Text>
          ))}
        </Box>
        {files.length > 0 && (
          <Box flexDirection="column" marginTop={1}>
            <Text bold>Zuletzt geänderte Dateien</Text>
            {files.map(f => (
              <Text key={`f-${f}`} dimColor>
                {f}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
