import {edgeWaypointPoints,orthogonalThroughPoints} from './edgeWaypoints.ts'
import { anchor, type FigureDocument, type FigureEdge, type FigureNode, type Port } from './model.ts'
import { ancestors, commonContainer, contentBounds, findObject, isVisible, type Rect } from './geometry.ts'

export interface Point { x: number; y: number }
export interface EdgeRoute {
  points: Point[]
  cubic?: [Point, Point, Point, Point]
  status: 'clear' | 'blocked'
  reason?: string
  /** Obstacle-avoiding label center computed by coordinated multi-edge routing. */
  labelPoint?: Point
  /** Bus split/merge junction dots when sibling edges share a trunk. */
  junctions?: Point[]
}
export type FigureRoutes = Map<string, EdgeRoute>
export interface StrokeBarrier { a: Point; b: Point }
export interface RoutedSegment { edgeId: string; source: string; target: string; a: Point; b: Point }
export interface RouteCrowdingSummary {
  blocked: number
  overlaps: number
  crossings: number
  crowdedLabels: number
  score: number
  suggestedGap?: number
}
/** Crossing or overlapping ink; contact at a shared endpoint remains allowed. */
export function segmentsCross(a:Point,b:Point,c:Point,d:Point){
  const cross=(a:Point,b:Point)=>a.x*b.y-a.y*b.x,r={x:b.x-a.x,y:b.y-a.y},s={x:d.x-c.x,y:d.y-c.y},q={x:c.x-a.x,y:c.y-a.y},det=cross(r,s)
  if(Math.abs(det)>1e-8){const t=cross(q,s)/det,u=cross(q,r)/det;return t>1e-5&&t<1-1e-5&&u>1e-5&&u<1-1e-5}
  if(Math.abs(cross(q,r))>1e-8)return false
  const length=r.x*r.x+r.y*r.y;if(length<1e-8)return false
  const first=(q.x*r.x+q.y*r.y)/length,last=first+(s.x*r.x+s.y*r.y)/length
  return Math.min(1,Math.max(first,last))-Math.max(0,Math.min(first,last))>1e-5
}
interface Obstacle extends Rect { id: string }
const clearance = 8, bendCost = 18, epsilon = 0.00001
const overlapCost = 180, proximityCost = 45, crossCost = 65, laneSpacing = 8, minSeparation = 5
const portPitch = 16, minPortPitch = 10, maxPortMargin = 12
const directions: Record<Port, number> = { right: 0, bottom: 1, left: 2, top: 3 }
const vectors = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < epsilon && Math.abs(a.y - b.y) < epsilon
const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)
const inside = (p: Point, r: Rect) => p.x > r.x + epsilon && p.x < r.x + r.width - epsilon && p.y > r.y + epsilon && p.y < r.y + r.height - epsilon
const inArea = (p: Point, r: Rect) => p.x >= r.x - epsilon && p.y >= r.y - epsilon && p.x <= r.x + r.width + epsilon && p.y <= r.y + r.height + epsilon
const expand = (r: Rect, id: string,padding=clearance): Obstacle => ({ id, x: r.x - padding, y: r.y - padding, width: r.width + padding * 2, height: r.height + padding * 2 })

function overlap1D(a0: number, a1: number, b0: number, b1: number) {
  return Math.min(Math.max(a0, a1), Math.max(b0, b1)) - Math.max(Math.min(a0, a1), Math.min(b0, b1))
}

function segmentOverlapAndCross(a: Point, b: Point, c: Point, d: Point): { overlap: number; closeParallel: boolean; crossing: boolean } {
  const aH = Math.abs(a.y - b.y) < epsilon, aV = Math.abs(a.x - b.x) < epsilon
  const cH = Math.abs(c.y - d.y) < epsilon, cV = Math.abs(c.x - d.x) < epsilon
  if (aH && cH) {
    const ov = overlap1D(a.x, b.x, c.x, d.x)
    const dy = Math.abs(a.y - c.y)
    if (dy < 0.5 && ov > 1) return { overlap: ov, closeParallel: false, crossing: false }
    if (dy >= 0.5 && dy < minSeparation && ov > 4) return { overlap: 0, closeParallel: true, crossing: false }
    return { overlap: 0, closeParallel: false, crossing: false }
  }
  if (aV && cV) {
    const ov = overlap1D(a.y, b.y, c.y, d.y)
    const dx = Math.abs(a.x - c.x)
    if (dx < 0.5 && ov > 1) return { overlap: ov, closeParallel: false, crossing: false }
    if (dx >= 0.5 && dx < minSeparation && ov > 4) return { overlap: 0, closeParallel: true, crossing: false }
    return { overlap: 0, closeParallel: false, crossing: false }
  }
  if (aH && cV) {
    const cross = c.x > Math.min(a.x, b.x) + 1 && c.x < Math.max(a.x, b.x) - 1
      && a.y > Math.min(c.y, d.y) + 1 && a.y < Math.max(c.y, d.y) - 1
    return { overlap: 0, closeParallel: false, crossing: cross }
  }
  if (aV && cH) {
    const cross = a.x > Math.min(c.x, d.x) + 1 && a.x < Math.max(c.x, d.x) - 1
      && c.y > Math.min(a.y, b.y) + 1 && c.y < Math.max(a.y, b.y) - 1
    return { overlap: 0, closeParallel: false, crossing: cross }
  }
  return { overlap: 0, closeParallel: false, crossing: segmentsCross(a, b, c, d) }
}

function segmentSoftPenalty(a: Point, b: Point, existing: RoutedSegment[], current?: { edgeId: string; source: string; target: string }): number {
  if (!existing.length) return 0
  let penalty = 0
  for (const seg of existing) {
    if (current && seg.edgeId === current.edgeId) continue
    const rel = segmentOverlapAndCross(a, b, seg.a, seg.b)
    if (rel.overlap > 1) {
      // Allow brief trunk sharing at a shared endpoint; penalize unrelated collinear overlap heavily.
      const sharedEndpoint = current && (seg.source === current.source || seg.target === current.target)
      penalty += sharedEndpoint ? 12 + rel.overlap * 0.25 : overlapCost + rel.overlap * 2
    } else if (rel.closeParallel) {
      penalty += proximityCost
    } else if (rel.crossing) {
      penalty += crossCost
    }
  }
  return penalty
}

