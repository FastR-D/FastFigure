import {
  layoutSpecSchema,
  type LayoutSpec,
  type LayoutSpecContainer,
  type LayoutSpecEdge,
  type LayoutSpecLeaf,
  type LayoutSpecNode,
} from './layoutSpecContract.ts'
import {
  createBlank,
  nodeSizeLimits,
  parseDocument,
  type FigureContainer,
  type FigureDocument,
  type FigureEdge,
  type FigureNode,
  type Port,
} from './model.ts'
import { defaultPublicationSettings, type PublicationSettings } from './publicationContract.ts'
import { checkPublication } from './publication.ts'
import { auditFigureSvg } from './svgAudit.ts'
import { containsInlineMath, measureRichMathLine } from './mathTypeset.ts'
import { defaultFigureStyle, paperColors, paperTextStyle, visualRoles } from './paperStyle.ts'
import { figureThemes, paperThemes } from './figureThemes.ts'
import { applyStyleAsset } from './styleAsset.ts'
import { layoutWrappedText, estimatedTextWidth } from './typography.ts'
import { measureTextEvidence } from './textGeometry.ts'
import { routeFigure } from './routing.ts'
import { scaleSubtree } from './scaling.ts'
import { maxCanvasSize, minCanvasSize } from './canvasContract.ts'

export const PX_PER_MM = 6.5
const PT_PER_MM = 72 / 25.4
export interface PrintScaleSummary {
  targetWidthMm: number
  widthMm: number
  minFontPt: number
  budgetPx: number
  contentWidthMm: number
  tokensPt: { title: number; label: number; sublabel: number; small: number }
  reflow: { level: number; wrapScale: number; gapScale: number }
  printScale: number
  effectiveMinPt: number
}
export interface CompileLayoutResult {
  document: FigureDocument
  print: PrintScaleSummary
  warnings: string[]
  idMap: Record<string, string>
}

function interpolate(value: unknown, args: Record<string, unknown>, path: string): unknown {
  if (typeof value === 'string') {
    return value.replace(/{{\s*([^{}\s]+)\s*}}/g, (_, key: string) => {
      if (!Object.hasOwn(args, key)) throw new Error(`${path} 未声明参数 ${key}`)
      return String(args[key])
    })
  }
  if (Array.isArray(value)) return value.map((v, i) => interpolate(v, args, `${path}[${i}]`))
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolate(v, args, `${path}.${k}`)]))
  return value
}

export function expandLayoutSpec(spec: LayoutSpec): LayoutSpec {
  const edges: LayoutSpecEdge[] = []
  const ids = new Set<string>()
  let count = 0
  function styled<T extends LayoutSpecNode | LayoutSpecEdge>(item: T): T {
    const { class: names, ...explicit } = item
    const forbidden = 'from' in item ? ['id', 'from', 'to', 'class'] : ['id', 'kind', 'children', 'use', 'with', 'class']
    let defaults = {}
    for (const key of typeof names === 'string' ? [names] : (names ?? [])) {
      if (!spec.styles || !Object.hasOwn(spec.styles, key)) throw new Error(`${item.id ?? 'edges'}.class 未知样式 ${key}`)
      const style = spec.styles[key]
      for (const field of forbidden) if (Object.hasOwn(style, field)) throw new Error(`styles.${key} 禁止设置 ${field}`)
      defaults = { ...defaults, ...style }
    }
    return { ...defaults, ...explicit } as T
  }
  function expand(node: LayoutSpecNode, prefix: string, chain: string[]): LayoutSpecNode {
    if (++count > 4096) throw new Error('LayoutSpec 组件展开过大')
    const id = prefix + node.id
    if ('use' in node) {
      const key = node.use
      if (chain.includes(key)) throw new Error(`组件循环引用：${[...chain, key].join(' → ')}`)
      if (chain.length >= 8) throw new Error(`${id} 组件嵌套最多 8 层`)
      if (!spec.components || !Object.hasOwn(spec.components, key)) throw new Error(`${id}.use 未知组件 ${key}`)
      const def = spec.components[key]
      const defaults = Array.isArray(def.params) ? Object.fromEntries(def.params.map((k) => [k, null])) : (def.params ?? {})
      const args = { ...defaults, ...node.with }
      for (const [k, v] of Object.entries(args)) {
        if (!Object.hasOwn(defaults, k)) throw new Error(`${id}.with 未声明参数 ${k}`)
        if (v == null) throw new Error(`${id}.with 缺少参数 ${k}`)
      }
      const template = interpolate(def.node, args, `components.${key}.node`) as LayoutSpecNode
      const local = (ref: string) => (ref === template.id ? id : id + '.' + ref)
      for (const e of def.edges ?? []) {
        const edge = styled(interpolate(e, args, `components.${key}.edges`) as LayoutSpecEdge)
        edges.push({ ...edge, id: edge.id && id + '.' + edge.id, from: local(edge.from), to: local(edge.to) })
        if (edges.length > 120) throw new Error('展开后连线最多 120 条')
      }
      const result = expand({ ...template, id }, '', [...chain, key])
      const overrides = Object.fromEntries(Object.entries(styled(node)).filter(([k]) => !['use', 'with', 'id'].includes(k)))
      return { ...result, ...overrides }
    }
    if (ids.has(id)) throw new Error(`重复的布局 ID：${id}`)
    ids.add(id)
    const result = styled(node)
    if ('children' in result) {
      const childPrefix = chain.length && !prefix ? id + '.' : prefix
      return { ...result, id, children: result.children.map((child) => expand(child, childPrefix, chain)) }
    }
    return { ...result, id }
  }
  const root = expand(spec.root, '', [])
  for (const edge of spec.edges ?? []) edges.push(styled(edge))
  // Revalidate interpolated text and untyped class bundles before measuring anything.
  return layoutSpecSchema.parse({ version: spec.version, meta: spec.meta, root, edges })
}

