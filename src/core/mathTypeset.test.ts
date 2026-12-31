import { describe, expect, it } from 'vitest'
import {
  containsInlineMath,
  measureRichMathLine,
  normalizeUnicodeAccentsToTex,
  registerMathEngine,
  splitInlineMath,
  typesetMathExpression,
} from './mathTypeset'
import { createBlank, parseDocument } from './model'
import { exportSvg } from './svg'
import { checkFigureText } from './figureTextCheck'
import { auditFigureSvg } from './svgAudit'

describe('native TeX inline math typesetting', () => {
  it('splits inline and display TeX while keeping currency amounts and escaped dollars as plain text', () => {
    expect(splitInlineMath('Loss $\\mathcal{L}_{\\text{CE}}$ + $x_i^2$')).toEqual([
      { kind: 'text', value: 'Loss ' },
      { kind: 'math', tex: '\\mathcal{L}_{\\text{CE}}' },
      { kind: 'text', value: ' + ' },
      { kind: 'math', tex: 'x_i^2' },
    ])
    expect(containsInlineMath('Costs $5 vs $10 per GPU')).toBe(false)
    expect(splitInlineMath('Price \\$12 and $\\alpha$')).toEqual([
      { kind: 'text', value: 'Price $12 and ' },
      { kind: 'math', tex: '\\alpha' },
    ])
  })

  it('rewrites Unicode combining accents into TeX accents before typesetting', () => {
    expect(normalizeUnicodeAccentsToTex('v\u20D7 + x\u0302')).toBe('\\vec{v} + \\hat{x}')
  })

  it('typesets fractions, square roots, stacked scripts, big operators, and special math alphabets', () => {
    const frac = typesetMathExpression('\\frac{Q K^\\top}{\\sqrt{d_k}}', 14, '#202020')
    expect(frac.width).toBeGreaterThan(20)
    expect(frac.ascent).toBeGreaterThan(10)
    expect(frac.descent).toBeGreaterThan(4)
    const serialized = JSON.stringify(frac.elements)
    expect(serialized).toContain('data-math-tex')
    expect(serialized).toContain('"tag":"line"')
    expect(serialized).toContain('"tag":"path"')
    expect(serialized).toContain('⊤')

    const sum = typesetMathExpression('\\sum_{i=1}^{N} \\alpha_i \\in \\mathbb{R}^{d}', 14, '#202020')
    const sumJson = JSON.stringify(sum.elements)
    expect(sumJson).toContain('∑')
    expect(sumJson).toContain('α')
    expect(sumJson).toContain('∈')
    expect(sumJson).toContain('ℝ')
  })

  it('renders inline TeX in node labels and edge labels into SVG while preserving code nodes verbatim', () => {
    const doc = createBlank()
    doc.nodes = [
      { id: 'enc', parentId: 'stage', kind: 'module', label: 'Encoder $f_\\theta(x)$', description: 'Maps to $\\mathbb{R}^{d}$', x: 100, y: 200, width: 180, height: 74 },
      { id: 'code', parentId: 'stage', kind: 'module', label: 'cmd $HOME/bin', textRole: 'code', x: 420, y: 200, width: 160, height: 60 },
    ]
    doc.edges = [{ id: 'e1', source: 'enc', target: 'code', sourcePort: 'right', targetPort: 'left', label: '$\\nabla_\\theta \\mathcal{L}$' }]
    parseDocument(doc)
    const svg = exportSvg(doc)
    expect(svg).toContain('class="ff-math"')
    expect(svg).toContain('data-math-tex="f_\\theta(x)"')
    expect(svg).toContain('data-math-tex="\\mathbb{R}^{d}"')
    expect(svg).toContain('data-math-tex="\\nabla_\\theta \\mathcal{L}"')
    expect(svg).toContain('cmd $HOME/bin')
  })

  it('supports plugging in an external math engine and cleanly restores default typesetting', () => {
    try {
      registerMathEngine({
        typeset: (tex, size) => ({
          width: size * 3,
          ascent: size,
          descent: size * 0.25,
          elements: [{ tag: 'g', attrs: { 'data-external-math': tex }, children: [] }],
        }),
      })
      const box = typesetMathExpression('x^2', 12, '#000')
      expect(box.width).toBe(36)
      expect(JSON.stringify(box.elements)).toContain('data-external-math')
      expect(measureRichMathLine('$x^2$', { size: 12 }).width).toBe(36)
    } finally {
      registerMathEngine(null)
    }
  })

  it('preserves diagnostics on pure-math overflow, flags unsupported/unbalanced TeX, keeps code literal, handles astral Unicode, and spaces multiline fractions', () => {
    const overflowDoc = createBlank()
    overflowDoc.nodes = [
      { id: 'tiny', parentId: 'stage', kind: 'rectangle', label: '$' + 'X'.repeat(25) + '$', x: 100, y: 200, width: 40, height: 40 },
    ]
    parseDocument(overflowDoc)
    const textCheck = checkFigureText(overflowDoc)
    expect(textCheck.checkedFields).toBeGreaterThanOrEqual(1)
    expect(textCheck.issues.length).toBeGreaterThanOrEqual(1)
    const overflowAudit = auditFigureSvg(overflowDoc)
    expect(overflowAudit.passedHard).toBe(false)
    expect(overflowAudit.metrics.textOverflows).toBeGreaterThanOrEqual(1)

    for (const bad of ['$\\binom{n}{k}$', '$x} + y$', '$\\begin{matrix}a&b\\end{matrix}$']) {
      const badDoc = createBlank()
      badDoc.nodes = [{ id: 'bad', parentId: 'stage', kind: 'module', label: bad, x: 100, y: 200, width: 240, height: 60 }]
      parseDocument(badDoc)
      const svg = exportSvg(badDoc)
      expect(svg).not.toContain('class="ff-math"')
      const audit = auditFigureSvg(badDoc)
      expect(audit.issues.some(i => i.code === 'unrendered_markup')).toBe(true)
    }

    const literalCodeDoc = createBlank()
    literalCodeDoc.nodes = [
      { id: 'c', parentId: 'stage', kind: 'module', label: 'echo $$HOME$$', textRole: 'code', x: 100, y: 200, width: 180, height: 60 },
      { id: 'u', parentId: 'stage', kind: 'module', label: '$𝒜+𝔹$', x: 340, y: 200, width: 140, height: 60 },
      { id: 'ml', parentId: 'stage', kind: 'rectangle', label: '$\\frac{a}{b}$\n$\\frac{c}{d}$', x: 520, y: 180, width: 140, height: 110, textStyle: { size: 19 } },
    ]
    parseDocument(literalCodeDoc)
    const svg = exportSvg(literalCodeDoc)
    expect(svg).toContain('echo $$HOME$$')
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(svg)).toBe(false)
    expect(svg).toContain('𝒜')
    expect(svg).toContain('𝔹')
    const fracYs = [...svg.matchAll(/class="ff-math-line" transform="translate\([^ ]+ ([^)]+)\)"[^>]*><g><g class="ff-math" data-math-tex="\\frac/g)].map(m => Number(m[1]))
    expect(fracYs.length).toBe(2)
    expect(fracYs[1]! - fracYs[0]!).toBeGreaterThan(34)
  })
})