function pathSoftPenalty(points: Point[], existing: RoutedSegment[], current?: { edgeId: string; source: string; target: string }): number {
  if (!existing.length) return 0
  let total = 0
  for (let i = 1; i < points.length; i++) total += segmentSoftPenalty(points[i - 1]!, points[i]!, existing, current)
  return total
}

export function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  if (Math.abs(a.y - b.y) < epsilon) return a.y > r.y + epsilon && a.y < r.y + r.height - epsilon && Math.max(a.x, b.x) > r.x + epsilon && Math.min(a.x, b.x) < r.x + r.width - epsilon
  if (Math.abs(a.x - b.x) < epsilon) return a.x > r.x + epsilon && a.x < r.x + r.width - epsilon && Math.max(a.y, b.y) > r.y + epsilon && Math.min(a.y, b.y) < r.y + r.height - epsilon
  // Intersect a diagonal segment with the open rectangle. A corner touch or a
  // segment along the boundary does not enter its interior.
  let enter=0,leave=1
  for(const [axis,size]of [['x','width'],['y','height']] as const){
    const delta=b[axis]-a[axis],min=r[axis]+epsilon,max=r[axis]+r[size]-epsilon
    if(min>=max)return false
    if(Math.abs(delta)<epsilon){if(a[axis]<=min||a[axis]>=max)return false;continue}
    const first=(min-a[axis])/delta,last=(max-a[axis])/delta
    enter=Math.max(enter,Math.min(first,last));leave=Math.min(leave,Math.max(first,last))
    if(leave<=enter)return false
  }
  return leave>enter
}
export function simplifyPoints(input: Point[]): Point[] {
  const points: Point[] = []
  for (const p of input) {
    if (points.length && same(points.at(-1)!, p)) continue
    points.push(p)
    while (points.length >= 3) {
      const [a, b, c] = points.slice(-3) as [Point, Point, Point]
      const forward = (Math.abs(a.x - b.x) < epsilon && Math.abs(b.x - c.x) < epsilon && (b.y - a.y) * (c.y - b.y) >= 0)
        || (Math.abs(a.y - b.y) < epsilon && Math.abs(b.y - c.y) < epsilon && (b.x - a.x) * (c.x - b.x) >= 0)
      if (!forward) break
      points.splice(points.length - 2, 1)
    }
  }
  return points
}
const direction = (a: Point, b: Point) => Math.abs(a.y - b.y) < epsilon ? b.x > a.x ? 0 : 2 : b.y > a.y ? 1 : 3
export function routeCost(points: Point[]) {
  let result = 0
  for (let i = 1; i < points.length; i++) {
    result += distance(points[i - 1]!, points[i]!)
    if (i > 1 && direction(points[i - 2]!, points[i - 1]!) !== direction(points[i - 1]!, points[i]!)) result += bendCost
  }
  return result
}
function noReversals(points: Point[]) {
  for (let i = 2; i < points.length; i++) if ((direction(points[i - 2]!, points[i - 1]!) + 2) % 4 === direction(points[i - 1]!, points[i]!)) return false
  return true
}

function pointOnSegment(p: Point, a: Point, b: Point): boolean {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy
  if (len2 < 1e-8) return same(p, a)
  if (Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) > 1e-4 * Math.sqrt(len2)) return false
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2
  return t >= -1e-5 && t <= 1 + 1e-5
}

