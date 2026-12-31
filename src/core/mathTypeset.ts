import type { SvgElement } from './svg.ts'
import type { TextStyle } from './model.ts'
import { measureTextEvidence } from './textGeometry.ts'
import { fontStack } from '../data/materials.ts'

export interface MathBox {
  width: number
  ascent: number
  descent: number
  elements: SvgElement[]
}

export interface ExternalMathEngine {
  typeset(tex: string, fontSize: number, color: string, display: boolean): MathBox | null
}

let externalEngine: ExternalMathEngine | null = null

/** Optional hook to plug in a full MathJax/KaTeX outline renderer when bundled. */
export function registerMathEngine(engine: ExternalMathEngine | null): void {
  externalEngine = engine
}

export type InlineSegment = { kind: 'text'; value: string } | { kind: 'math'; tex: string }

const COMBINING_TO_TEX: Record<string, string> = {
  '\u0300': '\\grave',
  '\u0301': '\\acute',
  '\u0302': '\\hat',
  '\u0303': '\\tilde',
  '\u0304': '\\bar',
  '\u0305': '\\overline',
  '\u0307': '\\dot',
  '\u0308': '\\ddot',
  '\u20D7': '\\vec',
}

const ACCENT_RE = new RegExp(`(\\\\[A-Za-z]+|[^\\s\\\\{}])([${Object.keys(COMBINING_TO_TEX).join('')}]+)`, 'gu')

export function normalizeUnicodeAccentsToTex(tex: string): string {
  return tex.replace(ACCENT_RE, (_m, base: string, marks: string) =>
    [...marks].reduce((acc, mark) => `${COMBINING_TO_TEX[mark] ?? ''}{${acc}}`, base),
  )
}

/**
 * Split text into plain runs and inline `$...$` TeX segments.
 * Follows TeX/Pandoc currency safety rules: opening `$` must be followed by non-space,
 * closing `$` must be preceded by non-space and not followed by a digit (`$5 vs $10` stays text).
 */
export function splitInlineMath(input: string): InlineSegment[] {
  const out: InlineSegment[] = []
  let buf = ''
  let i = 0
  const flushText = () => {
    if (buf) {
      out.push({ kind: 'text', value: buf })
      buf = ''
    }
  }
  while (i < input.length) {
    if (input[i] === '\\' && input[i + 1] === '$') {
      buf += '$'
      i += 2
      continue
    }
    if (input[i] === '$') {
      const display = input[i + 1] === '$'
      const start = i + (display ? 2 : 1)
      if (!display && (start >= input.length || /\s/.test(input[start]!))) {
        buf += '$'
        i += 1
        continue
      }
      let end = -1
      for (let j = start; j < input.length; j++) {
        if (input[j] === '\\') {
          j++
          continue
        }
        if (display) {
          if (input[j] === '$' && input[j + 1] === '$') {
            end = j
            break
          }
        } else if (input[j] === '$') {
          const prev = input[j - 1]
          const next = input[j + 1]
          if (prev && !/\s/.test(prev) && !(next && /\d/.test(next))) {
            end = j
            break
          }
        }
      }
      if (end > start) {
        flushText()
        out.push({ kind: 'math', tex: input.slice(start, end).trim() })
        i = end + (display ? 2 : 1)
        continue
      }
    }
    buf += input[i]
    i++
  }
  flushText()
  return out
}

export function containsInlineMath(input: string): boolean {
  if (!input.includes('$')) return false
  return splitInlineMath(input).some(seg => seg.kind === 'math')
}