const axis = (node: LayoutSpecContainer) =>
  node.kind === 'panel' || node.kind === 'stack' ? (node.layout ?? 'col') : node.kind
const rotated = { right: 'bottom', bottom: 'right', left: 'top', top: 'left', auto: 'auto' } as const
export function applyLayoutDirection(spec: LayoutSpec): LayoutSpec {
  if (spec.meta.direction !== 'TB' || axis(spec.root) === 'col') return spec
  function transpose(node: LayoutSpecContainer): LayoutSpecContainer {
    const children = node.children.map((child) => ('children' in child ? transpose(child) : child))
    const mode = axis(node)
    if (mode === 'grid') {
      // Keep the original column count. The solver swaps cell indices, preserving incomplete rows.
      return { ...node, children }
    }
    const next = mode === 'row' ? 'col' : 'row'
    return node.kind === 'panel' || node.kind === 'stack'
      ? { ...node, layout: next, children }
      : { ...node, kind: next, children }
  }
  return {
    ...spec,
    root: transpose(spec.root),
    edges: spec.edges?.map((edge) => ({
      ...edge,
      fromSide: edge.fromSide && rotated[edge.fromSide],
      toSide: edge.toSide && rotated[edge.toSide],
    })),
  }
}

type Role = (typeof visualRoles)[number]
const aliases = new Map<string, Role>([
  ['trainable', 'primary'],
  ['frozen', 'memory'],
  ['aux', 'neutral'],
  ['accent', 'tokens'],
  ['muted', 'neutral'],
  ['highlight', 'target'],
  ['danger', 'negative'],
])
function roleOf(role: string | undefined, fallback: Role): Role {
  return visualRoles.find((r) => r === role) ?? aliases.get(role ?? '') ?? fallback
}
function leafContent(
  node: LayoutSpecLeaf,
): Pick<FigureNode, 'kind' | 'label' | 'description' | 'visual' | 'textRole' | 'structure' | 'iconId'> {
  switch (node.kind) {
    case 'module': {
      const { emphasis, iconId, label, sublabel: description } = node
      const role = roleOf(node.role, emphasis === 'hero' || emphasis === 'solid' ? 'primary' : 'neutral')
      return {
        kind: 'module',
        label,
        description,
        iconId,
        structure: { type: 'none' },
        visual: {
          role,
          ...(emphasis === 'hero' ? { strokeWidth: 2 } : {}),
          ...(emphasis === 'muted' ? { opacity: 0.7 } : {}),
          ...(emphasis === 'solid' ? { fill: paperColors.target } : {}),
        },
      }
    }
    case 'io':
      return {
        kind: 'rectangle',
        label: node.label,
        description: node.sublabel,
        visual: { role: roleOf(node.role, 'tokens'), ...(node.dashed ? { dash: [6, 4] } : {}) },
      }
    case 'op':
      return {
        kind: 'operator',
        label: node.symbol,
        description: node.label,
        textRole: 'math',
        visual: { role: roleOf(node.role, 'detail') },
      }
    case 'tensor':
      return { kind: 'tensor', label: node.label, description: node.sublabel, visual: { role: roleOf(node.role, 'memory') } }
    case 'trapezoid':
      return {
        kind: 'projection',
        label: node.label,
        description: node.sublabel,
        visual: { role: roleOf(node.role, 'primary') },
      }
    case 'equation':
    case 'code':
    case 'note': {
      const label =
        node.kind === 'note'
          ? [node.label, ...(node.items ?? []).map((s) => '• ' + s)].join('\n')
          : [node.kind === 'code' ? node.title : node.label, ...node.lines].filter((s) => s !== undefined).join('\n')
      return {
        kind: 'text',
        label,
        textRole: node.kind === 'code' ? 'code' : node.kind === 'equation' ? 'math' : 'caption',
        visual: { role: roleOf(node.role, 'plain') },
      }
    }
  }
}