/** A deterministic A* over obstacle/terminal coordinates. Direction is part of the state to charge bends. */
function search(
  start: Point,
  target: Point,
  from: number,
  to: number,
  obstacles: Obstacle[],
  area: Rect,
  barriers: StrokeBarrier[] = [],
  existingSegments: RoutedSegment[] = [],
  currentEdge?: { edgeId: string; source: string; target: string },
): Point[] | undefined {
  if (same(start, target)) return [start]
  // Inject a bounded set of nearby parallel lanes around existing segments so edges can separate cleanly.
  const laneCoords = (axis: 'x' | 'y') => {
    if (!existingSegments.length) return [] as number[]
    const minX = Math.min(start.x, target.x) - 80, maxX = Math.max(start.x, target.x) + 80
    const minY = Math.min(start.y, target.y) - 80, maxY = Math.max(start.y, target.y) + 80
    const extra: number[] = []
    for (const seg of existingSegments) {
      if (currentEdge && seg.edgeId === currentEdge.edgeId) continue
      const sMinX = Math.min(seg.a.x, seg.b.x), sMaxX = Math.max(seg.a.x, seg.b.x)
      const sMinY = Math.min(seg.a.y, seg.b.y), sMaxY = Math.max(seg.a.y, seg.b.y)
      if (sMaxX < minX || sMinX > maxX || sMaxY < minY || sMinY > maxY) continue
      if (axis === 'x' && Math.abs(seg.a.x - seg.b.x) < epsilon) {
        extra.push(seg.a.x - laneSpacing, seg.a.x + laneSpacing)
      } else if (axis === 'y' && Math.abs(seg.a.y - seg.b.y) < epsilon) {
        extra.push(seg.a.y - laneSpacing, seg.a.y + laneSpacing)
      }
      if (extra.length >= 24) break
    }
    return extra
  }
  const coordinates = (axis: 'x' | 'y', size: 'width' | 'height') => [...new Set([
    area[axis], area[axis] + area[size], start[axis], target[axis],
    ...obstacles.flatMap(o => [o[axis], o[axis] + o[size]]),
    ...barriers.flatMap(s => [Math.min(s.a[axis], s.b[axis]) - clearance, Math.max(s.a[axis], s.b[axis]) + clearance]),
    ...laneCoords(axis),
  ])].filter(v => v >= area[axis] - epsilon && v <= area[axis] + area[size] + epsilon).sort((a, b) => a - b)
  const xs = coordinates('x', 'width'), ys = coordinates('y', 'height'), cols = xs.length, rows = ys.length
  const startIndex = ys.indexOf(start.y) * cols + xs.indexOf(start.x), targetIndex = ys.indexOf(target.y) * cols + xs.indexOf(target.x)
  const point = (index: number): Point => ({ x: xs[index % cols]!, y: ys[Math.floor(index / cols)]! })
  const key = (index: number, dir: number) => index * 4 + dir
  const initial = key(startIndex, from), costs = new Map([[initial, 0]]), previous = new Map<number, number>()
  const validity = new Map<number, boolean>(), segments = new Map<string, boolean>(), softCache = new Map<string, number>()
  function valid(index: number) {
    if (!validity.has(index)) {
      const p = point(index)
      validity.set(index, !obstacles.some(o => inside(p, o))
        && (index === startIndex || index === targetIndex || !barriers.some(s => pointOnSegment(p, s.a, s.b))))
    }
    return validity.get(index)!
  }
  function visible(a: number, b: number) {
    const id = `${Math.min(a, b)}-${Math.max(a, b)}`
    if (!segments.has(id)) segments.set(id, !obstacles.some(o => segmentHitsRect(point(a), point(b), o))&&!barriers.some(s=>segmentsCross(point(a),point(b),s.a,s.b)))
    return segments.get(id)!
  }
  function softCost(a: number, b: number) {
    if (!existingSegments.length) return 0
    const id = `${Math.min(a, b)}-${Math.max(a, b)}`
    if (!softCache.has(id)) softCache.set(id, segmentSoftPenalty(point(a), point(b), existingSegments, currentEdge))
    return softCache.get(id)!
  }
  interface Entry { key: number; score: number; value: number; order: number }
  const heap: Entry[] = []; let order = 0
  const before = (a: Entry, b: Entry) => a.score < b.score || (a.score === b.score && a.order < b.order)
  function push(entry: Entry) {
    heap.push(entry); let i = heap.length - 1
    while (i > 0) { const parent = Math.floor((i - 1) / 2); if (!before(heap[i]!, heap[parent]!)) break; [heap[i], heap[parent]] = [heap[parent]!, heap[i]!]; i = parent }
  }
  function pop() {
    const result = heap[0]!, last = heap.pop()!
    if (heap.length) {
      heap[0] = last; let i = 0
      while (true) {
        const left = i * 2 + 1, right = left + 1
        let next = i
        if (left < heap.length && before(heap[left]!, heap[next]!)) next = left
        if (right < heap.length && before(heap[right]!, heap[next]!)) next = right
        if (next === i) break
        [heap[i], heap[next]] = [heap[next]!, heap[i]!]; i = next
      }
    }
    return result
  }
  push({ key: initial, score: distance(start, target), value: 0, order: order++ })
  let visited = 0
  while (heap.length && visited++ < 30000) {
    const entry = pop()
    if (entry.value !== costs.get(entry.key)) continue
    const index = Math.floor(entry.key / 4), dir = entry.key % 4
    if (index === targetIndex && dir !== to) {
      const points: Point[] = []; let state: number | undefined = entry.key
      while (state !== undefined) { points.push(point(Math.floor(state / 4))); state = previous.get(state) }
      return points.reverse()
    }
    const x = index % cols, y = Math.floor(index / cols)
    const neighbors = [x < cols - 1 ? index + 1 : -1, y < rows - 1 ? index + cols : -1, x > 0 ? index - 1 : -1, y > 0 ? index - cols : -1]
    for (let d = 0; d < 4; d++) {
      const next = neighbors[d]!
      if (next < 0 || d === (dir + 2) % 4 || !valid(next) || !visible(index, next) || (next === targetIndex && d === to)) continue
      const value = entry.value + distance(point(index), point(next)) + (d !== dir ? bendCost : 0) + (next === targetIndex && d !== (to + 2) % 4 ? bendCost : 0) + softCost(index, next)
      const state = key(next, d)
      if (value >= (costs.get(state) ?? Infinity)) continue
      costs.set(state, value); previous.set(state, entry.key)
      push({ key: state, value, score: value + distance(point(next), target), order: order++ })
    }
  }
}

function lead(anchor: Point, dir: number, own: Obstacle, obstacles: Obstacle[], area: Rect, maxLength = Infinity,extra=10): Point | undefined {
  const horizontal = dir % 2 === 0, positive = dir === 0 || dir === 1, axis = horizontal ? 'x' : 'y', size = horizontal ? 'width' : 'height'
  const other = horizontal ? 'y' : 'x', otherSize = horizontal ? 'height' : 'width'
  const required = Math.max(0,positive ? own[axis] + own[size] - anchor[axis] : anchor[axis] - own[axis])
  let length = Math.min(required + extra, maxLength, positive ? area[axis] + area[size] - anchor[axis] : anchor[axis] - area[axis])
  for (const o of obstacles) {
    if (o.id === own.id || anchor[other] <= o[other] + epsilon || anchor[other] >= o[other] + o[otherSize] - epsilon) continue
    if (inside(anchor, o)) return
    const gap = positive ? o[axis] - anchor[axis] : anchor[axis] - o[axis] - o[size]
    if (gap >= -epsilon) length = Math.min(length, Math.max(0, gap))
  }
  if (length < required - epsilon) return
  const [dx, dy] = vectors[dir]!
  return { x: anchor.x + dx * length, y: anchor.y + dy * length }
}

