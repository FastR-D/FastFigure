import { clone, parseDocument, type DetailLevel, type FigureDocument, type FigureEdge } from './model.ts'
import { ancestors, isVisible } from './geometry.ts'

export type { DetailLevel }

export interface ColdReadOptions {
  /** Explicit L3 node/container IDs to hide in the cold-read skeleton. */
  l3Ids?: Iterable<string>
  /** Explicit L1 node/edge IDs whose secondary text/labels should remain visible. */
  l1Ids?: Iterable<string>
  /** When true and no explicit L3 IDs are provided, hides non-essential callout/caption text nodes. */
  pruneCalloutDetails?: boolean
}

export interface BridgedEdgeRecord {
  id: string
  from: string
  to: string
  via: string[]
}

export interface ColdReadResult {
  figure: FigureDocument
  hiddenNodeIds: string[]
  hiddenContainerIds: string[]
  bridgedEdges: BridgedEdgeRecord[]
  warnings: string[]
}

/**
 * Build a cold-read skeleton view of a figure:
 * - removes L3 detail nodes (and containers that become empty);
 * - removes L3 edges and edges attached to removed nodes;
 * - bridges dataflow across removed nodes so no arrows dangle or break the reading chain;
 * - strips secondary descriptions and non-L1 edge labels so first-glance hierarchy is testable.
 */