const reflowSteps = [
  { wrapScale: 1, gapScale: 1, tighten: 0 },
  { wrapScale: 0.85, gapScale: 0.8, tighten: 0 },
  { wrapScale: 0.78, gapScale: 0.72, tighten: 0.25 },
  { wrapScale: 0.72, gapScale: 0.65, tighten: 0.5 },
  { wrapScale: 0.62, gapScale: 0.56, tighten: 0.75 },
  { wrapScale: 0.55, gapScale: 0.5, tighten: 1 },
]
interface Box {
  id: string
  kind: LayoutSpecContainer['kind'] | LayoutSpecLeaf['kind']
  x: number
  y: number
  width: number
  height: number
  leaf?: Omit<FigureNode, 'id' | 'parentId' | 'x' | 'y' | 'width' | 'height'>
  frame?: Omit<FigureContainer, 'id' | 'parentId' | 'x' | 'y' | 'width' | 'height'>
  children: Box[]
}
function tracks(sizes: number[], gap: number) {
  let extent = 0
  const offsets = sizes.map((size) => {
    const offset = extent
    extent += size + gap
    return offset
  })
  return { offsets, extent: extent - gap }
}

function collectIds(node: LayoutSpecNode, out = new Set<string>()): Set<string> {
  out.add(node.id)
  if ('children' in node) for (const child of node.children) collectIds(child, out)
  return out
}

