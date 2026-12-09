import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { UsageReading } from '../types'

const reading = atom({ plugin: 'usage-meter', key: 'reading' } as const, null)

async function refresh($: EngineInterface) {
  const u = await $.session.usage()
  const limit = (kind: string) => u.rateLimits.find(r => r.kind === kind)?.percentUsed
  const pc = u.promptCache
  const next: UsageReading = {
    usd: u.cost?.usd,
    fiveHour: limit('five_hour'),
    week: limit('seven_day'),
    cache: pc === undefined ? undefined : pc.isWarm ? `warm (${pc.ttl})` : 'kalt',
  }
  await update($, reading, () => next)
}

const pct = (n: number | undefined) => (n === undefined ? '–' : `${Math.round(n)}%`)
const tone = (n: number | undefined) => (n === undefined ? undefined : n >= 90 ? 'red' : n >= 70 ? 'yellow' : undefined)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined) await refresh($)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const r = await read($, reading)
    if (e.props.hasSurvey || r === null) return next(e)
    const { Box, Text } = $.ui.resolve(e)

    return (
      <Box>
        <Text dimColor>Kosten </Text>
        <Text>{r.usd === undefined ? '–' : `$${r.usd.toFixed(2)}`}</Text>
        <Text dimColor> · 5h-Limit </Text>
        <Text color={tone(r.fiveHour)}>{pct(r.fiveHour)}</Text>
        <Text dimColor> · Woche </Text>
        <Text color={tone(r.week)}>{pct(r.week)}</Text>
        <Text dimColor> · Cache </Text>
        <Text color={r.cache === 'kalt' ? 'yellow' : 'green'}>{r.cache ?? '–'}</Text>
      </Box>
    )
  })
}