export function routeEdge(
  doc: FigureDocument,
  edge: FigureEdge,
  fixed?: { source?: Point; target?: Point; area?: Rect; barriers?: StrokeBarrier[]; existingSegments?: RoutedSegment[] },
): EdgeRoute {
  const barriers = fixed?.barriers ?? [], crosses = (a: Point, b: Point) => barriers.some(s => segmentsCross(a, b, s.a, s.b))
  const existing = fixed?.existingSegments ?? []
  const currentRef = { edgeId: edge.id, source: edge.source, target: edge.target }
  const endpoint=(id:string):FigureNode=>{const o=findObject(doc,id)!;return 'kind'in o?o:{...o,parentId:o.parentId??'stage',kind:'rectangle',label:o.title,reconstruction:undefined}}
  const source=endpoint(edge.source),target=endpoint(edge.target)
  const [defaultSx, defaultSy] = anchor(source, edge.sourcePort), [defaultTx, defaultTy] = anchor(target, edge.targetPort)
  const start = fixed?.source ?? { x: defaultSx, y: defaultSy }, end = fixed?.target ?? { x: defaultTx, y: defaultTy }
  const sx = start.x, sy = start.y, tx = end.x, ty = end.y
  const from = directions[edge.sourcePort], to = directions[edge.targetPort]
  if(edge.routing==='curved'){
    const length=Math.max(32,Math.hypot(tx-sx,ty-sy)*.45)
    const control=(p:Point,side:Port,rotation=0)=>{const v=vectors[directions[side]]!,r=rotation*Math.PI/180;return{x:p.x+length*(v[0]*Math.cos(r)-v[1]*Math.sin(r)),y:p.y+length*(v[0]*Math.sin(r)+v[1]*Math.cos(r))}}
    const cubic:[Point,Point,Point,Point]=[start,control(start,edge.sourcePort,source.rotation),control(end,edge.targetPort,target.rotation),end]
    return{points:[start,end],cubic,status:'clear'}
  }
  const permitted = new Set([...ancestors(doc, source.id), ...ancestors(doc, target.id)])
  // An exposed interface represents its entire component. Collapse its hidden proxies and
  // internal geometry so another interface on the same boundary is not a false obstacle.
  const owners=new Set([source.interfaceFor,target.interfaceFor].filter((id):id is string=>!!id))
  const endpointId=(node:typeof source)=>node.interfaceFor?`interface:${node.interfaceFor}`:`node:${node.id}`
  // Inset labels and divider strokes belong to a terminal's visible body. Their
  // clearance must not block departure from that body's boundary. Keep partial
  // overlaps and annotations in other groups as real obstacles.
  const insetDecoration=(node:typeof source)=>[source,target].some(endpoint=>
    !endpoint.interfaceFor&&!['text','path','port'].includes(endpoint.kind)
    &&(node.kind==='text'||node.kind==='path'||node.kind==='rectangle'&&!node.label&&!node.description&&!node.structure
      &&!doc.edges.some(e=>e.source===node.id||e.target===node.id)
      &&(node.height<=2*(node.metricScale??1)&&node.width>=endpoint.width*.8||node.width<=2*(node.metricScale??1)&&node.height>=endpoint.height*.8))&&node.parentId===endpoint.parentId
    &&node.x>=endpoint.x-epsilon&&node.y>=endpoint.y-epsilon
    &&node.x+node.width<=endpoint.x+endpoint.width+epsilon
    &&node.y+node.height<=endpoint.y+endpoint.height+epsilon)
  const obstacle=(r:typeof source|FigureDocument['containers'][number],id:string)=>expand(r,id,edge.routing==='straight'?Math.max(.75*(r.metricScale??1),(r.visual?.strokeWidth??1.3*(r.metricScale??1))/2):edge.routing==='manual'?clearance*(edge.metricScale??1):clearance)
  const all:Obstacle[]=[
    // An unfilled open stroke has no opaque rectangular body. In particular a
    // long callout must not turn its empty bounding box into a false wall.
    ...doc.nodes.filter(n=>isVisible(doc,n.id)&&(n.kind!=='path'||n.path?.points.some(p=>p.close)||!!n.visual?.fill&&n.visual.fill!=='none')&&!n.interfaceFor&&!insetDecoration(n)&&(!owners.size||!ancestors(doc,n.id).some(id=>owners.has(id)))).map(n=>obstacle(n,`node:${n.id}`)),
    ...doc.containers.filter(c=>c.id!==source.id&&c.id!==target.id&&isVisible(doc,c.id)&&(!permitted.has(c.id)||c.role!=='component')&&(!owners.size||!ancestors(doc,c.id).some(id=>owners.has(id)))).map(c=>obstacle(permitted.has(c.id)?{...c,height:44*(c.metricScale??1)}:c,`container:${c.id}`)),
    obstacle(source,endpointId(source)),obstacle(target,endpointId(target)),
  ]
  const obstacles=[...new Map(all.map(o=>[o.id,o])).values()]
  const owner = doc.containers.find(c => c.id === commonContainer(doc, source.id, target.id))!, area = fixed?.area??contentBounds(owner)
  const sourceBox = obstacles.find(o=>o.id===endpointId(source))!,targetBox=obstacles.find(o=>o.id===endpointId(target))!
  if(edge.routing==='straight'){
    const points=[start,end],outward=(dir:number,a:Point,b:Point)=>(b.x-a.x)*vectors[dir]![0]+(b.y-a.y)*vectors[dir]![1]>epsilon
    if(!outward(from,start,end)||!outward(to,end,start))return{points,status:'blocked',reason:'直线未朝端口外侧连接，请调整端口、移动对象或切换折线避障。'}
    if(!inArea(start,area)||!inArea(end,area))return{points,status:'blocked',reason:'直线超出共同容器的内容区域，请调整布局。'}
    if(crosses(start,end)||obstacles.some(o=>o.id!==sourceBox.id&&o.id!==targetBox.id&&segmentHitsRect(start,end,o)))return{points,status:'blocked',reason:'直线与其他对象相交，请移动对象或切换折线避障。'}
    return{points,status:'clear'}
  }
  if(edge.routing==='manual'&&edge.manualRoute){
    const pins=edgeWaypointPoints(doc,edge),unique=(points:Point[])=>points.filter((p,i)=>!i||p.x!==points[i-1]!.x||p.y!==points[i-1]!.y)
    const connect=(points:Point[])=>orthogonalThroughPoints(points,edge.manualRoute!.direction)
    const limit=(terminal:Point,pin:Point,dir:number)=>((dir%2===0?pin.y===terminal.y:pin.x===terminal.x)&&(pin.x-terminal.x)*vectors[dir]![0]+(pin.y-terminal.y)*vectors[dir]![1]>0)?distance(terminal,pin):Infinity
    const first=lead(start,from,sourceBox,obstacles,area,limit(start,pins[0]!,from),10*(edge.metricScale??1)),last=lead(end,to,targetBox,obstacles,area,limit(end,pins.at(-1)!,to),10*(edge.metricScale??1))
    const fallback=connect([start,...pins,end])
    if(!first||!last)return{points:fallback,status:'blocked',reason:'指定折点的端口出线空间不足，请调整折点或端口。'}
    const middle=connect([first,...pins,last]),points=unique([start,...middle,end])
    if(!points.every(p=>inArea(p,area)))return{points,status:'blocked',reason:'指定折点路线超出共同容器的内容区域，请调整折点或扩大容器。'}
    if(!noReversals(simplifyPoints(points)))return{points,status:'blocked',reason:'指定折点使路线立即折返，请调整折点顺序或水平 / 垂直优先方向。'}
    const terminalClear=(a:Point,b:Point,ownId:string)=>!crosses(a,b)&&!obstacles.some(o=>o.id!==ownId&&segmentHitsRect(a,b,o))
    if(!terminalClear(start,first,sourceBox.id)||!terminalClear(last,end,targetBox.id)||middle.slice(1).some((p,i)=>crosses(middle[i]!,p)||obstacles.some(o=>segmentHitsRect(middle[i]!,p,o))))return{points,status:'blocked',reason:'指定折点路线与对象相交，请调整折点或切换自动避障；指定点未被替换。'}
    return{points,status:'clear'}
  }
  const facing = (from + 2) % 4 === to && (from === 0 ? tx > sx : from === 1 ? ty > sy : from === 2 ? sx > tx : sy > ty)
  const aligned = Math.abs(sx - tx) < epsilon || Math.abs(sy - ty) < epsilon
  if (facing && aligned && direction(start, end) === from && inArea(start, area) && inArea(end, area)
    && !crosses(start, end) && !obstacles.some(o => o.id !== sourceBox.id && o.id !== targetBox.id && segmentHitsRect(start, end, o))) {
    const direct = [start, end]
    if (!existing.length || pathSoftPenalty(direct, existing, currentRef) === 0) return { points: direct, status: 'clear' }
  }
  const half = (from % 2 === 0 ? Math.abs(tx - sx) : Math.abs(ty - sy)) / 2
  const required = clearance + (from % 2 === 0 && (source.kind === 'projection' || target.kind === 'projection') ? 9 : 0)
  const limit = facing && half >= required ? half : Infinity
  const first = lead(start, from, sourceBox, obstacles, area, limit)
  const last = lead(end, to, targetBox, obstacles, area, limit)
  const fallback = simplifyPoints([start, { x: (sx + tx) / 2, y: sy }, { x: (sx + tx) / 2, y: ty }, end])
  if (!first || !last||crosses(start,first)||crosses(last,end)) return { points: fallback, status: 'blocked', reason: '端口朝向缺少避障空间，请调整端口、移动对象或扩大容器。' }
  const clear = (points: Point[]) => points.every(p => inArea(p, area)) && points.slice(1).every((p, i) => !obstacles.some(o => segmentHitsRect(points[i]!, p, o))&&!crosses(points[i]!,p))
  const mx = (first.x + last.x) / 2, my = (first.y + last.y) / 2
  const rawCandidates: Point[][] = [
    [first, { x: last.x, y: first.y }, last],
    [first, { x: first.x, y: last.y }, last],
    [first, { x: mx, y: first.y }, { x: mx, y: last.y }, last],
    [first, { x: first.x, y: my }, { x: last.x, y: my }, last],
  ]
  if (existing.length) {
    for (const shift of [-laneSpacing, laneSpacing, -laneSpacing * 2, laneSpacing * 2]) {
      rawCandidates.push(
        [first, { x: mx + shift, y: first.y }, { x: mx + shift, y: last.y }, last],
        [first, { x: first.x, y: my + shift }, { x: last.x, y: my + shift }, last],
      )
    }
  }
  const fullScore = (pts: Point[]) => routeCost(pts) + pathSoftPenalty(pts, existing, currentRef)
  const candidates = rawCandidates
    .map(points => simplifyPoints(points))
    .filter(points => clear(points) && noReversals(simplifyPoints([start, ...points, end])))
    .map(points => simplifyPoints([start, ...points, end]))
  if (facing && aligned && direction(start, end) === from && inArea(start, area) && inArea(end, area)
    && !crosses(start, end) && !obstacles.some(o => o.id !== sourceBox.id && o.id !== targetBox.id && segmentHitsRect(start, end, o))) {
    candidates.push([start, end])
  }
  let best: Point[] | undefined
  if (candidates.length) {
    candidates.sort((a, b) => fullScore(a) - fullScore(b))
    best = candidates[0]!
    if (!existing.length || pathSoftPenalty(best, existing, currentRef) === 0) return { points: best, status: 'clear' }
  }
  const path = search(first, last, from, to, obstacles, area, barriers, existing, currentRef)
  if (path) {
    const searched = simplifyPoints([start, ...path, end])
    if (!best || fullScore(searched) < fullScore(best)) best = searched
  }
  if (best) return { points: best, status: 'clear' }
  return { points: fallback, status: 'blocked', reason: '未找到容器内的无碰撞折线路径，请调整布局或端口。' }
}