const SYMBOLS: Record<string, { glyph: string; upright?: boolean; wide?: boolean }> = {
  alpha: { glyph: 'α' }, beta: { glyph: 'β' }, gamma: { glyph: 'γ' }, delta: { glyph: 'δ' },
  epsilon: { glyph: 'ϵ' }, varepsilon: { glyph: 'ε' }, zeta: { glyph: 'ζ' }, eta: { glyph: 'η' },
  theta: { glyph: 'θ' }, vartheta: { glyph: 'ϑ' }, iota: { glyph: 'ι' }, kappa: { glyph: 'κ' },
  lambda: { glyph: 'λ' }, mu: { glyph: 'μ' }, nu: { glyph: 'ν' }, xi: { glyph: 'ξ' },
  pi: { glyph: 'π' }, rho: { glyph: 'ρ' }, sigma: { glyph: 'σ' }, tau: { glyph: 'τ' },
  upsilon: { glyph: 'υ' }, phi: { glyph: 'ϕ' }, varphi: { glyph: 'φ' }, chi: { glyph: 'χ' },
  psi: { glyph: 'ψ' }, omega: { glyph: 'ω' },
  Gamma: { glyph: 'Γ', upright: true }, Delta: { glyph: 'Δ', upright: true }, Theta: { glyph: 'Θ', upright: true },
  Lambda: { glyph: 'Λ', upright: true }, Xi: { glyph: 'Ξ', upright: true }, Pi: { glyph: 'Π', upright: true },
  Sigma: { glyph: 'Σ', upright: true }, Phi: { glyph: 'Φ', upright: true }, Psi: { glyph: 'Ψ', upright: true },
  Omega: { glyph: 'Ω', upright: true },
  times: { glyph: '×', upright: true, wide: true }, cdot: { glyph: '·', upright: true, wide: true },
  dots: { glyph: '…', upright: true }, ldots: { glyph: '…', upright: true }, cdots: { glyph: '⋯', upright: true },
  pm: { glyph: '±', upright: true, wide: true }, mp: { glyph: '∓', upright: true, wide: true },
  oplus: { glyph: '⊕', upright: true, wide: true }, otimes: { glyph: '⊗', upright: true, wide: true },
  odot: { glyph: '⊙', upright: true, wide: true }, circ: { glyph: '∘', upright: true, wide: true },
  le: { glyph: '≤', upright: true, wide: true }, leq: { glyph: '≤', upright: true, wide: true },
  ge: { glyph: '≥', upright: true, wide: true }, geq: { glyph: '≥', upright: true, wide: true },
  neq: { glyph: '≠', upright: true, wide: true }, ne: { glyph: '≠', upright: true, wide: true },
  approx: { glyph: '≈', upright: true, wide: true }, sim: { glyph: '∼', upright: true, wide: true },
  equiv: { glyph: '≡', upright: true, wide: true }, propto: { glyph: '∝', upright: true, wide: true },
  in: { glyph: '∈', upright: true, wide: true }, notin: { glyph: '∉', upright: true, wide: true },
  subset: { glyph: '⊂', upright: true, wide: true }, subseteq: { glyph: '⊆', upright: true, wide: true },
  cup: { glyph: '∪', upright: true, wide: true }, cap: { glyph: '∩', upright: true, wide: true },
  to: { glyph: '→', upright: true, wide: true }, rightarrow: { glyph: '→', upright: true, wide: true },
  leftarrow: { glyph: '←', upright: true, wide: true }, leftrightarrow: { glyph: '↔', upright: true, wide: true },
  Rightarrow: { glyph: '⇒', upright: true, wide: true }, Leftarrow: { glyph: '⇐', upright: true, wide: true },
  mapsto: { glyph: '↦', upright: true, wide: true },
  nabla: { glyph: '∇', upright: true }, partial: { glyph: '∂', upright: true }, infty: { glyph: '∞', upright: true },
  forall: { glyph: '∀', upright: true }, exists: { glyph: '∃', upright: true },
  ell: { glyph: 'ℓ' }, top: { glyph: '⊤', upright: true }, bot: { glyph: '⊥', upright: true },
  langle: { glyph: '⟨', upright: true }, rangle: { glyph: '⟩', upright: true },
  vert: { glyph: '|', upright: true }, Vert: { glyph: '‖', upright: true },
  '|': { glyph: '‖', upright: true }, '{': { glyph: '{', upright: true }, '}': { glyph: '}', upright: true },
  '%': { glyph: '%', upright: true }, ',': { glyph: ' ', upright: true }, ';': { glyph: ' ', upright: true },
  quad: { glyph: '  ', upright: true },
}

const BIG_OPS: Record<string, string> = {
  sum: '∑', prod: '∏', int: '∫', bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁',
}