function estimateEdgeLabelWidth(label: string): number {
  const textWidth = [...label].reduce(
    (sum, ch) => sum + 12 * (ch.codePointAt(0)! > 255 ? 1 : /[ilI.,:;!' ]/.test(ch) ? 0.35 : /[MW@]/.test(ch) ? 0.85 : 0.58),
    0,
  )
  return Math.ceil(textWidth + 16)
}

function measureLinesHeight(
  lines: string[],
  font: number,
  textStyle: Parameters<typeof measureTextEvidence>[1],
  allowMath: boolean,
): number {
  if (!allowMath || !lines.some(containsInlineMath)) return lines.length * font * 1.25
  const gap = Math.max(3, font * 0.2)
  return lines.reduce((sum, line, i) => {
    const m = containsInlineMath(line)
      ? measureRichMathLine(line, { ...textStyle, size: font })
      : measureTextEvidence(line, { ...textStyle, size: font })
    return sum + Math.max(font * 0.8, m.ascent) + Math.max(font * 0.2, m.descent) + (i ? gap : 0)
  }, 0)
}

function solve(
  spec: LayoutSpec,
  style: FigureDocument['style'],
  transposeGrid: boolean,
  budget: number,
  floor: number,
  pxPerPt: number,
  level: number,
  scaleFactor = 1,
) {
  const { wrapScale, gapScale, tighten } = reflowSteps[level]
  const last = level === reflowSteps.length - 1
  const density = { compact: 0.85, balanced: 1, detailed: 1.15 }[spec.meta.density ?? 'balanced']
  const tokensPt = { title: floor + 2.5 * (1 - tighten), label: floor + 1.25 * (1 - tighten), sublabel: floor, small: floor }
  const size = Math.ceil(tokensPt.label * pxPerPt)
  const caption = Math.ceil(floor * pxPerPt)
  const titleSize = Math.ceil(tokensPt.title * pxPerPt)
  const targets = new Set(spec.edges?.flatMap((e) => [e.from, e.to]))
  const warnings: string[] = []

  function leafBox(node: LayoutSpecLeaf, available: number): Box {
    const content = leafContent(node)
    const symbol = content.kind === 'operator'
    const font = symbol ? Math.ceil(size * 1.2) : size
    const padding = content.kind === 'projection' ? 18 : symbol ? 4 : 10
    const extra = content.kind === 'tensor' ? 26 : content.iconId && content.iconId !== 'none' ? 32 : 0
    const limits = nodeSizeLimits(content.kind)
    const textStyle = {
      family: style.fontFamily,
      ...paperTextStyle(style, content.textRole ?? 'heading'),
      size: font,
      align: node.kind === 'code' ? ('left' as const) : ('center' as const),
      ...(node.kind === 'module' && node.emphasis === 'solid' ? { color: '#ffffff' } : {}),
    }
    const natural = Math.max(
      ...content.label.split('\n').map((s) => measureTextEvidence(s, textStyle).width + 4),
      estimatedTextWidth(content.description ?? '', caption) + 6,
    )
    const target = Math.min(natural, 190 * density * wrapScale)
    const width = Math.ceil(
      Math.min(
        limits.maxWidth,
        Math.max(
          limits.minWidth,
          symbol ? 54 : 80,
          Math.min(Math.max(80, available), symbol ? target * Math.SQRT2 + 16 : target + padding * 2 + extra),
        ),
      ),
    )
    const textWidth = symbol ? width * Math.SQRT1_2 : width - padding * 2 - extra
    const allowMath = content.textRole !== 'code'
    const labelWrapped = layoutWrappedText(content.label, textWidth, font, 240, textStyle, allowMath)
    const bodyLines = content.description
      ? layoutWrappedText(content.description, symbol ? textWidth : width - 24, caption).requiredLines
      : 0
    // The renderer reserves half the height for a description, capped at two lines.
    const labelHeight = measureLinesHeight(labelWrapped.lines, font, textStyle, allowMath) + 16
    const body = bodyLines ? Math.min(2.6 * caption + 4, Math.max(labelHeight, bodyLines * caption * 1.3 + 2)) : 0
    const height = Math.ceil(
      Math.max(limits.minHeight, symbol ? 54 : 48, Math.max(labelHeight + body, 2 * body) * (symbol ? Math.SQRT2 : 1)),
    )
    if (bodyLines > 2 || height > limits.maxHeight) {
      // Scientific shapes cap their body at two lines. Preserve all text in an editable card.
      const label = [content.label, content.description].filter(Boolean).join('\n')
      warnings.push(`${node.id} 文本较长，已改用多行卡片`)
      const rowsWrapped = layoutWrappedText(label, width - 20, font, 240, textStyle, allowMath)
      return {
        id: node.id,
        kind: node.kind,
        x: 0,
        y: 0,
        width,
        height: Math.ceil(measureLinesHeight(rowsWrapped.lines, font, textStyle, allowMath) + 20),
        children: [],
        leaf: { kind: 'rectangle', label, textStyle, visual: { role: content.visual?.role, padding: 10 } },
      }
    }
    return {
      id: node.id,
      kind: node.kind,
      x: 0,
      y: 0,
      width,
      height,
      children: [],
      leaf: {
        ...content,
        textStyle,
        descriptionStyle: { size: caption, align: 'center' },
        visual: { ...content.visual, padding },
      },
    }
  }

  function measure(node: LayoutSpecNode, available: number, root = false): Box {
    if ('use' in node) throw new Error(`组件未展开：${node.id}`)
    if (!('children' in node)) return leafBox(node, available)
    const mode = axis(node)
    const decoration = node.frame ?? (node.kind === 'panel' ? 'card' : node.kind === 'stack' ? 'dashed' : 'none')
    const repeat = node.repeat ?? (node.kind === 'stack' ? '×N' : '')
    const title = [node.title, node.subtitle, repeat].filter(Boolean).join('  ')
    const visible = root || !!title || decoration !== 'none' || targets.has(node.id)
    const regular = root || !!title
    const pad = visible ? Math.max(18, Math.round(26 * gapScale * density)) : 0
    // Even a detached stage heading reserves a 44 px routing obstacle plus clearance.
    const top = regular ? Math.max(64, titleSize + 26) : pad
    const gap = Math.max(20, Math.round({ xs: 20, sm: 28, md: 40, lg: 56 }[node.gap ?? 'md'] * gapScale * density))
    let maxLabelGapX = 0
    let maxLabelGapY = 0
    if (spec.edges?.some((e) => e.label)) {
      const childSets = node.children.map((child) => collectIds(child))
      for (const edge of spec.edges) {
        if (!edge.label) continue
        const fromIdx = childSets.findIndex((set) => set.has(edge.from))
        const toIdx = childSets.findIndex((set) => set.has(edge.to))
        if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
          maxLabelGapX = Math.max(maxLabelGapX, Math.ceil((estimateEdgeLabelWidth(edge.label) + 18) / scaleFactor))
          maxLabelGapY = Math.max(maxLabelGapY, Math.ceil((24 + 18) / scaleFactor))
        }
      }
    }
    const gapX = Math.max(gap, maxLabelGapX)
    const gapY = Math.max(gap, maxLabelGapY)
    const inner = available - 2 * pad
    const children = node.children.map((child) => measure(child, inner))
    const count = children.length
    const transposed = mode === 'grid' && transposeGrid
    let columns = mode === 'row' ? count : mode === 'col' ? 1 : Math.min(count, node.columns ?? 2)

    function grid(cols: number) {
      const cells = children.map((_, i) => {
        const c = i % cols,
          r = Math.floor(i / cols)
        return transposed ? { col: r, row: c } : { col: c, row: r }
      })
      const widths: number[] = [],
        heights: number[] = []
      cells.forEach(({ col, row }, i) => {
        widths[col] = Math.max(widths[col] ?? 0, children[i].width)
        heights[row] = Math.max(heights[row] ?? 0, children[i].height)
      })
      return { cells, widths, heights, x: tracks(widths, gapX), y: tracks(heights, gapY) }
    }
    let layout = grid(columns)
    // As a last resort, break wide rows between cards instead of violating the type floor.
    if (last && layout.x.extent > inner && columns > 1 && !transposed) {
      while (columns > 1 && layout.x.extent > inner) layout = grid(--columns)
      warnings.push(`${node.id} 为满足印刷宽度已折为 ${columns} 列`)
    }
    const textStyle = { ...paperTextStyle(style, 'heading'), size: titleSize, align: 'center' as const }
    const titleWidth = title ? Math.ceil(measureTextEvidence(title, textStyle).width) + 48 : 0
    const width = Math.max(regular ? 200 : 0, titleWidth, layout.x.extent + pad * 2)
    const height = Math.max(regular ? 120 : 0, top + layout.y.extent + pad)
    const rowHeights = new Map<string, number>()
    children.forEach((child, i) => {
      const key = layout.cells[i].row + ':' + child.kind
      rowHeights.set(key, Math.max(rowHeights.get(key) ?? 0, child.height))
    })
    const shift = node.align === 'start' ? 0 : node.align === 'end' ? 1 : 0.5
    children.forEach((child, i) => {
      const { col, row } = layout.cells[i]
      const tallest = rowHeights.get(row + ':' + child.kind)!
      const max = child.leaf ? nodeSizeLimits(child.leaf.kind) : { maxWidth: Infinity, maxHeight: Infinity }
      if (node.align === 'stretch') {
        const stretched = Math.min(max.maxWidth, layout.widths[col])
        for (const nested of child.children) nested.x += (stretched - child.width) / 2
        child.width = stretched
        child.height = Math.min(max.maxHeight, layout.heights[row])
      } else if (child.kind !== 'op' && child.height >= tallest * 0.6) {
        child.height = Math.min(max.maxHeight, tallest)
      }
      child.x = (width - layout.x.extent) * 0.5 + layout.x.offsets[col] + (layout.widths[col] - child.width) * shift
      child.y =
        top +
        layout.y.offsets[row] +
        (child.frame && !child.frame.titleDetached ? 0 : (layout.heights[row] - child.height) * shift)
    })
    const role = roleOf(node.role, decoration === 'tinted' ? 'band' : decoration === 'none' ? 'plain' : 'neutral')
    const frame: Box['frame'] = visible
      ? {
          title: title || (root ? spec.meta.title : node.id),
          titleDetached: !title,
          textStyle,
          role: root
            ? 'stage'
            : !regular
              ? 'component'
              : node.role === 'lane' || node.role === 'boundary' || node.role === 'group'
                ? node.role
                : 'panel',
          visual: {
            role,
            ...(decoration === 'none' ? { fill: 'none', stroke: 'none' } : {}),
            ...(decoration === 'dashed' ? { dash: [7, 5], stroke: paperColors.ink, handDrawn: false } : {}),
          },
        }
      : undefined
    return { id: node.id, kind: node.kind, width, height, x: 0, y: 0, children, frame }
  }
  return { root: measure(spec.root, budget, true), tokensPt, reflow: { level, wrapScale, gapScale }, warnings }
}

function connection(edge: LayoutSpecEdge, id: string, objects: Map<string, FigureNode | FigureContainer>): FigureEdge {
  const source = objects.get(edge.from),
    target = objects.get(edge.to)
  if (!source || !target || source === target)
    throw new Error(`edges.${id} 必须引用两个不同的有效对象：${edge.from} → ${edge.to}`)
  const dx = target.x + target.width / 2 - source.x - source.width / 2
  const dy = target.y + target.height / 2 - source.y - source.height / 2
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const start: Port = horizontal ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top'
  const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
  const lines = {
    flow: {},
    residual: { dash: [8, 5] },
    dashed: { dash: [5, 4] },
    control: { dash: [2, 4] },
    cond: { dash: [8, 4, 2, 4] },
    loss: { dash: [6, 3], stroke: paperColors.negative },
  }
  return {
    id,
    source: source.id,
    target: target.id,
    label: edge.label,
    sourcePort: edge.fromSide && edge.fromSide !== 'auto' ? edge.fromSide : start,
    targetPort: edge.toSide && edge.toSide !== 'auto' ? edge.toSide : opposite[start],
    appearance: { ...lines[edge.kind ?? 'flow'], arrow: 'filled', startArrow: edge.bidirectional ? 'filled' : 'none' },
  }
}

function render(spec: LayoutSpec, root: Box, doc: FigureDocument) {
  const idMap: Record<string, string> = Object.create(null)
  const used = new Set<string>()
  const objects = new Map<string, FigureNode | FigureContainer>()
  function allocate(key: string) {
    if (Object.hasOwn(idMap, key)) throw new Error(`重复的对象 ID：${key}`)
    const base = key
      .replaceAll('.', '__')
      .replace(/[^a-zA-Z0-9_-]/gu, '_')
      .slice(0, 80)
    let id = base
    for (let i = 2; used.has(id); i++) id = base.slice(0, 74) + '_' + i
    used.add(id)
    idMap[key] = id
    return id
  }
  function place(box: Box, parentId: string, left: number, top: number) {
    const x = left + box.x,
      y = top + box.y
    const rect = { x, y, width: box.width, height: box.height }
    if (box.leaf) {
      const node = { ...box.leaf, ...rect, parentId, id: allocate(box.id) }
      doc.nodes.push(node)
      objects.set(box.id, node)
    }
    if (box.frame) {
      const id = box === root ? 'stage' : allocate(box.id)
      const frame = { ...box.frame, ...rect, id, parentId: box === root ? null : parentId }
      doc.containers.push(frame)
      objects.set(box.id, frame)
      parentId = id
    }
    for (const child of box.children) place(child, parentId, x, y)
  }
  used.add('stage')
  idMap[root.id] = 'stage'
  place(root, 'stage', 0, 0)
  const edges = spec.edges ?? []
  for (const edge of edges) if (edge.id) allocate(edge.id)
  let serial = 0
  for (const edge of edges) {
    let key = edge.id
    if (!key) {
      do {
        key = 'edge_' + ++serial
      } while (Object.hasOwn(idMap, key))
      allocate(key)
    }
    doc.edges.push(connection(edge, idMap[key], objects))
  }
  return idMap
}

export function compileLayoutSpec(
  rawSpec: unknown,
  options: { baseDocument?: FigureDocument; publication?: PublicationSettings } = {},
): CompileLayoutResult {
  const parsed = layoutSpecSchema.safeParse(rawSpec)
  if (!parsed.success)
    throw new Error(parsed.error.issues.map((issue) => issue.path.join('.') + '：' + issue.message).join('\n'))
  const expanded = expandLayoutSpec(parsed.data)
  const spec = applyLayoutDirection(expanded)
  const pub = options.publication
  const targetWidthMm = pub?.widthMm ?? spec.meta.targetWidthMm ?? 174
  const minFontPt = pub?.minFontPt ?? spec.meta.minFontPt ?? 7
  const { themeId, paletteId, title } = spec.meta
  let style = options.baseDocument?.style ?? defaultFigureStyle()
  if (themeId) {
    const theme = [...paperThemes, ...figureThemes].find((t) => t.id === themeId)
    if (!theme) throw new Error(`meta.themeId 未知主题：${themeId}`)
    style = applyStyleAsset(createBlank(), theme).figure.style
  }
  if (paletteId) style = { ...style, paletteId }
  const budgetPx = Math.round(targetWidthMm * PX_PER_MM)
  const pxPerPt = budgetPx / (targetWidthMm * PT_PER_MM)
  // Native edge labels use a fixed 12 canvas units. Compute the final drawing scale up front
  // so sibling gaps reserve enough space for edge labels even after downscaling.
  const labelled = (spec.edges ?? []).some((edge) => !!edge.label)
  const width = labelled ? Math.min(budgetPx, Math.floor((targetWidthMm * PT_PER_MM * 12) / minFontPt)) : budgetPx
  if (width < minCanvasSize) throw new Error('印刷宽度不足以容纳最小字号的连线标签')
  const factor = width / budgetPx
  const transposed = expanded.meta.direction === 'TB' && axis(expanded.root) !== 'col'
  let result = solve(spec, style, transposed, budgetPx, minFontPt, pxPerPt, 0, factor)
  for (let level = 1; result.root.width > budgetPx && level < reflowSteps.length; level++) {
    result = solve(spec, style, transposed, budgetPx, minFontPt, pxPerPt, level, factor)
  }
  const { root, reflow, tokensPt, warnings } = result
  if (root.width > budgetPx || root.height > maxCanvasSize) {
    throw new Error(
      `布局需要 ${root.width}×${root.height}，无法在 ${targetWidthMm} mm、${minFontPt} pt 下放入画布，请缩短标题或拆分布局`,
    )
  }
  const contentWidthMm = root.width / PX_PER_MM
  // Center the measured layout in the exact print budget, including the stage routing area.
  for (const child of root.children) child.x += (budgetPx - root.width) / 2
  root.width = budgetPx
  let document: FigureDocument = {
    version: '0.2',
    title,
    style,
    canvas: { width: budgetPx, height: Math.ceil(root.height), titleHidden: true },
    publication: pub ? { ...pub } : { ...defaultPublicationSettings, widthMm: targetWidthMm, minFontPt },
    nodes: [],
    containers: [],
    edges: [],
    references: [],
  }
  const idMap = render(spec, root, document)
  document = parseDocument(document)
  if (factor < 1) {
    document = scaleSubtree(document, 'stage', factor, 'top-left').document
    document.canvas.width = width
    document.canvas.height = Math.max(minCanvasSize, Math.ceil(root.height * factor))
    document = parseDocument(document)
  }
  for (const [id, route] of routeFigure(document)) {
    if (route.status === 'blocked') warnings.push(`连线 ${id} 受阻：${route.reason ?? '请调整端口或间距'}`)
  }
  const pubReport = checkPublication(document, document.publication!)
  const sizes = document.nodes.flatMap((n) =>
    n.description ? [n.textStyle!.size!, n.descriptionStyle!.size!] : [n.textStyle!.size!],
  )
  if (labelled) sizes.push(12)
  const fallbackMinPt = (Math.min(...sizes) * targetWidthMm * PT_PER_MM) / width
  const effectiveMinPt = pubReport.minFontPt ?? fallbackMinPt
  const audit = auditFigureSvg(document, { publication: document.publication, limit: 20 })
  for (const issue of audit.issues) {
    if (issue.severity !== 'hard') continue
    if (
      issue.code === 'small_font' ||
      issue.code === 'label_collision' ||
      issue.code === 'text_overflow' ||
      issue.code === 'shape_overlap' ||
      issue.code === 'unrendered_markup'
    ) {
      warnings.push(`版面审计提示（${issue.code}）：${issue.message}`)
    }
  }
  return {
    document,
    idMap,
    warnings,
    print: {
      targetWidthMm,
      widthMm: targetWidthMm,
      minFontPt,
      budgetPx,
      contentWidthMm,
      tokensPt,
      reflow,
      printScale: 1,
      effectiveMinPt,
    },
  }
}
