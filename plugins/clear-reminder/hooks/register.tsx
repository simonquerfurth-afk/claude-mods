import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ClearHint } from '../types'

// Erst ab diesem Kontext-Füllstand lohnt sich der Hinweis.
const MIN_PERCENT = 25
// Anteil gemeinsamer Stichwörter, unter dem ein Themenwechsel angenommen wird.
const MAX_OVERLAP = 0.12

const hint = atom({ plugin: 'clear-reminder', key: 'hint' } as const, null)
const topic = atom({ plugin: 'clear-reminder', key: 'topic' } as const, [])
const dismissed = atom({ plugin: 'clear-reminder', key: 'dismissed' } as const, false)

const STOP = new Set(
  'aber alle also auch bitte dann dass dein deine diese dieser dieses doch einen einem einer eine habe haben hier immer jetzt kann kannst machen mach mache mehr mein meine mich mir nach nicht noch oder ohne schon sein sich sind soll sollte über unter wenn wie wieder wird würde about after again also because before could does from have into just like make more need only should that their them then there these they this what when where which will with would your please'.split(
    ' ',
  ),
)

function words(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-zäöüß0-9_.-]+/)
        .map(w => w.replace(/^[.-]+|[.-]+$/g, ''))
        .filter(w => w.length >= 4 && !STOP.has(w)),
    ),
  ]
}

async function check($: EngineInterface, draft: string) {
  if (await read($, dismissed)) return
  const known = await read($, topic)
  const draftWords = words(draft)
  let next: ClearHint | null = null
  if (known.length >= 6 && draftWords.length >= 4 && !draft.trim().startsWith('/')) {
    const set = new Set(known)
    const shared = draftWords.filter(w => set.has(w)).length
    if (shared / draftWords.length < MAX_OVERLAP) {
      const { context } = await $.session.usage()
      const percent = Math.round(context.percent ?? 0)
      if (percent >= MIN_PERCENT) next = { percent, tokens: context.tokens ?? 0 }
    }
  }
  const before = await read($, hint)
  if ((before === null) !== (next === null) || before?.percent !== next?.percent) await update($, hint, () => next)
}

export const register: Register = on => {
  on('prompt.change', async ($, e, next) => {
    await check($, e.text)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const result = await next(e)
    if (!e.text.trim().startsWith('/')) {
      const merged = [...words(e.text), ...(await read($, topic))]
      await update($, topic, () => [...new Set(merged)].slice(0, 120))
    }
    await update($, hint, () => null)
    await update($, dismissed, () => false)
    return result
  })

  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    await update($, hint, () => null)
    return result
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await update($, topic, () => [])
      await update($, hint, () => null)
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Nicht `h` nennen: das ist die JSX-Funktion.
    const shown = await read($, hint)
    if (e.props.hasSurvey || e.props.isWorking || shown === null) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const k = Math.round(shown.tokens / 1000)

    return (
      <Box>
        <Text color="yellow">Neues Thema? </Text>
        <Text dimColor>
          Der alte Kontext ({k}k Tokens, {shown.percent}%) würde mitgeschickt.{' '}
        </Text>
        <Button
          key="clear"
          label="/clear zuerst"
          onPress={async () => {
            await $.command.run({ command: 'clear' })
          }}
        />
        <Text> </Text>
        <Button key="dismiss" label="passt schon" dimColor onPress={async () => {
            await update($, dismissed, () => true)
            await update($, hint, () => null)
          }} />
      </Box>
    )
  })
}
