import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const KB = 1024

// Die Datei, die fs.stat meldet, und ob Read selbst lief.
function world(on: On, stat: { kind: 'file' | 'dir'; size: number } | 'missing') {
  const reads: string[] = []
  const status: (string | undefined)[] = []
  on('ui.status', (_, e) => {
    status.push(e.text)
    return { value: undefined }
  })
  on('fs.stat', () => {
    if (stat === 'missing') throw new Error('ENOENT')
    return { value: { ...stat, mtimeMs: 0, isLink: false } }
  })
  on('tool.call', { tool: 'Read' }, (_, e) => {
    reads.push(e.file_path)
    return { result: { type: 'text', file: { filePath: e.file_path, content: 'x', numLines: 1, startLine: 1, totalLines: 1 } } }
  })
  return { reads, status }
}

test('eine große Datei wird nicht komplett gelesen', async ($, on) => {
  const { reads, status } = world(on, { kind: 'file', size: 200 * KB })
  const ran = await $.tool.call({ tool: 'Read', file_path: '/repo/big.log' })

  expect(reads).toEqual([])
  expect(status).toEqual(['read-guard: big.log (200 KB) nicht komplett gelesen'])
  expect(ran.deny).toContain('read-guard: /repo/big.log ist 200 KB groß (~51k Tokens)')
  expect(ran.deny).toContain('offset/limit')
  expect(ran.deny).toContain('allow_large: true')
})

test('eine kleine Datei wird gelesen', async ($, on) => {
  const { reads } = world(on, { kind: 'file', size: 10 * KB })
  await $.tool.call({ tool: 'Read', file_path: '/repo/small.ts' })
  expect(reads).toEqual(['/repo/small.ts'])
})

test('genau an der Grenze (60 KB) wird noch gelesen', async ($, on) => {
  const { reads } = world(on, { kind: 'file', size: 60 * KB })
  await $.tool.call({ tool: 'Read', file_path: '/repo/edge.ts' })
  expect(reads).toEqual(['/repo/edge.ts'])
})

test('knapp über der Grenze wird blockiert', async ($, on) => {
  const { reads } = world(on, { kind: 'file', size: 60 * KB + 1 })
  const ran = await $.tool.call({ tool: 'Read', file_path: '/repo/edge.ts' })
  expect(reads).toEqual([])
  expect(ran.deny).toContain('ist 60 KB groß')
})

test('gezieltes Lesen mit offset/limit, pages oder allow_large geht durch', async ($, on) => {
  const { reads } = world(on, { kind: 'file', size: 500 * KB })
  await $.tool.call({ tool: 'Read', file_path: '/repo/a.log', offset: 100, limit: 50 })
  await $.tool.call({ tool: 'Read', file_path: '/repo/b.log', limit: 50 })
  await $.tool.call({ tool: 'Read', file_path: '/repo/c.pdf', pages: '1-2' })
  await $.tool.call({ tool: 'Read', file_path: '/repo/d.log', allow_large: true })
  expect(reads).toEqual(['/repo/a.log', '/repo/b.log', '/repo/c.pdf', '/repo/d.log'])
})

test('Bilder, PDFs und Notebooks sind ausgenommen', async ($, on) => {
  const { reads } = world(on, { kind: 'file', size: 5000 * KB })
  for (const f of ['/r/a.PNG', '/r/b.jpeg', '/r/c.pdf', '/r/d.ipynb', '/r/e.svg']) {
    await $.tool.call({ tool: 'Read', file_path: f })
  }
  expect(reads).toHaveLength(5)
})

test('Ordner und nicht vorhandene Dateien überlässt es Read', async ($, on) => {
  const { reads } = world(on, { kind: 'dir', size: 900 * KB })
  await $.tool.call({ tool: 'Read', file_path: '/repo/src' })
  expect(reads).toEqual(['/repo/src'])
})

test('wenn fs.stat scheitert, wird trotzdem gelesen', async ($, on) => {
  const { reads } = world(on, 'missing')
  await $.tool.call({ tool: 'Read', file_path: '/repo/gone.txt' })
  expect(reads).toEqual(['/repo/gone.txt'])
})