const OPERATOR_NAMES = new Set([
  'max', 'min', 'argmax', 'argmin', 'log', 'exp', 'sin', 'cos', 'tan', 'tanh', 'lim', 'sup', 'inf',
  'det', 'dim', 'Pr', 'softmax', 'sigmoid', 'ReLU', 'GELU', 'MLP', 'LN', 'sg', 'stopgrad',
])

const BLACKBOARD: Record<string, string> = {
  R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', E: '𝔼', P: 'ℙ', I: '𝕀', H: 'ℍ',
}

const CALLIGRAPHIC: Record<string, string> = {
  A: '𝒜', B: 'ℬ', C: '𝒞', D: '𝒟', E: 'ℰ', F: 'ℱ', G: '𝒢', H: 'ℋ', I: 'ℐ', J: '𝒥', K: '𝒦', L: 'ℒ', M: 'ℳ',
  N: '𝒩', O: '𝒪', P: '𝒫', Q: '𝒬', R: 'ℛ', S: '𝒮', T: '𝒯', U: '𝒰', V: '𝒱', W: '𝒲', X: '𝒳', Y: '𝒴', Z: '𝒵',
}

const ACCENT_MARKS: Record<string, string> = {
  hat: 'ˆ', tilde: '˜', bar: '¯', overline: '¯', vec: '→', dot: '˙', ddot: '¨', grave: '`', acute: '´',
}

type MathNode =
  | { kind: 'seq'; items: MathNode[] }
  | { kind: 'atom'; text: string; italic?: boolean; bold?: boolean; wide?: boolean; scale?: number }
  | { kind: 'script'; base: MathNode; sub?: MathNode; sup?: MathNode; limits?: boolean }
  | { kind: 'frac'; num: MathNode; den: MathNode }
  | { kind: 'sqrt'; body: MathNode }
  | { kind: 'accent'; mark: string; body: MathNode }

type ParseResult = { ok: true; node: MathNode } | { ok: false; error: string }

function readCodePoint(src: string, pos: number): { ch: string; next: number } {
  const cp = src.codePointAt(pos)!
  return { ch: String.fromCodePoint(cp), next: pos + (cp > 0xffff ? 2 : 1) }
}