/** Spread multiple auto-orthogonal edges attached to the same side of a node or container. */
function computeSpreadAnchors(doc: FigureDocument): Map<string, { source?: Point; target?: Point }> {
  type Slot = { edge: FigureEdge; role: 'source' | 'target'; objectId: string; side: Port; peerCoord: number }
  const groups = new Map<string, Slot[]>()
  const objCenter = (id: string) => {
    const o = findObject(doc, id)
    return o ? { x: o.x + o.width / 2, y: o.y + o.height / 2 } : { x: 0, y: 0 }
  }
  const spreadableNodeKinds = new Set(['module', 'tokens', 'tensor', 'queue', 'rectangle', 'text', 'image', 'callout'])
  const canSpread = (id: string, side: Port) => {
    const o = findObject(doc, id)
    if (!o) return false
    if ('rotation' in o && o.rotation && Math.abs(o.rotation % 360) > 1e-4) return false
    if ('kind' in o && (o.socket || !spreadableNodeKinds.has(o.kind))) return false
    const span = side === 'left' || side === 'right' ? o.height : o.width
    return span >= 28
  }
  for (const edge of doc.edges) {
    if (edge.routing === 'manual' || edge.routing === 'straight' || edge.routing === 'curved') continue
    if (!isVisible(doc, edge.source) || !isVisible(doc, edge.target)) continue
    const sc = objCenter(edge.source), tc = objCenter(edge.target)
    if (canSpread(edge.source, edge.sourcePort)) {
      const k = `${edge.source}:${edge.sourcePort}`
      const peerCoord = edge.sourcePort === 'left' || edge.sourcePort === 'right' ? tc.y : tc.x
      groups.set(k, [...(groups.get(k) ?? []), { edge, role: 'source', objectId: edge.source, side: edge.sourcePort, peerCoord }])
    }
    if (canSpread(edge.target, edge.targetPort)) {
      const k = `${edge.target}:${edge.targetPort}`
      const peerCoord = edge.targetPort === 'left' || edge.targetPort === 'right' ? sc.y : sc.x
      groups.set(k, [...(groups.get(k) ?? []), { edge, role: 'target', objectId: edge.target, side: edge.targetPort, peerCoord }])
    }
  }
  const result = new Map<string, { source?: Point; target?: Point }>()
  for (const slots of groups.values()) {
    if (slots.length < 2) continue
    const first = slots[0]!
    const o = findObject(doc, first.objectId)!
    const verticalEdge = first.side === 'left' || first.side === 'right'
    const span = verticalEdge ? o.height : o.width
    const margin = Math.min(maxPortMargin, span * 0.18)
    const usable = span - margin * 2
    if (usable < (slots.length - 1) * minPortPitch) continue
    const step = Math.min(portPitch, usable / (slots.length - 1))
    const totalSpan = step * (slots.length - 1)
    const [baseX, baseY] = anchor(o, first.side)
    const ordered = [...slots].sort((a, b) => a.peerCoord - b.peerCoord || a.edge.id.localeCompare(b.edge.id))
    ordered.forEach((slot, i) => {
      const offset = -totalSpan / 2 + i * step
      const pt: Point = verticalEdge ? { x: baseX, y: Math.round((baseY + offset) * 10) / 10 } : { x: Math.round((baseX + offset) * 10) / 10, y: baseY }
      const entry = result.get(slot.edge.id) ?? {}
      entry[slot.role] = pt
      result.set(slot.edge.id, entry)
    })
  }
  return result
}

