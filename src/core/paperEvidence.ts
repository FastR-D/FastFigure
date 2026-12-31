import { z } from 'zod'

export const paperEvidenceKindSchema = z.enum(['sentence', 'equation', 'caption', 'section'])
export type PaperEvidenceKind = z.infer<typeof paperEvidenceKindSchema>

export const paperEvidenceUnitSchema = z.object({
  id: z.string().min(1).max(40),
  kind: paperEvidenceKindSchema,
  section: z.string().min(1).max(120),
  text: z.string().min(1).max(600),
}).strict()
export type PaperEvidenceUnit = z.infer<typeof paperEvidenceUnitSchema>

export const paperProvenanceSchema = z.object({
  status: z.enum(['explicit', 'derived']).default('explicit'),
  evidenceIds: z.array(z.string().min(1).max(40)).max(8).default([]),
  section: z.string().max(120).optional(),
  quote: z.string().max(300).optional(),
}).strict()
export type PaperProvenance = z.infer<typeof paperProvenanceSchema>

export interface IndexedPaperEvidence {
  units: PaperEvidenceUnit[]
  topUnits: PaperEvidenceUnit[]
}

const DROP_WITH_ARG = [
  'cite', 'citep', 'citet', 'citealp', 'citeauthor', 'citeyear', 'ref', 'eqref', 'autoref', 'cref', 'Cref', 'pageref',
  'label', 'url', 'vspace', 'hspace', 'vspace\\*', 'hspace\\*', 'usepackage', 'documentclass', 'bibliographystyle',
  'bibliography', 'author', 'affil', 'affiliation', 'email', 'thanks', 'date', 'includegraphics', 'input', 'include',
]
const KEEP_ARG = [
  'textbf', 'textit', 'emph', 'texttt', 'textsc', 'textsf', 'textrm', 'textup', 'underline', 'mbox', 'text',
  'mathrm', 'mathbf', 'mathit', 'paragraph', 'subparagraph', 'footnote', 'title',
]
const DROP_BARE = [
  'maketitle', 'centering', 'noindent', 'newpage', 'clearpage', 'small', 'footnotesize', 'xspace', 'item',
  'appendix', 'medskip', 'bigskip', 'smallskip',
]
const CAPTION_MARK = '\u0000caption:'

function braceArgument(text: string, at: number): string | null {
  if (at < 0) return null
  let i = text.indexOf('{', at)
  const bracket = text.indexOf('[', at)
  if (bracket >= 0 && bracket < i) {
    const close = text.indexOf(']', bracket)
    if (close < 0) return null
    i = text.indexOf('{', close)
  }
  if (i < 0) return null
  let depth = 0
  for (let j = i; j < text.length; j++) {
    if (text[j] === '\\') { j++; continue }
    if (text[j] === '{') depth++
    else if (text[j] === '}' && --depth === 0) return text.slice(i + 1, j)
  }
  return null
}

/** Collect argument-free LaTeX macros defined via \newcommand / \renewcommand / \providecommand / \def. */
export function collectLatexMacros(text: string): Map<string, string> {
  const macros = new Map<string, string>()
  const re = /\\(?:(?:re|provide)?newcommand\*?\s*\{?\\([A-Za-z]+)\}?(\s*\[\d\])?|def\s*\\([A-Za-z]+)(#\d)?)\s*\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const name = m[1] ?? m[3]
    const hasArgs = Boolean(m[2] ?? m[4])
    let depth = 1, i = re.lastIndex
    const start = i
    while (i < text.length && depth > 0) {
      if (text[i] === '\\') i++
      else if (text[i] === '{') depth++
      else if (text[i] === '}') depth--
      i++
    }
    if (depth !== 0) break
    if (!hasArgs && name) macros.set(name, text.slice(start, i - 1).replace(/\\xspace\b/g, '').trim())
    re.lastIndex = i
  }
  return macros
}

export function expandLatexMacros(text: string, macros: Map<string, string>): string {
  if (!macros.size) return text
  const names = [...macros.keys()].sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`\\\\(${names.join('|')})(?![A-Za-z])(\\{\\})?`, 'g')
  let out = text
  for (let pass = 0; pass < 4; pass++) {
    const next = out.replace(re, (_m, name: string) => macros.get(name) ?? '')
    if (next === out) break
    out = next
  }
  return out
}

