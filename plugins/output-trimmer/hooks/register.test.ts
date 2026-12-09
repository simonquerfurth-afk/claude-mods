import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

// Der Befehl gibt `stdout`/`stderr` aus; zurück kommen die gesicherten Dateien und Statuszeilen.
function world(on: On, out: { stdout: string; stderr?: string; isError?: boolean }, opts: { canWrite?: boolean } = {}) {
  const files: Record<string, string> = {}
  const status: (string | undefined)[] = []
  mock.clock(on, { now: 1700 })
  on('session.info', () => ({ value: { scratchpadDir: '/scratch' } as never }))
  on('fs.write', (_, e) => {
    if (opts.canWrite === false) throw new Error('EACCES')
    files[e.path] = e.text
    return { value: undefined as never }
  })
  on('ui.status', (_, e) => {
    status.push(e.text)
    return { value: undefined }
  })
  on('tool.call', { tool: 'Bash' }, () =>
    out.isError
      ? { isError: true, result: { stdout: lines(300), stderr: 'boom', interrupted: false } }
      : { result: { stdout: out.stdout, stderr: out.stderr ?? '', interrupted: false } },
  )
  return { files, status }
}

// Bash-Aufruf mit Ergebnis als stdout/stderr gelesen.
type BashOut = { stdout: string; stderr: string }
async function bash($: Engine) {
  const r = await $.tool.call({ tool: 'Bash', command: 'x' })
  return { ...r, out: r.result as BashOut | undefined }
}

const lines = (n: number, width = 300) => Array.from({ length: n }, (_, i) => `${i}:${'x'.repeat(width)}`).join('\n')

test('kurze Ausgaben bleiben unverändert', async ($, on) => {
  const w = world(on, { stdout: 'hello\nworld', stderr: 'warn' })
  const r = await bash($)
  expect(r.out?.stdout).toBe('hello\nworld')
  expect(r.out?.stderr).toBe('warn')
  expect(w.files).toEqual({})
  expect(w.status).toEqual([])
})

test('lange Ausgaben mit vielen Zeilen behalten die ersten und letzten 60 Zeilen', async ($, on) => {
  const stdout = lines(500)
  const w = world(on, { stdout })
  const r = await bash($)
  const out = r.out!.stdout
  const all = stdout.split('\n')

  expect(out.startsWith(all.slice(0, 60).join('\n'))).toBe(true)
  expect(out.endsWith(all.slice(-60).join('\n'))).toBe(true)
  expect(out).not.toContain(`\n${all[200]}\n`)
  expect(out).toContain('[output-trimmer: ')
  expect(out).toContain('Zeichen in der Mitte ausgelassen. Volle Ausgabe: /scratch/output-trimmer-1700-stdout.txt')

  // Die volle Ausgabe ist gesichert.
  expect(Object.keys(w.files)).toEqual(['/scratch/output-trimmer-1700-stdout.txt'])
  expect(w.files['/scratch/output-trimmer-1700-stdout.txt'] === stdout).toBe(true)
  expect(w.status).toHaveLength(1)
  expect(w.status[0]).toMatch(/^output-trimmer: ~\d+k Tokens gespart$/)
})

test('eine lange Zeile wird nach Zeichen gekürzt', async ($, on) => {
  const stdout = 'a'.repeat(10000) + 'b'.repeat(10000)
  world(on, { stdout })
  const r = await bash($)
  const out = r.out!.stdout
  expect(out.startsWith('a'.repeat(6000))).toBe(true)
  expect(out.endsWith('b'.repeat(6000))).toBe(true)
  expect(out).toContain('[output-trimmer: 8000 Zeichen in der Mitte ausgelassen.')
})

test('stderr wird ebenso gekürzt, stdout bleibt', async ($, on) => {
  const w = world(on, { stdout: 'ok', stderr: lines(300) })
  const r = await bash($)
  expect(r.out?.stdout).toBe('ok')
  expect(r.out?.stderr).toContain('[output-trimmer: ')
  expect(Object.keys(w.files)).toEqual(['/scratch/output-trimmer-1700-stderr.txt'])
})

test('kann die Datei nicht gesichert werden, gibt es einen anderen Hinweis', async ($, on) => {
  world(on, { stdout: lines(300) }, { canWrite: false })
  const r = await bash($)
  expect(r.out?.stdout).toContain('Für Details den Befehl gezielter (grep, head, tail) erneut ausführen.')
  expect(r.out?.stdout).not.toContain('Volle Ausgabe:')
})

test('fehlgeschlagene Befehle bleiben unangetastet', async ($, on) => {
  const w = world(on, { stdout: '', isError: true })
  const r = await bash($)
  expect(r.isError).toBe(true)
  expect(r.out?.stdout).not.toContain('[output-trimmer: ')
  expect(w.files).toEqual({})
})