function estimateLabelBox(label: string, center: Point): Rect {
  const textWidth = [...label].reduce((sum, ch) => sum + 12 * (ch.codePointAt(0)! > 255 ? 1 : /[ilI.,:;!' ]/.test(ch) ? 0.35 : /[MW@]/.test(ch) ? 0.85 : 0.58), 0)
  const width = textWidth + 16, height = 24
  return { x: center.x - width / 2, y: center.y - height / 2, width, height }
}

function rectsOverlap(a: Rect, b: Rect, pad = 1): boolean {
  return a.x < b.x + b.width + pad && a.x + a.width + pad > b.x && a.y < b.y + b.height + pad && a.y + a.height + pad > b.y
}

function boxHitsBorder(box: Rect, container: Rect): boolean {
  const stroke = 2
  const edges: [Point, Point][] = [
    [{ x: container.x, y: container.y }, { x: container.x + container.width, y: container.y }],
    [{ x: container.x, y: container.y + container.height }, { x: container.x + container.width, y: container.y + container.height }],
    [{ x: container.x, y: container.y }, { x: container.x, y: container.y + container.height }],
    [{ x: container.x + container.width, y: container.y }, { x: container.x + container.width, y: container.y + container.height }],
  ]
  const inflated: Rect = { x: box.x - stroke, y: box.y - stroke, width: box.width + stroke * 2, height: box.height + stroke * 2 }
  return edges.some(([a, b]) => segmentHitsRect(a, b, inflated))
}

function placeEdgeLabels(doc: FigureDocument, routes: FigureRoutes): void {
  const labeled = doc.edges.filter(e => e.label && isVisible(doc, e.source) && isVisible(doc, e.target))
  if (!labeled.length) return
  const nodeBoxes: Rect[] = doc.nodes
    .filter(n => isVisible(doc, n.id) && n.kind !== 'port' && (n.kind !== 'path' || n.path?.points.some(p => p.close)))
    .map(n => ({ x: n.x, y: n.y, width: n.width, height: n.height }))
  const containerFrames: Rect[] = doc.containers
    .filter(c => c.id !== 'stage' && isVisible(doc, c.id) && c.visual?.stroke !== 'none')
    .map(c => ({ x: c.x, y: c.y, width: c.width, height: c.height }))
  const containerTitles: Rect[] = doc.containers
    .filter(c => isVisible(doc, c.id) && c.role !== 'component' && !c.titleDetached)
    .map(c => ({ x: c.x + 8, y: c.y + 4, width: Math.min(c.width - 16, Math.max(80, c.title.length * 14)), height: 34 }))
  const placedLabels: Rect[] = []
  const visibleEdgeIds = new Set(doc.edges.filter(e => isVisible(doc, e.source) && isVisible(doc, e.target)).map(e => e.id))
  const allSegments: { edgeId: string; a: Point; b: Point }[] = []
  for (const [edgeId, route] of routes) {
    if (!visibleEdgeIds.has(edgeId)) continue
    for (let i = 1; i < route.points.length; i++) allSegments.push({ edgeId, a: route.points[i - 1]!, b: route.points[i]! })
  }
  const canvasArea: Rect = { x: 2, y: 2, width: doc.canvas.width - 4, height: doc.canvas.height - 4 }

  for (const edge of labeled) {
    const route = routes.get(edge.id)
    if (!route) continue
    if (edge.labelPosition !== undefined) {
      const pt = routePoint(route, edge.labelPosition)
      placedLabels.push(estimateLabelBox(edge.label!, pt))
      continue
    }
    const candidates: { pt: Point; bias: number }[] = []
    for (const [pos, bias] of [[0.5, 0], [0.42, 4], [0.58, 4], [0.32, 9], [0.68, 9], [0.22, 16], [0.78, 16]] as const) {
      const p = routePoint(route, pos)
      candidates.push({ pt: p, bias })
    }
    // Also propose midpoints of each orthogonal segment and slight perpendicular offsets.
    if (!route.cubic && route.points.length >= 2) {
      for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1]!, b = route.points[i]!
        const len = distance(a, b)
        if (len < 24) continue
        const mid: Point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        candidates.push({ pt: mid, bias: 2 })
        if (Math.abs(a.y - b.y) < epsilon) {
          candidates.push({ pt: { x: mid.x, y: mid.y - 16 }, bias: 12 }, { pt: { x: mid.x, y: mid.y + 16 }, bias: 12 })
        } else if (Math.abs(a.x - b.x) < epsilon) {
          candidates.push({ pt: { x: mid.x + 18, y: mid.y }, bias: 14 }, { pt: { x: mid.x - 18, y: mid.y }, bias: 14 })
        }
      }
    }
    let bestPt = candidates[0]!.pt
    let bestScore = Infinity
    for (const cand of candidates) {
      const box = estimateLabelBox(edge.label!, cand.pt)
      let score = cand.bias
      if (box.x < canvasArea.x || box.y < canvasArea.y || box.x + box.width > canvasArea.x + canvasArea.width || box.y + box.height > canvasArea.y + canvasArea.height) score += 500
      for (const n of nodeBoxes) if (rectsOverlap(box, n, 2)) score += 260
      for (const t of containerTitles) if (rectsOverlap(box, t, 2)) score += 180
      for (const l of placedLabels) if (rectsOverlap(box, l, 2)) score += 220
      for (const f of containerFrames) if (boxHitsBorder(box, f)) score += 110
      for (const seg of allSegments) if (seg.edgeId !== edge.id && segmentHitsRect(seg.a, seg.b, box)) score += 140
      if (score < bestScore) {
        bestScore = score
        bestPt = cand.pt
        if (score === 0) break
      }
    }
    route.labelPoint = bestPt
    placedLabels.push(estimateLabelBox(edge.label!, bestPt))
  }
}

/** Detect trunk split/merge junctions when edges sharing an endpoint overlap on their first or last segment. */
function collectBusJunctions(doc: FigureDocument, routes: FigureRoutes): void {
  const byEndpoint = new Map<string, { edge: FigureEdge; route: EdgeRoute; fromEnd: boolean }[]>()
  for (const edge of doc.edges) {
    if (!isVisible(doc, edge.source) || !isVisible(doc, edge.target)) continue
    const route = routes.get(edge.id)
    if (!route || route.status !== 'clear' || route.cubic || route.points.length < 3) continue
    const sk = `s:${edge.source}:${edge.sourcePort}`, tk = `t:${edge.target}:${edge.targetPort}`
    byEndpoint.set(sk, [...(byEndpoint.get(sk) ?? []), { edge, route, fromEnd: false }])
    byEndpoint.set(tk, [...(byEndpoint.get(tk) ?? []), { edge, route, fromEnd: true }])
  }
  for (const group of byEndpoint.values()) {
    if (group.length < 2) continue
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const A = group[i]!, B = group[j]!
        const pa = A.fromEnd ? [...A.route.points].reverse() : A.route.points
        const pb = B.fromEnd ? [...B.route.points].reverse() : B.route.points
        if (!same(pa[0]!, pb[0]!)) continue
        const a1 = pa[1]!, b1 = pb[1]!
        if (direction(pa[0]!, a1) !== direction(pb[0]!, b1)) continue
        const da = distance(pa[0]!, a1), db = distance(pb[0]!, b1)
        const split = da <= db ? a1 : b1
        if (distance(pa[0]!, split) < 6) continue
        if (Math.abs(da - db) < 0.5 && pa.length >= 3 && pb.length >= 3 && direction(a1, pa[2]!) === direction(b1, pb[2]!)) continue
        const targetRoute = da <= db ? A.route : B.route
        const list = targetRoute.junctions ?? []
        if (!list.some(p => same(p, split))) {
          list.push(split)
          targetRoute.junctions = list
        }
      }
    }
  }
}