export function extractLatexBody(text: string): string {
  const macros = collectLatexMacros(text)
  const begin = text.search(/\\begin\{document\}/)
  let body = begin >= 0 ? text.slice(begin).replace(/^\\begin\{document\}/, '') : text
  const end = body.search(/\\end\{document\}/)
  if (end >= 0) body = body.slice(0, end)
  body = body.replace(/^\s*\\(?:(?:re|provide)?newcommand|def)\b.*$/gm, '')
  body = body.replace(/\\begin\{(figure|table|algorithm)\*?\}[\s\S]*?\\end\{\1\*?\}/g, env => {
    const caption = braceArgument(env, env.indexOf('\\caption'))
    return caption ? `\n\n${CAPTION_MARK}${caption.replace(/\s+/g, ' ')}\n\n` : '\n'
  })
  return expandLatexMacros(body, macros)
}

function stripLatexLineComments(raw: string): string {
  return raw
    .split(/\r?\n/)
    .map(line => line.replace(/(^|[^\\])%.*$/, '$1'))
    .join('\n')
}

function cleanLatexText(raw: string): string {
  return raw
    .replace(/\\begin\{(figure|table|algorithm|tikzpicture|lstlisting)\*?\}[\s\S]*?\\end\{\1\*?\}/g, '')
    .replace(new RegExp(`\\\\(?:${DROP_WITH_ARG.join('|')})(?:\\[[^\\]]*\\])?\\{[^}]*\\}`, 'g'), '')
    .replace(new RegExp(`\\\\(?:${KEEP_ARG.join('|')})\\{([^}]*)\\}`, 'g'), '$1')
    .replace(new RegExp(`\\\\(?:${DROP_BARE.join('|')})\\b(\\{\\})?`, 'g'), '')
    .replace(/\\(begin|end)\{[^}]*\}/g, '')
    .replace(/~/g, ' ')
    .replace(/\\([%&#_$])/g, '$1')
    .replace(/\\\\/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?)])/g, '$1')
    .trim()
}

function cleanPlainText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

function tokenize(text: string): string[] {
  const ascii = text.toLowerCase().replace(/[^a-z0-9_]+/g, ' ').split(/\s+/).filter(w => w.length >= 2)
  const cjk = text.match(/[\u4e00-\u9fff]{2,}/g)?.flatMap(chunk => {
    const grams: string[] = [chunk]
    for (let i = 0; i + 1 < chunk.length; i++) grams.push(chunk.slice(i, i + 2))
    return grams
  }) ?? []
  return [...ascii, ...cjk]
}

/**
 * Deterministically parse LaTeX, Markdown, or plain paper prose into section-tagged evidence units
 * and rank the most relevant units for a target figure caption or goal.
 */
