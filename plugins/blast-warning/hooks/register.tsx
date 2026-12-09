import type { Register } from 'claude-code'

// Befehle, die Dateien löschen oder Arbeit unwiderruflich verwerfen.
const DANGER: { re: RegExp; what: string }[] = [
  { re: /(^|[;&|(]\s*|\bsudo\s+|\bxargs\s+)rm(\s|$)/, what: 'Dateien löschen (rm)' },
  { re: /\brmdir\s/, what: 'Ordner löschen (rmdir)' },
  { re: /\bfind\b[^\n]*\s-delete\b/, what: 'Dateien per find -delete löschen' },
  { re: /\bfind\b[^\n]*-exec\s+rm\b/, what: 'Dateien per find -exec rm löschen' },
  { re: /\bgit\s+reset\s+[^\n]*--hard\b/, what: 'ungespeicherte Änderungen verwerfen (git reset --hard)' },
  { re: /\bgit\s+clean\s+[^\n]*-[a-zA-Z]*f/, what: 'nicht versionierte Dateien löschen (git clean)' },
  { re: /\bgit\s+checkout\s+(--\s+)?\.(\s|$)/, what: 'alle Änderungen verwerfen (git checkout .)' },
  { re: /\bgit\s+restore\s+(?![^\n]*--staged)[^\n]*/, what: 'Änderungen verwerfen (git restore)' },
  { re: /\bgit\s+stash\s+(drop|clear)\b/, what: 'Stash löschen' },
  { re: /\bgit\s+branch\s+[^\n]*-D\b/, what: 'Branch hart löschen (git branch -D)' },
  { re: /\bgit\s+push\s+[^\n]*(--force\b|-f\b|--force-with-lease\b)/, what: 'Remote-Verlauf überschreiben (git push --force)' },
  { re: /\bgit\s+push\s+[^\n]*--delete\b/, what: 'Remote-Branch löschen' },
  { re: /\b(drop\s+(table|database|schema)|truncate\s+table)\b/i, what: 'Datenbank-Daten löschen' },
  { re: /\bshred\b|\bdd\s+[^\n]*of=|\bmkfs\b/, what: 'Daten überschreiben (shred/dd/mkfs)' },
  { re: /\bdocker\s+(system|volume|image)\s+prune\b/, what: 'Docker-Daten löschen (prune)' },
]

export const register: Register = on => {
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const hit = DANGER.find(d => d.re.test(e.command))
    if (hit === undefined) return next(e)

    const cmd = e.command.length > 300 ? `${e.command.slice(0, 300)}…` : e.command
    $.ui.toast(`⚠ Blast warning: Claude will ${hit.what}`)
    let answer = ''
    try {
      answer = await $.ui.ask(`⚠ Claude will ${hit.what}:\n\n${cmd}\n\nZulassen?`, {
        header: 'Blast',
        options: ['Blockieren', 'Zulassen'],
      })
    } catch {
      answer = 'Blockieren'
    }
    if (answer === 'Zulassen') return next(e)
    return {
      deny:
        `blast-warning: Der Nutzer hat diesen Befehl blockiert (${hit.what}). ` +
        'Nichts löschen oder verwerfen; frag nach, was behalten werden soll, oder such einen nicht-destruktiven Weg (z. B. verschieben statt löschen, vorher committen oder sichern).',
    }
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'blast-warning: Prüfung fehlgeschlagen, Befehl sicherheitshalber blockiert.' },
  )
}
