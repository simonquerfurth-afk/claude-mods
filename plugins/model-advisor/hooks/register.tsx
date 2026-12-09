import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Advice } from '../types'

const advice = atom({ plugin: 'model-advisor', key: 'advice' } as const, null)

// Lokale Heuristik: kostet keine Tokens. Deutsch + Englisch.
const TIERS: { advice: Advice; words: RegExp }[] = [
  {
    advice: { model: 'opus', effort: 'max', reason: 'sehr schwer / offen / kritisch' },
    words:
      /\b(from scratch|von grund auf|komplett(es|e)? (system|app|neu)|race condition|deadlock|concurrency|nebenläufig|beweis|proof|sicherheitslücke|vulnerab|exploit|ganze(s|n)? (codebase|projekt|repo)|so gründlich wie möglich|extrem)\b/i,
  },
  {
    advice: { model: 'opus', effort: 'high', reason: 'komplex: Architektur, Debugging, viele Dateien' },
    words:
      /\b(architektur|architecture|refactor|refaktor|migration|migrier|redesign|debug|bug.*(seltsam|komisch|intermittent)|warum (funktioniert|geht)|performance|optimier|security|sicherheit|plan(e|ung)?|konzept|design|mehrere dateien|across files|algorithm|algorithmus|analysier|analy[sz]e|review|gründlich|thorough)\b/i,
  },
  {
    advice: { model: 'sonnet', effort: 'medium', reason: 'normale Coding-Aufgabe' },
    words:
      /\b(implementier|implement|schreib|write|füg.*hinzu|add|feature|funktion|function|fix|behebe|test(s)?|endpoint|komponente|component|script|skript|api|update|ändere|change)\b/i,
  },
  {
    advice: { model: 'haiku', effort: 'low', reason: 'klein & schnell: Frage, Umbenennung, Format' },
    words:
      /\b(typo|tippfehler|umbenenn|rename|formatier|format|übersetz|translate|was ist|what is|kurz|quick|einfach|liste|list|zeig|show|commit message|kommentar|comment|regex)\b/i,
  },
]

function advise(text: string): Advice | null {
  const t = text.trim()
  if (t.length < 12 || t.startsWith('/')) return null
  const hit = TIERS.find(tier => tier.words.test(t))
  let a: Advice = hit
    ? { ...hit.advice }
    : { model: 'sonnet', effort: 'medium', reason: 'keine klaren Signale – solider Standard' }
  // Lange, detaillierte Aufgaben eine Stufe hochsetzen
  if (t.length > 600 && a.model !== 'opus') a = { model: 'opus', effort: 'high', reason: `${a.reason}, aber sehr ausführlich` }
  else if (t.length > 300 && a.model === 'haiku') a = { model: 'sonnet', effort: 'medium', reason: `${a.reason}, aber länger` }
  return a
}

const same = (a: Advice | null, b: Advice | null) =>
  a?.model === b?.model && a?.effort === b?.effort && a?.reason === b?.reason

async function apply($: EngineInterface, a: Advice) {
  try {
    await $.command.run({ command: 'model', args: a.model })
    await $.command.run({ command: 'effort', args: a.effort })
    $.ui.toast(`Gesetzt: ${a.model} · ${a.effort}`)
  } catch {
    $.ui.toast(`Bitte selbst setzen: /model ${a.model} und /effort ${a.effort}`)
  }
}

export const register: Register = on => {
  // Live beim Tippen
  on('prompt.change', async ($, e, next) => {
    // Immer aktiv: die letzte Empfehlung bleibt stehen, bis neuer Text eine andere ergibt
    const a = advise(e.text)
    if (a !== null && !same(a, await read($, advice))) await update($, advice, () => a)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const a = await read($, advice)
    if (e.props.hasSurvey || a === null) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const current = (await $.session.model()).toLowerCase()
    const matches = current.includes(a.model)

    return (
      <Box>
        <Text dimColor>Empfehlung </Text>
        <Text bold color={a.model === 'opus' ? 'magenta' : a.model === 'sonnet' ? 'cyan' : 'green'}>
          {a.model} · {a.effort}
        </Text>
        <Text dimColor> – {a.reason}</Text>
        {matches ? (
          <Text dimColor> (Modell passt)</Text>
        ) : (
          <Text> </Text>
        )}
        <Button key="apply" label="übernehmen" dimColor={matches} onPress={() => apply($, a)} />
      </Box>
    )
  })
}
