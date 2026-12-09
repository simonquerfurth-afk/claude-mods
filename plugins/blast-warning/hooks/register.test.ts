import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// Die Person antwortet `answer` (oder schließt den Dialog bei 'dismiss');
// zurück kommen die ausgeführten Befehle, die gestellten Fragen und die Toasts.
function world(on: On, answer: 'Blockieren' | 'Zulassen' | 'dismiss') {
  const ran: string[] = []
  const asked: string[] = []
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const q = e.questions[0]!
    asked.push(q.question)
    if (answer === 'dismiss') return { deny: 'dismissed' }
    return { result: { questions: e.questions, answers: { [q.question]: answer } } }
  })
  on('tool.call', { tool: 'Bash' }, (_, e) => {
    ran.push(e.command)
    return { result: { stdout: '', stderr: '', interrupted: false } }
  })
  return { ran, asked, toasts }
}

const DANGEROUS = [
  'rm -rf build',
  'cd src && rm old.ts',
  'sudo rm /etc/x',
  'ls | xargs rm',
  'rmdir empty',
  'find . -name "*.tmp" -delete',
  'find . -name "*.o" -exec rm {} \\;',
  'git reset --hard origin/main',
  'git clean -fd',
  'git checkout -- .',
  'git checkout .',
  'git restore src/app.ts',
  'git stash drop',
  'git stash clear',
  'git branch -D feature',
  'git push --force origin main',
  'git push -f origin main',
  'git push --force-with-lease',
  'git push origin --delete old',
  'psql -c "DROP TABLE users"',
  'psql -c "truncate table logs"',
  'shred secret.txt',
  'dd if=/dev/zero of=/dev/sda',
  'mkfs.ext4 /dev/sdb1',
  'docker system prune -a',
]

const HARMLESS = [
  'ls -la',
  'git status',
  'git push -u origin feature',
  'git restore --staged file.ts',
  'git checkout main',
  'git branch -d merged',
  'npm run format',
  'echo "rm is a command"',
  'grep -r "DROP" docs',
  'firmware --version',
]

test('gefährliche Befehle lösen eine Rückfrage aus und sind ohne Zustimmung blockiert', async ($, on) => {
  const w = world(on, 'Blockieren')
  const passed: string[] = []
  for (const command of DANGEROUS) {
    const r = await $.tool.call({ tool: 'Bash', command })
    if (r.deny?.includes('blast-warning: Der Nutzer hat diesen Befehl blockiert') !== true) passed.push(command)
  }
  expect(passed).toEqual([])
  expect(w.ran).toEqual([])
  expect(w.asked).toHaveLength(DANGEROUS.length)
  expect(w.toasts).toHaveLength(DANGEROUS.length)
})

test('harmlose Befehle laufen ohne Rückfrage', async ($, on) => {
  const w = world(on, 'Blockieren')
  for (const command of HARMLESS) await $.tool.call({ tool: 'Bash', command })
  expect(w.asked).toEqual([])
  expect(w.ran).toEqual(HARMLESS)
})

test('„Zulassen“ führt den Befehl aus', async ($, on) => {
  const w = world(on, 'Zulassen')
  const r = await $.tool.call({ tool: 'Bash', command: 'rm -rf dist' })
  expect(r.deny).toBeUndefined()
  expect(w.ran).toEqual(['rm -rf dist'])
  expect(w.asked[0]).toContain('Dateien löschen (rm)')
  expect(w.asked[0]).toContain('rm -rf dist')
  expect(w.toasts).toEqual(['⚠ Blast warning: Claude will Dateien löschen (rm)'])
})

test('ein geschlossener Dialog zählt als Blockieren', async ($, on) => {
  const w = world(on, 'dismiss')
  const r = await $.tool.call({ tool: 'Bash', command: 'git reset --hard' })
  expect(r.deny).toContain('git reset --hard')
  expect(w.ran).toEqual([])
})

test('sehr lange Befehle werden in der Frage gekürzt', async ($, on) => {
  const w = world(on, 'Blockieren')
  const command = `rm ${'x'.repeat(500)}`
  await $.tool.call({ tool: 'Bash', command })
  expect(w.asked[0]).toContain(`${command.slice(0, 300)}…`)
  expect(w.asked[0]).not.toContain(command)
})
