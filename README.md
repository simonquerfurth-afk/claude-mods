# claude-mods

Acht Mods für Claude Code: Token sparen, den Überblick behalten und nichts versehentlich verlieren.

| Mod | Was er tut |
| --- | --- |
| `context-meter` | Leiste über dem Eingabefeld mit dem Füllstand des Kontextfensters. Gelb ab 60 %, rot ab 80 %, mit Pop-up-Hinweis. Taste `0` (bei leerem Eingabefeld) oder der Button startet `/compact`. Befehle: `/cc` (sofort compacten), `/kontext` (genaue Zahl). |
| `model-advisor` | Schlägt schon beim Tippen Modell und Effort-Stufe vor (z. B. `opus · high`). „übernehmen“ setzt beides. Arbeitet lokal mit Stichwörtern, kostet keine Tokens. |
| `output-trimmer` | Kürzt sehr lange Befehlsausgaben (über 12.000 Zeichen) auf Anfang und Ende. Die volle Ausgabe wird in eine Datei gespeichert, deren Pfad Claude bekommt. |
| `read-guard` | Verhindert, dass Dateien über 60 KB komplett gelesen werden. Claude soll stattdessen gezielt suchen und nur Ausschnitte lesen. |
| `usage-meter` | Zeile mit Kosten der Sitzung, 5-Stunden-Limit, Wochenlimit und Prompt-Cache-Status. |
| `clear-reminder` | Erkennt beim Tippen einen Themenwechsel und schlägt `/clear` vor, statt den alten Kontext mitzuschicken. |
| `catch-me-up` | Seitenleiste: worum es in der Sitzung geht (deine erste Aufgabe), was zuletzt gefragt wurde, was erledigt ist, was noch ansteht, und welche Dateien zuletzt geändert wurden. Öffnet sich von selbst, sonst mit `/catchup`. |
| `blast-warning` | Fragt dich, bevor Claude Dateien löscht oder Arbeit unwiderruflich verwirft (`rm`, `git reset --hard`, `git clean`, `git push --force`, `DROP TABLE` …). Blockieren ist die Vorauswahl. |

## Installation

Das Repo ist privat: Auf deinem Rechner muss Git Zugriff auf GitHub haben (SSH-Schlüssel, oder `gh auth login` und danach `gh auth setup-git`).

Im Eingabefeld von Claude Code (Terminal), pro Mod:

```
/plugin install context-meter --marketplace simonquerfurth-afk/claude-mods
/plugin install model-advisor --marketplace simonquerfurth-afk/claude-mods
/plugin install output-trimmer --marketplace simonquerfurth-afk/claude-mods
/plugin install read-guard --marketplace simonquerfurth-afk/claude-mods
/plugin install usage-meter --marketplace simonquerfurth-afk/claude-mods
/plugin install clear-reminder --marketplace simonquerfurth-afk/claude-mods
/plugin install catch-me-up --marketplace simonquerfurth-afk/claude-mods
/plugin install blast-warning --marketplace simonquerfurth-afk/claude-mods
```

Beim ersten Mal mit `y` bestätigen, dass der Marketplace hinzugefügt wird, dann den Bereich **user** wählen (Enter). Dann sind die Mods in jeder Sitzung aktiv.

Aus einer Shell geht es auch: `claude plugin install <mod> --marketplace simonquerfurth-afk/claude-mods`

In der Desktop-App: + neben dem Eingabefeld → Plugins → Add marketplace mit `simonquerfurth-afk/claude-mods` → Add plugin.

## Tests

Jeder Mod hat Tests in `plugins/<mod>/hooks/register.test.ts(x)`. Sie laufen ohne echte Sitzung gegen die Engine von Claude Code:

```
claude plugin test plugins/<mod>
for m in plugins/*/; do claude plugin test "$m"; done   # alle
```

## Anpassen

Die Schwellen stehen jeweils oben in `plugins/<mod>/hooks/register.tsx` (z. B. `SUGGEST_AT`, `MAX_CHARS`, `MAX_BYTES`).
