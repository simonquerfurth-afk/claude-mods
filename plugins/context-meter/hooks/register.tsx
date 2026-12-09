import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ContextReading } from '../types'

// Ab hier wird /compact empfohlen (gelb) bzw. dringend empfohlen (rot).
const SUGGEST_AT = 60
const URGENT_AT = 80

const reading = atom({ plugin: 'context-meter', key: 'reading' } as const, null)
const warned = atom({ plugin: 'context-meter', key: 'warned' } as const, 0)
const isCompacting = atom({ plugin: 'context-meter', key: 'isCompacting' } as const, false)

const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : `${n}`)

const bar = (percent: number, width = 20) => {
  const full = Math.round((Math.min(percent, 100) / 100) * width)
  return '█'.repeat(full) + '░'.repeat(width - full)
}

async function refresh($: EngineInterface) {
  const { context } = await $.session.usage()
  const next: ContextReading = {
    percent: Math.round(context.percent ?? 0),
    tokens: context.tokens ?? 0,
    window: context.window,
  }
  await update($, reading, () => next)

  // Automatischer Hinweis, einmal pro Schwelle
  const level = next.percent >= URGENT_AT ? 2 : next.percent >= SUGGEST_AT ? 1 : 0
  const before = await read($, warned)
  if (level > before) {
    $.ui.toast(
      level === 2
        ? `Kontext ${next.percent}% voll – jetzt /compact (Taste 0) empfohlen`
        : `Kontext ${next.percent}% voll – /compact wird bald sinnvoll`,
    )
  }
  await update($, warned, () => level)
}

async function compactNow($: EngineInterface) {
  await update($, isCompacting, () => true)
  try {
    await $.session.compact()
  } catch {
    $.ui.toast('Compact geht erst, wenn Claude fertig ist')
  } finally {
    await update($, isCompacting, () => false)
    await refresh($)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({ name: 'kontext', description: 'Kontext-Füllstand anzeigen' })
    await $.command.register({ name: 'cc', description: 'Sofort /compact ausführen (context-meter)' })
    await refresh($)
    return result
  })

  on('command.run', { command: 'kontext' }, async $ => {
    await refresh($)
    const r = await read($, reading)
    return { text: r ? `Kontext: ${r.percent}% (${k(r.tokens)} / ${k(r.window)} Tokens)` : 'Noch keine Messung.' }
  })

  on('command.run', { command: 'cc' }, async $ => {
    void compactNow($)
    return { text: 'Compact gestartet…' }
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) await refresh($)
    return result
  })

  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    await update($, warned, () => 0)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const r = await read($, reading)
    if (e.props.hasSurvey || r === null) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const color = r.percent >= URGENT_AT ? 'red' : r.percent >= SUGGEST_AT ? 'yellow' : 'green'
    const hint =
      r.percent >= URGENT_AT ? ' compact dringend empfohlen' : r.percent >= SUGGEST_AT ? ' compact sinnvoll' : ''
    const busy = (await read($, isCompacting)) || e.props.isWorking

    return (
      <Box>
        <Text dimColor>Kontext </Text>
        <Text color={color}>{bar(r.percent)}</Text>
        <Text>
          {' '}
          {r.percent}% <Text dimColor>({k(r.tokens)}/{k(r.window)})</Text>
        </Text>
        {hint ? <Text color={color}>{hint} </Text> : <Text> </Text>}
        {busy ? (
          <Text dimColor>{(await read($, isCompacting)) ? 'compacting…' : ''}</Text>
        ) : (
          <Button key="compact" hotkey="0" label="0: /compact" onPress={() => compactNow($)} />
        )}
      </Box>
    )
  })
}