export function edgeLabelPosition(edge: FigureEdge, route: EdgeRoute): Point {
  if (edge.labelPosition !== undefined) return routePoint(route, edge.labelPosition)
  return route.labelPoint ?? routePoint(route, 0.5)
}

export function routeFigure(doc: FigureDocument): FigureRoutes {
  const routes: FigureRoutes = new Map()
  if (!doc.edges.length) return routes
  const spread = computeSpreadAnchors(doc)
  const existingByContainer = new Map<string, RoutedSegment[]>()
  const edgeSpan = (e: FigureEdge) => {
    const a = findObject(doc, e.source), b = findObject(doc, e.target)
    if (!a || !b) return 0
    return Math.abs(a.x + a.width / 2 - (b.x + b.width / 2)) + Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))
  }
  // Route manual/straight/curved edges first as fixed context, then shortest auto-orthogonal edges first.
  const order = [...doc.edges].sort((a, b) => {
    const fixedA = a.routing === 'manual' || a.routing === 'straight' || a.routing === 'curved' ? 0 : 1
    const fixedB = b.routing === 'manual' || b.routing === 'straight' || b.routing === 'curved' ? 0 : 1
    return fixedA - fixedB || edgeSpan(a) - edgeSpan(b) || a.id.localeCompare(b.id)
  })
  for (const edge of order) {
    const visible = isVisible(doc, edge.source) && isVisible(doc, edge.target)
    const containerId = commonContainer(doc, edge.source, edge.target)
    const existingSegments = visible ? (existingByContainer.get(containerId) ?? []) : []
    const anchors = visible ? spread.get(edge.id) : undefined
    let route = routeEdge(doc, edge, anchors || existingSegments.length ? { ...anchors, existingSegments } : undefined)
    // If port spreading caused a blocked port in a tight spot, gracefully fall back to the default midpoint anchor.
    if (anchors && route.status === 'blocked') {
      const fallbackRoute = routeEdge(doc, edge, existingSegments.length ? { existingSegments } : undefined)
      if (fallbackRoute.status === 'clear') route = fallbackRoute
    }
    routes.set(edge.id, route)
    if (visible && route.status === 'clear' && !route.cubic) {
      for (let i = 1; i < route.points.length; i++) {
        existingSegments.push({ edgeId: edge.id, source: edge.source, target: edge.target, a: route.points[i - 1]!, b: route.points[i]! })
      }
      existingByContainer.set(containerId, existingSegments)
    }
  }
  collectBusJunctions(doc, routes)
  placeEdgeLabels(doc, routes)
  return routes
}

