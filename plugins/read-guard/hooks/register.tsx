import type { Register } from 'claude-code'

// Dateien über dieser Größe werden nicht mehr komplett gelesen.
const MAX_BYTES = 60 * 1024
// Bilder, PDFs und Notebooks prüft Read selbst bzw. braucht sie ganz.
const EXEMPT = /\.(png|jpe?g|gif|webp|bmp|svg|pdf|ipynb)$/i

export const register: Register = on => {
  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    // Gezieltes Lesen oder bewusst "allow_large": durchlassen
    if (e.offset !== undefined || e.limit !== undefined || e.pages !== undefined || e.allow_large) return next(e)
    if (EXEMPT.test(e.file_path)) return next(e)

    let size = 0
    try {
      const st = await $.fs.stat(e.file_path, { resolve: true })
      if (st.kind !== 'file') return next(e)
      size = st.size
    } catch {
      return next(e)
    }
    if (size <= MAX_BYTES) return next(e)

    const kb = Math.round(size / 1024)
    $.ui.status(`read-guard: ${e.file_path.split('/').pop()} (${kb} KB) nicht komplett gelesen`)
    return {
      deny:
        `read-guard: ${e.file_path} ist ${kb} KB groß (~${Math.round(size / 4000)}k Tokens). ` +
        'Bitte nicht komplett lesen: erst mit Grep die relevante Stelle finden und dann Read mit offset/limit nutzen. ' +
        'Nur wenn wirklich die ganze Datei nötig ist, Read mit allow_large: true aufrufen.',
    }
  }).catch(($, e, next) => next(e))
}