function parseTex(raw: string): ParseResult {
  const src = normalizeUnicodeAccentsToTex(raw).trim()
  let pos = 0
  let failed: string | null = null
  const fail = (reason: string) => {
    if (!failed) failed = reason
    return null
  }

  const skipSpaces = () => {
    while (pos < src.length && /\s/.test(src[pos]!)) pos++
  }

  function readGroup(): MathNode | null {
    skipSpaces()
    if (pos >= src.length) return fail('unexpected end of group')
    if (src[pos] === '{') {
      pos++
      const items: MathNode[] = []
      while (pos < src.length && src[pos] !== '}') {
        const next = readScripted()
        if (failed) return null
        if (!next) break
        items.push(next)
        skipSpaces()
      }
      if (src[pos] !== '}') return fail('unbalanced braces')
      pos++
      return items.length === 1 ? items[0]! : { kind: 'seq', items }
    }
    if (src[pos] === '}') return fail('unmatched closing brace')
    return readAtom()
  }

  function readRawBraceText(): string | null {
    skipSpaces()
    if (pos >= src.length) { fail('missing argument'); return null }
    if (src[pos] !== '{') {
      const { ch, next } = readCodePoint(src, pos)
      pos = next
      return ch
    }
    pos++
    let depth = 1, out = ''
    while (pos < src.length && depth > 0) {
      const { ch, next } = readCodePoint(src, pos)
      pos = next
      if (ch === '{') { depth++; out += ch }
      else if (ch === '}') { depth--; if (depth > 0) out += ch }
      else out += ch
    }
    if (depth !== 0) { fail('unbalanced braces in text argument'); return null }
    return out
  }

  function readAtom(): MathNode | null {
    skipSpaces()
    if (pos >= src.length) return null
    if (src[pos] === '}') return null
    const { ch, next } = readCodePoint(src, pos)
    if (ch === '{') return readGroup()
    if (ch === '\\') {
      pos++
      if (pos >= src.length) return fail('trailing backslash')
      const { ch: nextCh, next: afterNext } = readCodePoint(src, pos)
      if (!/[A-Za-z]/.test(nextCh)) {
        pos = afterNext
        const sym = SYMBOLS[nextCh]
        return { kind: 'atom', text: sym ? sym.glyph : nextCh, italic: false }
      }
      const start = pos
      while (pos < src.length && /[A-Za-z]/.test(src[pos]!)) pos++
      const cmd = src.slice(start, pos)
      if (cmd === 'left' || cmd === 'right' || cmd === 'big' || cmd === 'Big' || cmd === 'displaystyle' || cmd === 'textstyle') {
        if (cmd === 'left' || cmd === 'right') {
          skipSpaces()
          if (src[pos] === '.') { pos++; return { kind: 'atom', text: '' } }
        }
        return readAtom() ?? fail(`incomplete delimiter after \\${cmd}`)
      }
      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const num = readGroup(), den = readGroup()
        if (!num || !den) return null
        return { kind: 'frac', num, den }
      }
      if (cmd === 'sqrt') {
        const body = readGroup()
        if (!body) return null
        return { kind: 'sqrt', body }
      }
      if (cmd === 'text' || cmd === 'mathrm' || cmd === 'operatorname' || cmd === 'mathsf' || cmd === 'texttt') {
        const txt = readRawBraceText()
        return txt === null ? null : { kind: 'atom', text: txt, italic: false }
      }
      if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm') {
        const txt = readRawBraceText()
        return txt === null ? null : { kind: 'atom', text: txt, italic: cmd !== 'mathbf', bold: true }
      }
      if (cmd === 'mathit') {
        const txt = readRawBraceText()
        return txt === null ? null : { kind: 'atom', text: txt, italic: true }
      }
      if (cmd === 'mathbb') {
        const txt = readRawBraceText()
        return txt === null ? null : { kind: 'atom', text: [...txt].map(c => BLACKBOARD[c] ?? c).join(''), italic: false }
      }
      if (cmd === 'mathcal') {
        const txt = readRawBraceText()
        return txt === null ? null : { kind: 'atom', text: [...txt].map(c => CALLIGRAPHIC[c] ?? c).join(''), italic: false }
      }
      if (cmd in ACCENT_MARKS) {
        const body = readGroup()
        return body ? { kind: 'accent', mark: ACCENT_MARKS[cmd]!, body } : null
      }
      if (cmd in BIG_OPS) {
        return { kind: 'atom', text: BIG_OPS[cmd]!, italic: false, scale: 1.32, wide: true }
      }
      if (OPERATOR_NAMES.has(cmd)) {
        return { kind: 'atom', text: cmd, italic: false, wide: true }
      }
      if (cmd in SYMBOLS) {
        const sym = SYMBOLS[cmd]!
        return { kind: 'atom', text: sym.glyph, italic: !sym.upright, wide: sym.wide }
      }
      return fail(`unsupported TeX command \\${cmd}`)
    }
    pos = next
    if (ch === '-') return { kind: 'atom', text: '−', italic: false, wide: true }
    if ('+=<>'.includes(ch)) return { kind: 'atom', text: ch, italic: false, wide: true }
    if (/[A-Za-z]/.test(ch)) return { kind: 'atom', text: ch, italic: true }
    if (ch === "'") return { kind: 'atom', text: '′', italic: false }
    return { kind: 'atom', text: ch, italic: false }
  }

  function readScripted(): MathNode | null {
    const base = readAtom()
    if (failed || !base) return null
    let sub: MathNode | undefined, sup: MathNode | undefined
    while (pos < src.length) {
      skipSpaces()
      if (src[pos] === '_') {
        pos++
        const nextSub = readGroup()
        if (!nextSub) return null
        sub = nextSub
      } else if (src[pos] === '^') {
        pos++
        const nextSup = readGroup()
        if (!nextSup) return null
        sup = nextSup
      } else break
    }
    if (!sub && !sup) return base
    const limits = base.kind === 'atom' && Object.values(BIG_OPS).includes(base.text)
    return { kind: 'script', base, sub, sup, limits }
  }

  const items: MathNode[] = []
  while (pos < src.length) {
    skipSpaces()
    if (pos >= src.length) break
    if (src[pos] === '}') return { ok: false, error: 'unmatched closing brace' }
    const item = readScripted()
    if (failed) return { ok: false, error: failed }
    if (!item) return { ok: false, error: 'unexpected token' }
    items.push(item)
  }
  if (!items.length) return { ok: false, error: 'empty math expression' }
  return { ok: true, node: items.length === 1 ? items[0]! : { kind: 'seq', items } }
}

