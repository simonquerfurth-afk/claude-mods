import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

// Ab dieser Größe wird gekürzt; behalten werden Anfang und Ende.
const MAX_CHARS = 12000
const KEEP_LINES = 60

const saved = atom({ plugin: 'output-trimmer', key: 'savedChars' } as const, 0)

async function trim($: EngineInterface, text: string, label: string): Promise<string> {
  if (text.length <= MAX_CHARS) return text
  const lines = text.split('\n')
  let head: string
  let tail: string
  if (lines.length > KEEP_LINES * 2) {
    head = lines.slice(0, KEEP_LINES).join('\n')
    tail = lines.slice(-KEEP_LINES).join('\n')
  } else {
    head = text.slice(0, MAX_CHARS / 2)
    tail = text.slice(-MAX_CHARS / 2)
  }
  // Volle Ausgabe sichern, damit nichts verloren geht
  const dir = (await $.session.info()).scratchpadDir ?? '/tmp'
  const path = `${dir}/output-trimmer-${await $.clock.now()}-${label}.txt`
  let where = ''
  try {
    await $.fs.write(path, text)
    where = ` Volle Ausgabe: ${path} (gezielt mit grep/sed -n lesen).`
  } catch {
    where = ' Für Details den Befehl gezielter (grep, head, tail) erneut ausführen.'
  }
  const cut = text.length - head.length - tail.length
  await update($, saved, n => n + cut)
  return `${head}\n\n[output-trimmer: ${cut} Zeichen in der Mitte ausgelassen.${where}]\n\n${tail}`
}

export const register: Register = on => {
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError === true) return ran
    const r = ran.result
    if (r.stdout.length <= MAX_CHARS && r.stderr.length <= MAX_CHARS) return ran

    const stdout = await trim($, r.stdout, 'stdout')
    const stderr = await trim($, r.stderr, 'stderr')
    $.ui.status(`output-trimmer: ~${Math.round((await read($, saved)) / 4000)}k Tokens gespart`)
    return { result: { ...r, stdout, stderr }, context: ran.context }
  }).catch(($, e, next) => next(e))
}
