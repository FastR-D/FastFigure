import { describe, expect, it } from 'vitest'
import { buildColdReadFigure } from './coldRead'
import { createBlank, parseDocument } from './model'

describe('cold-read skeleton builder', () => {
  it('prunes L3 nodes, removes empty containers, strips non-L1 secondary text, and bridges flow', () => {
    const doc = createBlank()
    doc.containers.push({ id: 'debug-box', parentId: 'stage', role: 'panel', title: 'Debug Probe', x: 300, y: 160, width: 220, height: 150 })
    doc.nodes = [
      { id: 'enc', parentId: 'stage', kind: 'module', label: 'Encoder', description: 'Keep L1 detail', x: 80, y: 200, width: 120, height: 60 },
      { id: 'probe', parentId: 'debug-box', kind: 'module', label: 'Probe', description: 'L3 detail', x: 330, y: 215, width: 140, height: 60 },
      { id: 'dec', parentId: 'stage', kind: 'module', label: 'Decoder', description: 'Drop L2 detail', x: 600, y: 200, width: 120, height: 60 },
    ]
    doc.edges = [
      { id: 'e1', source: 'enc', target: 'probe', sourcePort: 'right', targetPort: 'left', label: 'hidden' },
      { id: 'e2', source: 'probe', target: 'dec', sourcePort: 'right', targetPort: 'left', label: 'hidden' },
    ]
    parseDocument(doc)

    const result = buildColdReadFigure(doc, { l3Ids: ['probe'], l1Ids: ['enc'] })
    expect(result.hiddenNodeIds).toEqual(['probe'])
    expect(result.hiddenContainerIds).toEqual(['debug-box'])
    expect(result.figure.nodes.map(n => n.id)).toEqual(['enc', 'dec'])
    expect(result.figure.nodes.find(n => n.id === 'enc')!.description).toBe('Keep L1 detail')
    expect(result.figure.nodes.find(n => n.id === 'dec')!.description).toBeUndefined()
    expect(result.bridgedEdges).toHaveLength(1)
    expect(result.bridgedEdges[0]).toMatchObject({ from: 'enc', to: 'dec', via: ['probe'] })
    expect(result.figure.edges).toHaveLength(1)
    expect(result.figure.edges[0]).toMatchObject({ source: 'enc', target: 'dec' })
  })

  it('prunes caption/callout detail nodes when pruneCalloutDetails is enabled without explicit L3 IDs', () => {
    const doc = createBlank()
    doc.nodes = [
      { id: 'main', parentId: 'stage', kind: 'module', label: 'Core', x: 120, y: 200, width: 140, height: 60 },
      { id: 'note', parentId: 'stage', kind: 'text', label: 'Footnote', textRole: 'caption', x: 120, y: 280, width: 140, height: 30 },
    ]
    parseDocument(doc)

    const result = buildColdReadFigure(doc, { pruneCalloutDetails: true })
    expect(result.hiddenNodeIds).toEqual(['note'])
    expect(result.figure.nodes.map(n => n.id)).toEqual(['main'])
  })

  it('caps high-fan-in/fan-out bridging safely at 120 edges with a warning and skips invisible or undirected edges', () => {
    const fan = createBlank()
    fan.canvas.height = 820
    fan.containers[0]!.height = 720
    fan.nodes = [
      { id: 'hub', parentId: 'stage', kind: 'module', label: 'Hub', detailLevel: 'L3', x: 360, y: 260, width: 90, height: 50 },
      ...Array.from({ length: 11 }, (_, i) => ({ id: `in_${i}`, parentId: 'stage', kind: 'module' as const, label: `In ${i}`, x: 80, y: 80 + i * 54, width: 80, height: 44 })),
      ...Array.from({ length: 11 }, (_, i) => ({ id: `out_${i}`, parentId: 'stage', kind: 'module' as const, label: `Out ${i}`, x: 640, y: 80 + i * 54, width: 80, height: 44 })),
    ]
    fan.edges = [
      ...Array.from({ length: 11 }, (_, i) => ({ id: `ei_${i}`, source: `in_${i}`, target: 'hub', sourcePort: 'right' as const, targetPort: 'left' as const })),
      ...Array.from({ length: 11 }, (_, i) => ({ id: `eo_${i}`, source: 'hub', target: `out_${i}`, sourcePort: 'right' as const, targetPort: 'left' as const })),
    ]
    parseDocument(fan)
    const capped = buildColdReadFigure(fan)
    expect(capped.figure.edges.length).toBeLessThanOrEqual(120)
    expect(capped.warnings.length).toBeGreaterThanOrEqual(1)

    const vis = createBlank()
    vis.nodes = [
      { id: 'a', parentId: 'stage', kind: 'module', label: 'A', x: 80, y: 200, width: 90, height: 50 },
      { id: 'm', parentId: 'stage', kind: 'module', label: 'M', visible: false, detailLevel: 'L3', x: 260, y: 200, width: 90, height: 50 },
      { id: 'u', parentId: 'stage', kind: 'module', label: 'U', detailLevel: 'L3', x: 260, y: 300, width: 90, height: 50 },
      { id: 'b', parentId: 'stage', kind: 'module', label: 'B', x: 460, y: 200, width: 90, height: 50 },
    ]
    vis.edges = [
      { id: 'e1', source: 'a', target: 'm', sourcePort: 'right', targetPort: 'left' },
      { id: 'e2', source: 'm', target: 'b', sourcePort: 'right', targetPort: 'left' },
      { id: 'u1', source: 'a', target: 'u', sourcePort: 'right', targetPort: 'left', appearance: { arrow: 'none' } },
      { id: 'u2', source: 'u', target: 'b', sourcePort: 'right', targetPort: 'left', appearance: { arrow: 'none' } },
    ]
    parseDocument(vis)
    const noGhost = buildColdReadFigure(vis)
    expect(noGhost.bridgedEdges).toHaveLength(0)
    expect(noGhost.figure.edges).toHaveLength(0)
  })
})