const MATH_FAMILY = fontStack('Noto Serif SC')

function layoutMathNode(
  node: MathNode,
  size: number,
  color: string,
  minScriptSize: number,
  boldBase = false,
): MathBox {
  const wrap = (x: number, y: number, children: SvgElement[]): SvgElement => ({
    tag: 'g',
    attrs: x || y ? { transform: `translate(${round2(x)} ${round2(y)})` } : {},
    children,
  })
  const shiftBox = (box: MathBox, dx: number, dy: number): SvgElement[] =>
    dx === 0 && dy === 0 ? box.elements : [wrap(dx, dy, box.elements)]

  switch (node.kind) {
    case 'seq': {
      const boxes = node.items.map(item => layoutMathNode(item, size, color, minScriptSize, boldBase))
      let cursor = 0, ascent = size * 0.72, descent = size * 0.22
      const elements: SvgElement[] = []
      for (const box of boxes) {
        if (box.width <= 0 && !box.elements.length) continue
        elements.push(...shiftBox(box, cursor, 0))
        cursor += box.width
        ascent = Math.max(ascent, box.ascent)
        descent = Math.max(descent, box.descent)
      }
      return { width: cursor, ascent, descent, elements }
    }
    case 'atom': {
      if (!node.text) return { width: 0, ascent: size * 0.7, descent: size * 0.2, elements: [] }
      const s = size * (node.scale ?? 1)
      const bold = Boolean(node.bold || boldBase)
      const italic = Boolean(node.italic)
      const pad = node.wide ? size * 0.14 : 0
      const metrics = measureTextEvidence(node.text, { family: 'Noto Serif SC', size: s, bold, italic }, MATH_FAMILY)
      const textEl: SvgElement = {
        tag: 'text',
        attrs: {
          x: round2(pad),
          y: 0,
          'font-family': MATH_FAMILY,
          'font-size': round2(s),
          'font-weight': bold ? 700 : 400,
          'font-style': italic ? 'italic' : 'normal',
          fill: color,
          'text-anchor': 'start',
        },
        children: [node.text],
      }
      return {
        width: metrics.width + pad * 2,
        ascent: Math.max(metrics.ascent, s * 0.72),
        descent: Math.max(metrics.descent, s * 0.22),
        elements: [textEl],
      }
    }
    case 'script': {
      const base = layoutMathNode(node.base, size, color, minScriptSize, boldBase)
      const scriptSize = Math.max(minScriptSize, size * 0.68)
      const subBox = node.sub ? layoutMathNode(node.sub, scriptSize, color, minScriptSize, boldBase) : null
      const supBox = node.sup ? layoutMathNode(node.sup, scriptSize, color, minScriptSize, boldBase) : null
      const elements: SvgElement[] = [...base.elements]
      if (node.limits && (subBox || supBox)) {
        const w = Math.max(base.width, subBox?.width ?? 0, supBox?.width ?? 0)
        const baseDx = (w - base.width) / 2
        const out: SvgElement[] = [...shiftBox(base, baseDx, 0)]
        let ascent = base.ascent, descent = base.descent
        if (supBox) {
          const supY = -(base.ascent + supBox.descent + size * 0.08)
          out.push(...shiftBox(supBox, (w - supBox.width) / 2, supY))
          ascent = Math.max(ascent, -supY + supBox.ascent)
        }
        if (subBox) {
          const subY = base.descent + subBox.ascent + size * 0.08
          out.push(...shiftBox(subBox, (w - subBox.width) / 2, subY))
          descent = Math.max(descent, subY + subBox.descent)
        }
        return { width: w, ascent, descent, elements: out }
      }
      const xStart = base.width + size * 0.04
      let scriptW = 0, ascent = base.ascent, descent = base.descent
      if (supBox) {
        const supY = -size * 0.36
        elements.push(...shiftBox(supBox, xStart, supY))
        scriptW = Math.max(scriptW, supBox.width)
        ascent = Math.max(ascent, -supY + supBox.ascent)
      }
      if (subBox) {
        const subY = size * 0.24
        elements.push(...shiftBox(subBox, xStart, subY))
        scriptW = Math.max(scriptW, subBox.width)
        descent = Math.max(descent, subY + subBox.descent)
      }
      return { width: xStart + scriptW, ascent, descent, elements }
    }
    case 'frac': {
      const innerSize = Math.max(minScriptSize, size * 0.78)
      const num = layoutMathNode(node.num, innerSize, color, minScriptSize, boldBase)
      const den = layoutMathNode(node.den, innerSize, color, minScriptSize, boldBase)
      const padX = size * 0.14
      const barW = Math.max(num.width, den.width) + padX * 2
      const barY = -size * 0.28
      const gap = Math.max(1.4, size * 0.1)
      const numY = barY - gap - num.descent
      const denY = barY + gap + den.ascent
      const rule: SvgElement = {
        tag: 'line',
        attrs: {
          x1: round2(padX * 0.4),
          y1: round2(barY),
          x2: round2(barW - padX * 0.4),
          y2: round2(barY),
          stroke: color,
          'stroke-width': round2(Math.max(0.7, size * 0.06)),
        },
      }
      return {
        width: barW + size * 0.08,
        ascent: Math.max(size * 0.75, -numY + num.ascent),
        descent: Math.max(size * 0.25, denY + den.descent),
        elements: [
          ...shiftBox(num, (barW - num.width) / 2, numY),
          rule,
          ...shiftBox(den, (barW - den.width) / 2, denY),
        ],
      }
    }
    case 'sqrt': {
      const body = layoutMathNode(node.body, size, color, minScriptSize, boldBase)
      const hookW = size * 0.48
      const topY = -(body.ascent + size * 0.14)
      const botY = body.descent * 0.6
      const midY = (topY + botY) * 0.45
      const strokeW = Math.max(0.75, size * 0.06)
      const radical: SvgElement = {
        tag: 'path',
        attrs: {
          d: `M${round2(size * 0.04)} ${round2(midY)} L${round2(hookW * 0.42)} ${round2(botY)} L${round2(hookW * 0.88)} ${round2(topY)} H${round2(hookW + body.width + size * 0.1)}`,
          fill: 'none',
          stroke: color,
          'stroke-width': round2(strokeW),
          'stroke-linejoin': 'round',
        },
      }
      return {
        width: hookW + body.width + size * 0.14,
        ascent: -topY + strokeW,
        descent: Math.max(body.descent, botY),
        elements: [radical, ...shiftBox(body, hookW, 0)],
      }
    }
    case 'accent': {
      const body = layoutMathNode(node.body, size, color, minScriptSize, boldBase)
      const markSize = Math.max(minScriptSize, size * 0.76)
      const markY = -(body.ascent + size * 0.04)
      const markEl: SvgElement = {
        tag: 'text',
        attrs: {
          x: round2(body.width / 2),
          y: round2(markY + markSize * 0.35),
          'font-family': MATH_FAMILY,
          'font-size': round2(markSize),
          fill: color,
          'text-anchor': 'middle',
        },
        children: [node.mark],
      }
      return {
        width: body.width,
        ascent: body.ascent + size * 0.28,
        descent: body.descent,
        elements: [...body.elements, markEl],
      }
    }
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export interface TypesetMathBox extends MathBox {
  fallback?: boolean
  error?: string
}

/** Typeset a single TeX expression into an SVG group positioned at baseline y = 0, x = 0. */
export function typesetMathExpression(
  tex: string,
  fontSize: number,
  color: string,
  options: { display?: boolean; bold?: boolean; minScriptSize?: number } = {},
): TypesetMathBox {
  if (externalEngine) {
    const ext = externalEngine.typeset(tex, fontSize, color, Boolean(options.display))
    if (ext) return ext
  }
  const minScriptSize = options.minScriptSize ?? Math.max(5, fontSize * 0.55)
  const parsed = parseTex(tex)
  if (!parsed.ok) {
    // Preserve raw `$...$` source verbatim on unsupported or malformed TeX so auditors catch `unrendered_markup`.
    const raw = `$${tex}$`
    const m = measureTextEvidence(raw, { family: 'Noto Serif SC', size: fontSize, bold: Boolean(options.bold) }, MATH_FAMILY)
    const fallbackText: SvgElement = {
      tag: 'text',
      attrs: {
        x: 0,
        y: 0,
        'font-family': MATH_FAMILY,
        'font-size': round2(fontSize),
        'font-weight': options.bold ? 700 : 400,
        fill: color,
        'text-anchor': 'start',
        'data-math-error': parsed.error,
      },
      children: [raw],
    }
    return { width: m.width, ascent: Math.max(m.ascent, fontSize * 0.72), descent: Math.max(m.descent, fontSize * 0.22), elements: [fallbackText], fallback: true, error: parsed.error }
  }
  const box = layoutMathNode(parsed.node, fontSize, color, minScriptSize, Boolean(options.bold))
  const group: SvgElement = {
    tag: 'g',
    attrs: {
      class: 'ff-math',
      'data-math-tex': tex,
      'data-math-font-px': round2(fontSize),
      'aria-label': tex,
    },
    children: box.elements,
  }
  return { width: box.width, ascent: box.ascent, descent: box.descent, elements: [group] }
}

/** Measure a single line that may contain inline `$...$` TeX formulas. */
export function measureRichMathLine(line: string, style: TextStyle): { width: number; ascent: number; descent: number } {
  const size = style.size ?? 16
  const segments = splitInlineMath(line)
  let width = 0, ascent = size * 0.8, descent = size * 0.2
  for (const seg of segments) {
    if (seg.kind === 'text') {
      const m = measureTextEvidence(seg.value, style)
      width += m.width
      ascent = Math.max(ascent, m.ascent)
      descent = Math.max(descent, m.descent)
    } else {
      const box = typesetMathExpression(seg.tex, size, style.color ?? '#243247', { bold: style.bold })
      width += box.width
      ascent = Math.max(ascent, box.ascent)
      descent = Math.max(descent, box.descent)
    }
  }
  return { width, ascent, descent }
}

/** Render a single line containing plain text and inline `$...$` TeX formulas at `(anchorX, baselineY)`. */
export function renderRichMathLine(
  line: string,
  anchorX: number,
  baselineY: number,
  style: TextStyle,
  attrs: Record<string, string | number>,
): SvgElement {
  const size = style.size ?? 16
  const color = String(attrs.fill ?? style.color ?? '#243247')
  const align = style.align ?? 'center'
  // Keep data-text-* diagnostics once on the outer math-line group so pure-math nodes are checked too.
  const diagnosticAttrs: Record<string, string | number> = {}
  const textRunAttrs: Record<string, string | number> = {}
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-text-')) diagnosticAttrs[k] = v
    else textRunAttrs[k] = v
  }
  const segments = splitInlineMath(line)
  const parts: Array<{ width: number; el: SvgElement }> = []
  let totalW = 0
  for (const seg of segments) {
    if (seg.kind === 'text') {
      const m = measureTextEvidence(seg.value, style)
      const textEl: SvgElement = {
        tag: 'text',
        attrs: {
          ...textRunAttrs,
          x: round2(totalW),
          y: 0,
          'text-anchor': 'start',
          'xml:space': 'preserve',
        },
        children: [seg.value],
      }
      parts.push({ width: m.width, el: textEl })
      totalW += m.width
    } else {
      const box = typesetMathExpression(seg.tex, size, color, { bold: style.bold })
      const positioned: SvgElement = {
        tag: 'g',
        attrs: totalW ? { transform: `translate(${round2(totalW)} 0)` } : {},
        children: box.elements,
      }
      parts.push({ width: box.width, el: positioned })
      totalW += box.width
    }
  }
  const startX = align === 'center' ? anchorX - totalW / 2 : align === 'right' ? anchorX - totalW : anchorX
  const field = attrs['data-edit-field']
  return {
    tag: 'g',
    attrs: {
      class: 'ff-math-line',
      transform: `translate(${round2(startX)} ${round2(baselineY)})`,
      ...(field !== undefined ? { 'data-edit-field': field } : {}),
      ...diagnosticAttrs,
    },
    children: parts.map(p => p.el),
  }
}