export function buildColdReadFigure(input: FigureDocument, options: ColdReadOptions = {}): ColdReadResult {
  const doc = clone(input)
  const l1 = new Set<string>(options.l1Ids ?? [])
  const hiddenNodes = new Set<string>()
  const hiddenContainers = new Set<string>()

  const explicitL3 = new Set<string>(options.l3Ids ?? [])
  for (const node of doc.nodes) {
    const level = node.detailLevel
    if (level === 'L1') l1.add(node.id)
    if (level === 'L3' || explicitL3.has(node.id)) hiddenNodes.add(node.id)
  }
  for (const container of doc.containers) {
    const level = container.detailLevel
    if (level === 'L1') l1.add(container.id)
    if (container.id !== 'stage' && (level === 'L3' || explicitL3.has(container.id))) {
      hiddenContainers.add(container.id)
    }
  }

  // If no explicit L3 markers exist and heuristic detail pruning is enabled, hide standalone caption/callout annotations.
  if (options.pruneCalloutDetails && hiddenNodes.size === 0 && hiddenContainers.size === 0) {
    for (const node of doc.nodes) {
      if (l1.has(node.id)) continue
      if (node.kind === 'callout' || (node.kind === 'text' && node.textRole === 'caption' && !node.titleBlock)) {
        hiddenNodes.add(node.id)
      }
    }
  }

  // Any node or container inside a hidden container is also hidden.
  for (const container of doc.containers) {
    if (container.id !== 'stage' && ancestors(doc, container.id).some(id => hiddenContainers.has(id))) {
      hiddenContainers.add(container.id)
    }
  }
  for (const node of doc.nodes) {
    if (ancestors(doc, node.id).some(id => hiddenContainers.has(id))) {
      hiddenNodes.add(node.id)
    }
  }

  // Prune non-root containers that have no remaining visible descendants.
  let changed = true
  while (changed) {
    changed = false
    for (const c of doc.containers) {
      if (c.id === 'stage' || hiddenContainers.has(c.id)) continue
      const hasKeptChild = doc.nodes.some(n => n.parentId === c.id && !hiddenNodes.has(n.id))
        || doc.containers.some(child => child.parentId === c.id && !hiddenContainers.has(child.id))
      if (!hasKeptChild) {
        hiddenContainers.add(c.id)
        changed = true
      }
    }
  }

  const hiddenAll = new Set([...hiddenNodes, ...hiddenContainers])
  const allEdges = doc.edges
  const keptEdges: FigureEdge[] = []
  const flowEdges: FigureEdge[] = []
  const warnings: string[] = []

  const isDirectedFlow = (edge: FigureEdge): boolean => {
    const endArrow = edge.appearance?.arrow ?? 'filled'
    const startArrow = edge.appearance?.startArrow ?? 'none'
    return endArrow !== 'none' && startArrow === 'none'
  }

  for (const edge of allEdges) {
    const level = edge.detailLevel
    if (level === 'L1') l1.add(edge.id)
    if (level === 'L3' || explicitL3.has(edge.id)) continue
    const wasVisible = isVisible(doc, edge.source) && isVisible(doc, edge.target)
    // Only bridge edges that were visibly connected in the original figure and carry directed forward flow.
    if (wasVisible && isDirectedFlow(edge)) flowEdges.push(edge)
    if (!hiddenAll.has(edge.source) && !hiddenAll.has(edge.target)) {
      const next = clone(edge)
      if (!l1.has(edge.id)) delete next.label
      keptEdges.push(next)
    }
  }

  // Bridge flow through hidden intermediate nodes: A -> [hidden...] -> B becomes A -> B.
  const MAX_EDGES = 120
  const outgoing = new Map<string, FigureEdge[]>()
  for (const e of flowEdges) outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e])
  const connected = new Set(keptEdges.map(e => `${e.source}\0${e.target}`))
  const usedEdgeIds = new Set(keptEdges.map(e => e.id))
  const bridgedEdges: BridgedEdgeRecord[] = []
  let omittedBridges = 0

  const uniqueEdgeId = (base: string) => {
    const clean = base.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 68) || 'bridge'
    let id = clean, n = 2
    while (usedEdgeIds.has(id) || doc.nodes.some(node => node.id === id) || doc.containers.some(c => c.id === id)) {
      id = `${clean}_${n++}`
    }
    usedEdgeIds.add(id)
    return id
  }

  for (const into of flowEdges) {
    if (hiddenAll.has(into.source) || !hiddenAll.has(into.target)) continue
    const seen = new Set<string>([into.target])
    const queue: Array<{ id: string; via: string[] }> = [{ id: into.target, via: [into.target] }]
    const targets: Array<{ id: string; via: string[]; lastEdge: FigureEdge }> = []
    while (queue.length) {
      const cur = queue.shift()!
      for (const nextEdge of outgoing.get(cur.id) ?? []) {
        if (!hiddenAll.has(nextEdge.target)) {
          if (!targets.some(t => t.id === nextEdge.target)) {
            targets.push({ id: nextEdge.target, via: cur.via, lastEdge: nextEdge })
          }
        } else if (!seen.has(nextEdge.target)) {
          seen.add(nextEdge.target)
          queue.push({ id: nextEdge.target, via: [...cur.via, nextEdge.target] })
        }
      }
    }
    for (const target of targets) {
      const pairKey = `${into.source}\0${target.id}`
      const nested = ancestors(doc, target.id).includes(into.source) || ancestors(doc, into.source).includes(target.id)
      if (target.id === into.source || nested || connected.has(pairKey)) continue
      if (keptEdges.length >= MAX_EDGES) {
        omittedBridges++
        continue
      }
      connected.add(pairKey)
      const bridgeId = uniqueEdgeId(`${into.id}_to_${target.id}`)
      const bridge: FigureEdge = {
        id: bridgeId,
        source: into.source,
        target: target.id,
        sourcePort: into.sourcePort,
        targetPort: target.lastEdge.targetPort,
        routing: 'orthogonal',
        ...(into.appearance ? { appearance: clone(into.appearance) } : {}),
      }
      keptEdges.push(bridge)
      bridgedEdges.push({ id: bridgeId, from: into.source, to: target.id, via: target.via })
    }
  }
  if (omittedBridges > 0) {
    warnings.push(`冷读桥接已达连线容量上限（${MAX_EDGES}），已省略 ${omittedBridges} 条传递桥接边。`)
  }

  // Strip secondary descriptions on non-L1 nodes and drop path bindings pointing to removed nodes.
  doc.nodes = doc.nodes
    .filter(n => !hiddenNodes.has(n.id))
    .map(n => {
      const next = clone(n)
      if (!l1.has(next.id)) delete next.description
      if (next.path?.start && hiddenAll.has(next.path.start.nodeId)) delete next.path.start
      if (next.path?.end && hiddenAll.has(next.path.end.nodeId)) delete next.path.end
      return next
    })
  doc.containers = doc.containers.filter(c => !hiddenContainers.has(c.id))
  doc.edges = keptEdges

  return {
    figure: parseDocument(doc),
    hiddenNodeIds: [...hiddenNodes],
    hiddenContainerIds: [...hiddenContainers],
    bridgedEdges,
    warnings,
  }
}
