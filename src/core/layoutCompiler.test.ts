import { describe, expect, it } from 'vitest'
import { compileLayoutSpec, PX_PER_MM } from './layoutCompiler.ts'
import { layoutSpecSchema } from './layoutSpecContract.ts'
import { createBlank, parseDocument, type FigureDocument } from './model.ts'
import { routeFigure } from './routing.ts'
import { checkFigureText } from './figureTextCheck.ts'
import { checkPublication } from './publication.ts'
import { auditFigureSvg } from './svgAudit.ts'

const moduleNode = (id: string, label = id) => ({ kind: 'module', id, label })
const row = (...children: unknown[]) => ({ kind: 'row', id: 'root', children })
const meta = { title: 'Method' }
function verify(doc: FigureDocument) {
  expect(parseDocument(doc)).toEqual(doc)
  for (const [i, a] of doc.nodes.entries()) {
    expect(a.x + a.width).toBeLessThanOrEqual(doc.canvas.width)
    expect(a.y + a.height).toBeLessThanOrEqual(doc.canvas.height)
    for (const b of doc.nodes.slice(i + 1)) {
      expect(
        a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
        `${a.id} overlaps ${b.id}`,
      ).toBe(true)
    }
  }
  const routes = routeFigure(doc)
  expect(routes.size).toBe(doc.edges.length)
  for (const [id, route] of routes) expect(route.status, id + ' ' + route.reason).toBe('clear')
  expect(checkFigureText(doc).issues).toEqual([])
  const report = checkPublication(doc, doc.publication!)
  expect(report.issues.filter((i) => i.reason === 'text')).toEqual([])
}

describe('LayoutSpec contract', () => {
  it.each(['x', 'y', 'width', 'height', 'cx', 'cy', 'points'])('rejects %s with an exact field path', (key) => {
    const input = { meta, root: row({ ...moduleNode('a'), [key]: 10 }) }
    const result = layoutSpecSchema.safeParse(input)
    expect(result.error?.issues[0]).toMatchObject({
      path: ['root', 'children', 0, key],
      message: expect.stringContaining('无坐标'),
    })
    expect(() => compileLayoutSpec(input)).toThrow(/禁止写入/)
  })
  it('rejects direct and indirect coordinates, unknown fields and missing endpoints', () => {
    const root = row(moduleNode('a'))
    expect(() => compileLayoutSpec({ meta, root: { ...root, width: 1 } })).toThrow(/无坐标/)
    expect(() => compileLayoutSpec({ meta, root, styles: { a: { x: 1 } } })).toThrow(/无坐标/)
    expect(() => compileLayoutSpec({ meta, root, components: { a: { node: { ...root, y: 1 } } } })).toThrow(/无坐标/)
    expect(() => compileLayoutSpec({ meta, root: { ...root, extra: true } })).toThrow(/extra/)
    expect(() => compileLayoutSpec({ meta, root, edges: [{ from: 'a', to: 'b' }] })).toThrow(/有效对象/)
  })
})