export function indexPaperEvidence(rawText: string, query: string, options: { maxTopUnits?: number } = {}): IndexedPaperEvidence {
  const maxTopUnits = options.maxTopUnits ?? 24
  const units: PaperEvidenceUnit[] = []
  let currentSection = 'Overview'
  let underHeading = false
  let beforeAbstract: { section: string; underHeading: boolean } | null = null
  let counter = 1
  const untitled = new Set<PaperEvidenceUnit>()

  const addUnit = (unit: PaperEvidenceUnit) => {
    units.push(unit)
    if (!underHeading) untitled.add(unit)
  }

  const isLatex = /\\(?:begin\{document\}|documentclass|(?:re|provide)?newcommand|(?:sub)*section\*?\{|begin\{(?:abstract|equation|align|gather|figure)\*?\})/.test(rawText)
  let text = rawText
  if (isLatex) {
    // Strip LaTeX % comments line-by-line before any paragraph joining so comments never swallow subsequent lines.
    text = extractLatexBody(stripLatexLineComments(text))
  }

  const lines = text.split(/\r?\n/)
  let paraBuf: string[] = []
  let inEqEnv: string | null = null
  let eqBuf: string[] = []

  const flushParagraph = () => {
    if (!paraBuf.length) return
    const joined = paraBuf.join(' ')
    const cleaned = isLatex ? cleanLatexText(joined) : cleanPlainText(joined)
    paraBuf = []
    if (cleaned.length < 15) return
    const sentences = cleaned.split(/(?<=[.!?。！？])\s+(?=[A-Z0-9\u4e00-\u9fff])|(?<=[。！？])(?=[A-Z0-9\u4e00-\u9fff])/)
    for (const s of sentences) {
      const trimmed = s.trim()
      if (trimmed.length >= 16) {
        addUnit({ id: `u_${counter++}`, kind: 'sentence', section: currentSection, text: trimmed.slice(0, 420) })
      }
    }
  }

  for (const line of lines) {
    if (inEqEnv) {
      const endRe = inEqEnv === '$$' ? /\$\$/ : new RegExp(`\\\\end\\{${inEqEnv}\\*?\\}`)
      const endMatch = line.match(endRe)
      if (endMatch) {
        eqBuf.push(line.slice(0, endMatch.index))
        const eq = eqBuf.join(' ').replace(/\s+/g, ' ').trim()
        if (eq.length >= 3) addUnit({ id: `eq_${counter++}`, kind: 'equation', section: currentSection, text: eq.slice(0, 320) })
        inEqEnv = null
        eqBuf = []
      } else eqBuf.push(line)
      continue
    }

    const eqStart = line.match(/\\begin\{(equation|align|gather)\*?\}(.*)$/)
    if (eqStart) {
      flushParagraph()
      const envName = eqStart[1]!, rest = eqStart[2] ?? ''
      const sameEnd = rest.match(new RegExp(`\\\\end\\{${envName}\\*?\\}`))
      if (sameEnd) {
        const eq = rest.slice(0, sameEnd.index).replace(/\s+/g, ' ').trim()
        if (eq.length >= 3) addUnit({ id: `eq_${counter++}`, kind: 'equation', section: currentSection, text: eq.slice(0, 320) })
      } else {
        inEqEnv = envName
        eqBuf = [rest]
      }
      continue
    }

    if (line.trim().startsWith('$$')) {
      flushParagraph()
      const stripped = line.trim().slice(2)
      const close = stripped.indexOf('$$')
      if (close >= 0) {
        const eq = stripped.slice(0, close).trim()
        if (eq.length >= 3) addUnit({ id: `eq_${counter++}`, kind: 'equation', section: currentSection, text: eq.slice(0, 320) })
      } else {
        inEqEnv = '$$'
        eqBuf = [stripped]
      }
      continue
    }

    if (line.startsWith(CAPTION_MARK)) {
      flushParagraph()
      const caption = cleanLatexText(line.slice(CAPTION_MARK.length))
      if (caption.length >= 8) addUnit({ id: `cap_${counter++}`, kind: 'caption', section: currentSection, text: caption.slice(0, 420) })
      continue
    }

    if (/\\begin\{abstract\}/.test(line)) {
      flushParagraph()
      beforeAbstract = { section: currentSection, underHeading }
      currentSection = 'Abstract'
      underHeading = true
      const rest = line.replace(/^.*\\begin\{abstract\}/, '').trim()
      if (rest) paraBuf.push(rest)
      continue
    }
    if (/\\end\{abstract\}/.test(line)) {
      const before = line.replace(/\\end\{abstract\}.*$/, '').trim()
      if (before) paraBuf.push(before)
      flushParagraph()
      if (beforeAbstract) {
        currentSection = beforeAbstract.section
        underHeading = beforeAbstract.underHeading
        beforeAbstract = null
      }
      continue
    }

    const latexHeading = line.match(/\\(?:sub)*section\*?(?:\[[^\]]*\])?\{([^}]+)\}/)
    const mdHeading = line.match(/^#{1,4}\s+(.+)$/)
    if (latexHeading || mdHeading) {
      flushParagraph()
      const title = cleanLatexText((latexHeading?.[1] ?? mdHeading?.[1] ?? '').trim())
      if (title) {
        currentSection = title.slice(0, 120)
        underHeading = true
      }
      continue
    }

    if (!line.trim()) {
      flushParagraph()
    } else {
      paraBuf.push(line)
    }
  }
  flushParagraph()

  const queryTokens = new Set(tokenize(query))
  const methodHeadingRe = /\b(method|methodology|approach|architecture|framework|model|design|algorithm|overview|training|inference)\b|方法|架构|模型|框架|设计/i
  const scored = units.map((unit, index) => {
    const tokens = tokenize(unit.text)
    const secTokens = untitled.has(unit) ? [] : tokenize(unit.section)
    let score = 0
    if (queryTokens.size) {
      const seen = new Set<string>()
      for (const tok of tokens) {
        if (queryTokens.has(tok) && !seen.has(tok)) { score += 3; seen.add(tok) }
      }
      for (const tok of secTokens) {
        if (queryTokens.has(tok)) score += 2
      }
    }
    if (!untitled.has(unit) && methodHeadingRe.test(unit.section)) score += 2.5
    if (unit.kind === 'equation') score += 1.5
    if (unit.kind === 'caption') score += 1
    return { unit, index, score }
  })

  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  const topUnits = scored.slice(0, maxTopUnits).sort((a, b) => a.index - b.index).map(row => row.unit)
  return { units, topUnits }
}

export function formatEvidencePromptBlock(units: PaperEvidenceUnit[]): string {
  if (!units.length) return ''
  return `\n论文证据单元（非装饰模块与关键连线须以此为依据，不得凭空虚构论文未提及的组件或实验值）：\n${units.map(u => `[${u.id} | ${u.section} | ${u.kind}] ${u.text}`).join('\n')}`
}