/** Summarize routing congestion (blocked edges, collinear overlaps, crossings, crowded labels) for layout feedback. */
export function analyzeRouteCrowding(doc: FigureDocument, routes: FigureRoutes = routeFigure(doc)): RouteCrowdingSummary {
  let blocked = 0, overlaps = 0, crossings = 0, crowdedLabels = 0, maxCrowdedLabelW = 0
  const segments: RoutedSegment[] = []
  const nodeBoxes: Rect[] = doc.nodes
    .filter(n => isVisible(doc, n.id) && n.kind !== 'port' && n.kind !== 'path')
    .map(n => ({ x: n.x, y: n.y, width: n.width, height: n.height }))
  for (const edge of doc.edges) {
    if (!isVisible(doc, edge.source) || !isVisible(doc, edge.target)) continue
    const route = routes.get(edge.id)
    if (!route) continue
    if (route.status === 'blocked') blocked++
    if (!route.cubic) {
      for (let i = 1; i < route.points.length; i++) {
        segments.push({ edgeId: edge.id, source: edge.source, target: edge.target, a: route.points[i - 1]!, b: route.points[i]! })
      }
    }
    if (edge.label) {
      const box = estimateLabelBox(edge.label, edgeLabelPosition(edge, route))
      if (nodeBoxes.some(n => rectsOverlap(box, n, 1))) {
        crowdedLabels++
        maxCrowdedLabelW = Math.max(maxCrowdedLabelW, Math.ceil(box.width + 12))
      }
    }
  }
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const A = segments[i]!, B = segments[j]!
      if (A.edgeId === B.edgeId) continue
      const rel = segmentOverlapAndCross(A.a, A.b, B.a, B.b)
      const sharedEndpoint = A.source === B.source || A.target === B.target
      if (rel.overlap > 12 && !sharedEndpoint) overlaps++
      else if (rel.crossing) crossings++
    }
  }
  const score = blocked * 1000 + overlaps * 40 + crowdedLabels * 25 + crossings * 5
  return { blocked, overlaps, crossings, crowdedLabels, score, ...(maxCrowdedLabelW ? { suggestedGap: maxCrowdedLabelW } : {}) }
}
export function routePath(route: EdgeRoute,cornerRadius=6): string {
  if(route.cubic){const [a,b,c,d]=route.cubic;return `M${a.x} ${a.y} C${b.x} ${b.y} ${c.x} ${c.y} ${d.x} ${d.y}`}
  const points = simplifyPoints(route.points)
  if (!points.length) return ''
  let path = `M${points[0]!.x} ${points[0]!.y}`
  for (let i=1;i<points.length;i++) {
    const current=points[i]!,previous=points[i-1]!,next=points[i+1]
    if (cornerRadius>0 && next && direction(previous,current)!==direction(current,next)) {
      const radius=Math.min(cornerRadius,distance(previous,current)/2,distance(current,next)/2)
      const a={x:current.x+(previous.x-current.x)*radius/distance(previous,current),y:current.y+(previous.y-current.y)*radius/distance(previous,current)}
      const b={x:current.x+(next.x-current.x)*radius/distance(current,next),y:current.y+(next.y-current.y)*radius/distance(current,next)}
      path+=` L${a.x} ${a.y} Q${current.x} ${current.y} ${b.x} ${b.y}`
    } else path+=` L${current.x} ${current.y}`
  }
  return path
}

/** Arc-length position along a polyline or a sampled cubic, including endpoint tangents. */
export function routePoint(route:EdgeRoute,position=.5):Point {
  const cubic=route.cubic
  const evaluate=(t:number):Point=>{const [a,b,c,d]=cubic!,u=1-t;return{x:u*u*u*a.x+3*u*u*t*b.x+3*u*t*t*c.x+t*t*t*d.x,y:u*u*u*a.y+3*u*u*t*b.y+3*u*t*t*c.y+t*t*t*d.y}}
  const points=cubic?Array.from({length:129},(_,i)=>evaluate(i/128)):route.points
  const lengths=points.slice(1).map((p,i)=>Math.hypot(p.x-points[i]!.x,p.y-points[i]!.y)),total=lengths.reduce((a,b)=>a+b,0)
  let remaining=total*Math.max(0,Math.min(1,position))
  for(let i=0;i<lengths.length;i++){const length=lengths[i]!;if(remaining<=length){const t=length?remaining/length:0,a=points[i]!,b=points[i+1]!;return{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t}}remaining-=length}
  return points.at(-1)??{x:0,y:0}
}