describe('layout compiler', () => {
  it('produces a native, routable encoder-decoder with aligned stage headings', () => {
    const root = row(
      { kind: 'io', id: 'input', label: 'Input', dashed: true },
      {
        kind: 'panel',
        id: 'encoder',
        title: 'Encoder',
        children: [
          { kind: 'tensor', id: 'tokens', label: 'Tokens' },
          {
            kind: 'stack',
            id: 'layers',
            repeat: '×6',
            children: [moduleNode('attn', 'Attention'), { kind: 'op', id: 'add', symbol: '⊕' }, moduleNode('ffn', 'FFN')],
          },
        ],
      },
      { kind: 'trapezoid', id: 'proj', label: 'Project', dir: 'compress' },
      {
        kind: 'panel',
        id: 'decoder',
        title: 'Decoder',
        frame: 'tinted',
        children: [
          {
            kind: 'col',
            id: 'hidden',
            children: [moduleNode('decode', 'Decode'), { kind: 'equation', id: 'prob', lines: ['p = σ(z)'] }],
          },
        ],
      },
      { kind: 'io', id: 'output', label: 'Output' },
    )
    const edges = [
      { from: 'input', to: 'tokens' },
      { from: 'tokens', to: 'attn' },
      { from: 'attn', to: 'add', kind: 'residual' },
      { from: 'add', to: 'ffn' },
      { from: 'ffn', to: 'proj', kind: 'control' },
      { from: 'proj', to: 'decode', kind: 'cond', bidirectional: true },
      { from: 'decode', to: 'prob', kind: 'loss' },
      { from: 'prob', to: 'output', kind: 'dashed' },
    ]
    const { document: doc, warnings } = compileLayoutSpec({ meta, root, edges })
    expect(doc.publication?.widthMm).toBe(174)
    expect(doc.containers.map((c) => c.id)).toEqual(['stage', 'encoder', 'layers', 'decoder'])
    expect(doc.containers[2].title).toContain('×6')
    expect(doc.containers[1].y).toBe(doc.containers[3].y)
    expect(doc.nodes.find((n) => n.id === 'proj')?.kind).toBe('projection')
    expect(doc.edges[5].appearance).toMatchObject({ startArrow: 'filled', dash: [8, 4, 2, 4] })
    expect(doc.edges[6].appearance?.stroke).toBeDefined()
    verify(doc)
    expect(warnings).toEqual([])
  })
  it('expands classes, nested templates and local edges without modifying the input', () => {
    const input = {
      meta,
      styles: { a: { role: 'memory' }, b: { role: 'tokens' }, wire: { kind: 'dashed' } },
      components: {
        card: { params: ['title'], node: { ...moduleNode('card', '{{title}}'), class: ['a', 'b'] } },
        block: {
          params: { name: null, n: 3 },
          node: {
            kind: 'col',
            id: 'pair',
            children: [
              { id: 'first', use: 'card', with: { title: '{{name}} ×{{n}}' } },
              { ...moduleNode('last'), class: 'a', role: 'positive' },
            ],
          },
          edges: [{ id: 'wire', from: 'first', to: 'last', class: 'wire' }],
        },
      },
      root: row(
        { id: 'a', use: 'block', with: { name: 'Q' } },
        { id: 'b', use: 'block', with: { name: 'V', n: 2 } },
        moduleNode('a__first'),
      ),
      edges: [{ from: 'a.last', to: 'b.first' }],
    }
    const original = structuredClone(input)
    const { document: doc, idMap } = compileLayoutSpec(input)
    expect(input).toEqual(original)
    expect(idMap['a.first']).toBe('a__first')
    expect(idMap.a__first).not.toBe(idMap['a.first'])
    expect(doc.nodes[0]).toMatchObject({ label: 'Q ×3', visual: { role: 'tokens' } })
    expect(doc.nodes[1].visual?.role).toBe('positive')
    expect(doc.nodes[2].label).toBe('V ×2')
    expect(doc.edges[0]).toMatchObject({ id: 'a__wire', source: 'a__first', target: 'a__last', appearance: { dash: [5, 4] } })
    expect(doc.edges[2]).toMatchObject({ source: 'a__last', target: 'b__first' })
    verify(doc)
  })
  it('reports recursive templates, excessive nesting and missing arguments', () => {
    const use = (n: number) => ({ id: 'item', use: 'c' + n })
    const root = row(use(1))
    expect(() => compileLayoutSpec({ meta, root, components: { c1: { node: use(2) }, c2: { node: use(1) } } })).toThrow(
      /循环引用/,
    )
    const components = Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['c' + (i + 1), { node: use(i + 2) }]))
    expect(() => compileLayoutSpec({ meta, root, components })).toThrow(/8 层/)
    expect(() => compileLayoutSpec({ meta, root, components: { c1: { params: ['x'], node: moduleNode('a') } } })).toThrow(
      /缺少参数/,
    )
  })
  it('transposes explicit sides with rows and preserves grids with missing cells', () => {
    const edges = [{ from: 'a', to: 'b', fromSide: 'right', toSide: 'left' }]
    const root = row(moduleNode('a'), moduleNode('b'))
    const tb = { ...meta, direction: 'TB' }
    const { document: doc } = compileLayoutSpec({ meta: tb, root, edges })
    expect(doc.nodes[1].y).toBeGreaterThan(doc.nodes[0].y)
    expect(doc.edges[0]).toMatchObject({ sourcePort: 'bottom', targetPort: 'top' })
    verify(doc)
    const grid = { kind: 'grid', id: 'g', columns: 3, children: ['a', 'b', 'c', 'd'].map((s) => moduleNode(s)) }
    const { nodes } = compileLayoutSpec({ meta: tb, root: grid }).document
    expect(nodes[0].x).toBe(nodes[2].x)
    expect(nodes[0].y).toBe(nodes[3].y)
    expect(nodes[0].x).toBeLessThan(nodes[3].x)
  })
  it('reflows a single column without reducing printed type below the floor', () => {
    const root = row(
      ...['Query projection', 'Key projection', 'Value projection', 'Output projection'].map((s, i) => moduleNode('n' + i, s)),
    )
    const { document: doc, print } = compileLayoutSpec({ meta: { ...meta, targetWidthMm: 84, minFontPt: 8 }, root })
    expect(print.budgetPx).toBe(84 * PX_PER_MM)
    expect(print.reflow.level).toBeGreaterThan(1)
    expect(print.effectiveMinPt).toBeGreaterThanOrEqual(8)
    expect(doc.canvas.width).toBeLessThanOrEqual(print.budgetPx)
    expect(doc.publication).toMatchObject({ widthMm: 84, minFontPt: 8 })
    verify(doc)
  })
  it('keeps fixed size edge labels readable and preserves base styling', () => {
    const baseDocument = createBlank()
    baseDocument.style.seed = 42
    const root = row(
      { kind: 'code', id: 'a', lines: ['x = f(z)'] },
      { kind: 'note', id: 'b', label: 'Result', items: ['valid'] },
    )
    const edges = [{ from: 'a', to: 'b', label: 'ok' }]
    const { document: doc } = compileLayoutSpec({ meta: { ...meta, minFontPt: 9 }, root, edges }, { baseDocument })
    expect(doc.style.seed).toBe(42)
    expect(baseDocument.nodes).toHaveLength(0)
    verify(doc)
  })
  it('flattens logical groups and balances cards with similar heights', () => {
    let nested: unknown = moduleNode('inner')
    for (let i = 0; i < 25; i++) nested = { id: 'group' + i, kind: 'col', frame: 'none', children: [nested] }
    const root = row(moduleNode('a'), moduleNode('b', 'line 1\nline 2'), nested)
    const { document: doc } = compileLayoutSpec({ meta: { ...meta, themeId: 'theme-paper-warm' }, root })
    expect(doc.style.paperTheme?.variant).toBe('warm')
    expect(doc.containers).toHaveLength(1)
    expect(doc.nodes[0].height).toBe(doc.nodes[1].height)
    expect(doc.nodes[0].y).toBe(doc.nodes[1].y)
    verify(doc)
  })
  it('breaks a row only at the last step and keeps descriptions readable', () => {
    const root = row(...Array.from({ length: 7 }, (_, i) => ({ ...moduleNode('n' + i), sublabel: 'Hidden states' })))
    const { document: doc, print, warnings } = compileLayoutSpec({ meta: { ...meta, targetWidthMm: 84 }, root })
    expect(print.reflow.level).toBe(5)
    expect(warnings.join('')).toContain('折为')
    expect(doc.nodes[6].y).toBeGreaterThan(doc.nodes[0].y)
    verify(doc)
  })
  it('reserves post-scale gap for labeled edges without label collisions and syncs effectiveMinPt with SVG publication audit', () => {
    const labeled = compileLayoutSpec({
      meta: { ...meta, minFontPt: 10 },
      root: row(moduleNode('a', 'Input'), moduleNode('b', 'Output')),
      edges: [{ from: 'a', to: 'b', label: 'ok' }],
    })
    const labeledAudit = auditFigureSvg(labeled.document, { publication: labeled.document.publication })
    expect(labeledAudit.metrics.labelCollisions).toBe(0)
    expect(labeledAudit.passedHard).toBe(true)

    const mathCompiled = compileLayoutSpec({
      meta,
      root: row(moduleNode('m', '$x_i$')),
    })
    const pub = checkPublication(mathCompiled.document, mathCompiled.document.publication!)
    expect(mathCompiled.print.effectiveMinPt).toBeCloseTo(pub.minFontPt!, 4)
    if (pub.smallText > 0) {
      expect(mathCompiled.warnings.some((w) => w.includes('small_font'))).toBe(true)
    }
  })
})
