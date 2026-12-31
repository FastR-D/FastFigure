import { editableFigure } from './editableFigure.ts'
import { sameFigureValue } from './figureDiff.ts'
import { ancestors, isLocked } from './geometry.ts'
import type { FigureDocument, FigureEdge, FigureNode } from './model.ts'

export class AssistantScopeError extends Error {}

// A leader is stored as a path node, but its bound ends are connections too.
function connections(doc: FigureDocument) {
  const result = new Map<string, FigureEdge | FigureNode>()
  for (const edge of doc.edges) result.set(edge.id, edge)
  for (const node of doc.nodes) if (node.path?.start || node.path?.end) result.set(node.id, node)
  return result
}

function endpoints(link: FigureEdge | FigureNode) {
  return 'source' in link ? [link.source, link.target] : [link.path?.start?.nodeId, link.path?.end?.nodeId]
}

/** A selection is pinned at request time. Canvas selection alone is only a hint. */
export function validEditSelection(doc: FigureDocument, ids: readonly string[]) {
  const present = new Set([...doc.nodes, ...doc.containers, ...doc.edges].map(o => o.id))
  const links = connections(doc)
  return ids.length > 0 && ids.length === new Set(ids).size && ids.every(id => {
    const link = links.get(id)
    return id !== 'stage' && present.has(id) && !isLocked(doc, id) &&
      (!link || endpoints(link).every(target => !target || !isLocked(doc, target)))
  })
}

export function assistantScopePrompt(doc: FigureDocument, ids?: readonly string[]) {
  const locks = [...doc.containers, ...doc.nodes].filter(o => o.locked).map(o => o.id)
  if (!locks.length && !ids) return ''
  return [
    '保留画布、主题、标题、图层顺序与锁定状态。不要重置工程、全局重排或更换主题。',
    locks.length ? `锁定对象 ${JSON.stringify(locks)} 及其子对象、祖先容器和相关连接均不可修改。` : '',
    ids ? `仅改选区 ${JSON.stringify(ids)} 及其内部对象和内部连线。新增图元只能放在选中容器内，跨选区连线保持原样。优先用局部补丁。` : '',
    '若修改超出范围，只给解释，不返回改图。\n',
  ].join('')
}

function checkOrder(before: {id:string}[], after: {id:string}[]) {
  const old = new Set(before.map(o => o.id)), next = new Set(after.map(o => o.id))
  if (!sameFigureValue([...old].filter(id => next.has(id)), [...next].filter(id => old.has(id)))) {
    throw new Error('候选改变了图层顺序，请保留原图层顺序')
  }
}

/** Keep legacy container headings in place during a restricted edit. Detaching one
 * creates a new text node unrelated to the request, including during previews. */
export function prepareAssistantCandidate(before:FigureDocument,candidate:FigureDocument,ids?:readonly string[]) {
  if (!ids && !before.containers.some(c=>c.locked) && !before.nodes.some(n=>n.locked)) return editableFigure(candidate)
  const preserve = new Set(before.containers.filter(c=>!c.titleDetached).map(c=>c.id))
  const result = editableFigure(candidate,preserve)
  assertAssistantEdit(before,result,ids)
  return result
}

/** Compare actual compiled objects, including implicit transforms and removal of incident edges.
 * The review diff intentionally ignores collection order and abbreviates some records. */
export function assertAssistantEdit(before: FigureDocument, after: FigureDocument, ids?: readonly string[]) {
  const objects = [...before.containers, ...before.nodes]
  const locks = objects.filter(o => o.locked)
  if (!ids && !locks.length) return
  if (ids && !validEditSelection(before, ids)) throw new Error('选区为空、已失效或已锁定，请重新选择')
  for (const key of ['canvas', 'style', 'title', 'folder', 'publication', 'references'] as const) {
    if (!sameFigureValue(before[key], after[key])) throw new Error('选区或锁定对象受保护，不能修改工程全局设置与参考图')
  }
  const locked = new Set(locks.flatMap(o => [o.id, ...ancestors(before, o.id)]))
  const selected = new Set(ids)
  const allowed = new Set<string>()
  for (const o of objects) {
    if (locks.length && isLocked(before, o.id)) locked.add(o.id)
    if (!ids || selected.has(o.id) || ancestors(before, o.id).some(id => selected.has(id))) allowed.add(o.id)
  }
  const reject = (id: string): never => { throw new AssistantScopeError(`候选修改了选区外或锁定的对象「${id}」，请缩小修改范围或调整选区`) }
  const old = new Map(objects.map(o => [o.id, o]))
  const next = new Map([...after.containers, ...after.nodes].map(o => [o.id, o]))
  for (const [id, o] of old) {
    const updated = next.get(id)
    if (!allowed.has(id) || locked.has(id)) {
      if (!sameFigureValue(o, updated)) reject(id)
    } else if (updated) {
      if (updated.locked !== o.locked || ('kind' in updated) !== ('kind' in o)) reject(id)
      if (ids && updated.parentId !== o.parentId && !ancestors(after, id).some(p => selected.has(p))) reject(id)
    }
  }
  for (const [id, o] of next) {
    if (!old.has(id)) {
      if (o.locked || (ids && !ancestors(after, id).some(p => selected.has(p)))) reject(id)
      allowed.add(id)
    }
    if (!old.get(id)?.locked && !locked.has(id) && locks.length && isLocked(after, id)) reject(id)
  }
  const previous = connections(before), current = connections(after)
  for (const id of new Set([...previous.keys(), ...current.keys()])) {
    const a = previous.get(id), b = current.get(id)
    if (sameFigureValue(a, b)) continue
    const from = a ? endpoints(a) : [], to = b ? endpoints(b) : []
    const targets = [...from, ...to].filter(target => target !== undefined)
    if (targets.some(target => locked.has(target))) reject(id)
    if (ids && (!selected.has(id) || !sameFigureValue(from, to)) && targets.some(target => !allowed.has(target))) reject(id)
  }
  checkOrder(before.nodes, after.nodes)
  checkOrder(before.containers, after.containers)
  checkOrder(before.edges, after.edges)
}
