import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {effectScope} from 'vue'
import {createEditor} from '../composables/useEditor'
import {anchor,clone,createBlank,parseDocument,nodeKinds,type FigureDocument,type NodeKind} from './model'
import {moveObjects,resizeObject,reorderZOrder,rotatedBounds} from './geometry'
import {exportSvg} from './svg'
import {routeEdge,routePath,routePoint} from './routing'
import {copyObjects,pasteObjects} from './selectionClipboard'
import {snapSelection} from './alignmentSnap'
import {setEdgeWaypointFrame,edgeWaypointPoints} from './edgeWaypoints'

function fixture():FigureDocument {
  const doc=createBlank();doc.canvas={width:1200,height:800};Object.assign(doc.containers[0]!,{x:0,y:0,width:1200,height:800,titleDetached:true,visual:{fill:'none',stroke:'none'}})
  doc.style={preset:'precise',accent:'blue',roughness:0,seed:1}
  doc.nodes=[{id:'a',parentId:'stage',kind:'rectangle',label:'Alpha',x:100,y:200,width:100,height:60},{id:'b',parentId:'stage',kind:'rectangle',label:'Beta',x:400,y:300,width:100,height:60},{id:'c',parentId:'stage',kind:'rectangle',label:'Gamma',x:800,y:500,width:100,height:60}]
  doc.edges=[{id:'ab',source:'a',target:'b',sourcePort:'right',targetPort:'left'}]
  return parseDocument(doc)
}
let scope:ReturnType<typeof effectScope>
beforeEach(()=>{scope=effectScope();vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>undefined})})
afterEach(()=>{scope.stop();vi.unstubAllGlobals()})
const editor=()=>scope.run(()=>createEditor({read:fixture,save:()=>true}))!

describe('professional diagram model and SVG',()=>{
  it('preserves legacy documents and round-trips optional fields without inventing defaults',()=>{
    const doc=fixture();expect(nodeKinds).toHaveLength(22);expect(parseDocument(doc).nodes[0]).not.toHaveProperty('rotation')
    Object.assign(doc.nodes[0]!,{rotation:-45,locked:true,visible:false,visual:{shadow:true}});Object.assign(doc.containers[0]!,{rotation:15,locked:true,visible:true});Object.assign(doc.edges[0]!,{routing:'curved',label:'Accept',labelPosition:.8})
    expect(parseDocument(doc)).toEqual(doc)
    for(const rotation of [-361,361,Infinity])expect(()=>parseDocument({...doc,nodes:[{...doc.nodes[0]!,rotation},...doc.nodes.slice(1)]})).toThrow()
    expect(()=>parseDocument({...doc,edges:[{...doc.edges[0]!,label:'a'.repeat(121)}]})).toThrow()
    expect(()=>parseDocument({...doc,edges:[{...doc.edges[0]!,labelPosition:.95}]})).toThrow()
  })
  it.each(['cylinder','hexagon','parallelogram','triangle','callout','document'] as NodeKind[])('renders %s with editable text and explicit paint',kind=>{
    const doc=fixture();Object.assign(doc.nodes[0]!,{kind,visual:{fill:'#abcdef',stroke:'#123456',strokeWidth:2,opacity:.6,dash:[5,3],radius:6,shadow:true},rotation:30})
    const svg=exportSvg(doc);expect(svg).toContain(`data-shape="${kind}"`);expect(svg).toContain('rotate(30 150 230)');expect(svg).toContain('ff-drop-shadow');expect(svg).toContain('filter="url(#ff-drop-shadow)"');expect(svg).toContain('fill="#abcdef"');expect(svg).toContain('opacity="0.6"');expect(svg).toContain('stroke-dasharray="5 3"');expect(svg).toContain('Alpha')
  })
  it('hides endpoints and descendants without showing their connectors',()=>{
    const doc=fixture();doc.nodes[0]!.visible=false;let svg=exportSvg(doc)
    expect(svg).not.toContain('data-object-id="a"');expect(svg).not.toContain('data-edge-id="ab"')
    doc.containers[0]!.visible=false;svg=exportSvg(doc);expect(svg).not.toContain('data-object-id=');expect(svg).not.toContain('data-container-id=')
  })
  it('uses outward rotated cubic tangents and SVG auto-oriented arrowheads',()=>{
    const doc=fixture(),edge=doc.edges[0]!;edge.routing='curved';doc.nodes[0]!.rotation=90
    expect(anchor(doc.nodes[0]!,'right')).toEqual([150,280])
    const route=routeEdge(doc,edge),[a,c1,c2,b]=route.cubic!
    expect(c1.x).toBeCloseTo(a.x);expect(c1.y).toBeGreaterThan(a.y);expect(c2.x).toBeLessThan(b.x);expect(c2.y).toBe(b.y)
    expect(routePath(route)).toContain(' C');const svg=exportSvg(doc);expect(svg).toContain('orient="auto"');expect(svg).toContain('marker-end=')
    expect(rotatedBounds(doc.nodes[0]!).width).toBeCloseTo(60);expect(rotatedBounds(doc.nodes[0]!).height).toBeCloseTo(100)
  })
  it.each(['orthogonal','straight','curved','manual'] as const)('places escaped semantic labels on %s routes',routing=>{
    const doc=fixture(),edge=doc.edges[0]!;edge.label='A < B & C';edge.labelPosition=.3
    if(routing==='manual')setEdgeWaypointFrame(doc,edge,[{x:300,y:230},{x:300,y:330}],'horizontal');else edge.routing=routing
    const route=routeEdge(doc,edge),at=routePoint(route,.3),svg=exportSvg(doc)
    expect(Number.isFinite(at.x+at.y)).toBe(true);expect(svg).toContain('data-edge-label="ab"');expect(svg).toContain('A &lt; B &amp; C');expect(svg).toContain(`x="${at.x}"`)
    expect(routePoint(route,0)).toEqual(route.points[0]);expect(routePoint(route,1).x).toBeCloseTo(route.points.at(-1)!.x)
  })
  it('accepts and routes container endpoints',()=>{
    const doc=fixture();doc.containers.push({id:'group',parentId:'stage',role:'component',title:'Group',x:650,y:200,width:180,height:140});doc.edges[0]!.target='group'
    expect(()=>parseDocument(doc)).not.toThrow();expect(routeEdge(doc,doc.edges[0]!).points.at(-1)).toEqual({x:650,y:270})
  })
})

describe('selection, locks, clipboard and history',()=>{
  it('prevents moving, resizing and deleting locked objects or a parent containing them',()=>{
    const e=editor();e.toggleLocked(['a']);const old=clone(e.figure.value.nodes[0]!);moveObjects(e.figure.value,['a'],20,20);resizeObject(e.figure.value,'a',150,90);expect(e.figure.value.nodes[0]).toEqual(old)
    e.select('a');e.deleteSelection();expect(e.figure.value.nodes[0]).toEqual(old);e.select('stage');e.deleteSelection();expect(e.figure.value.nodes).toHaveLength(3)
    e.toggleLocked(['a']);e.select('a');e.deleteSelection();expect(e.figure.value.nodes.some(n=>n.id==='a')).toBe(false);e.undo();expect(e.figure.value.nodes).toHaveLength(3)
  })
  it('supports all four stable z-order operations for nodes and containers',()=>{
    const doc=fixture();reorderZOrder(doc,['a','b'],'front');expect(doc.nodes.map(n=>n.id)).toEqual(['c','a','b']);reorderZOrder(doc,['a','b'],'back');expect(doc.nodes.map(n=>n.id)).toEqual(['a','b','c']);reorderZOrder(doc,['a'],'forward');expect(doc.nodes.map(n=>n.id)).toEqual(['b','a','c']);reorderZOrder(doc,['a'],'backward');expect(doc.nodes.map(n=>n.id)).toEqual(['a','b','c'])
    doc.containers.push(...['g1','g2','g3'].map((id,i)=>({id,parentId:'stage',role:'component' as const,title:id,x:50+i*200,y:600,width:120,height:80})));reorderZOrder(doc,['g1'],'front');expect(doc.containers.map(c=>c.id)).toEqual(['stage','g2','g3','g1']);reorderZOrder(doc,['g1'],'back');expect(doc.containers[1]!.id).toBe('g1')
  })
  it('deep clones internal connectors with fresh IDs and retains external references only in originals',()=>{
    const doc=fixture();setEdgeWaypointFrame(doc,doc.edges[0]!,[{x:300,y:230}],'horizontal');const original=clone(doc),clip=copyObjects(doc,['a','b']),ids=pasteObjects(doc,clip)
    expect(ids).toHaveLength(2);expect(doc.nodes).toHaveLength(5);expect(doc.edges).toHaveLength(2);expect(doc.edges[1]).toMatchObject({source:ids[0],target:ids[1]});expect(edgeWaypointPoints(doc,doc.edges[1]!)).toEqual([{x:320,y:250}]);expect(doc.nodes[3]!.x).toBe(120);doc.nodes[3]!.label='Copy';expect(doc.nodes.slice(0,3)).toEqual(original.nodes);expect(()=>parseDocument(doc)).not.toThrow()
  })
  it('duplicates subtrees with reparented descendants and supports copy/paste/style undo',()=>{
    const e=editor();e.selectedIds.value=['a','b'];const original=clone(e.figure.value);const ids=e.duplicateSelection();expect(e.selectedIds.value).toEqual(ids);expect(e.figure.value.edges).toHaveLength(2);e.undo();expect(e.figure.value).toEqual(original)
    e.selectedIds.value=['a','b'];e.copySelection();e.pasteSelection();const first=e.figure.value.nodes.find(n=>n.id===e.selectedIds.value[0])!;expect(first.x).toBe(120);e.pasteSelection();expect(e.figure.value.nodes.find(n=>n.id===e.selectedIds.value[0])!.x).toBe(140)
    e.select('a');e.update(doc=>{doc.nodes[0]!.visual={shadow:true,fill:'#abcdef'}});e.copyStyle();e.select('b');e.pasteStyle();expect(e.selectedNode.value!.visual).toEqual({shadow:true,fill:'#abcdef'});e.undo();expect(e.figure.value.nodes.find(n=>n.id==='b')!.visual).toBeUndefined()
    const doc=fixture();doc.containers.push({id:'g',parentId:'stage',role:'component',title:'G',x:80,y:180,width:150,height:120});doc.nodes[0]!.parentId='g';const copied=pasteObjects(doc,copyObjects(doc,['g']),{x:200,y:0});expect(doc.nodes.at(-1)!.parentId).toBe(copied[0]);expect(doc.nodes.at(-1)!.x).toBe(300);expect(()=>parseDocument(doc)).not.toThrow()
  })
  it('edits rotation, visibility and connector settings through undoable actions',()=>{
    const e=editor();e.setRotation('a',45);expect(e.figure.value.nodes[0]!.rotation).toBe(45);e.undo();expect(e.figure.value.nodes[0]!.rotation).toBeUndefined();e.toggleVisible(['a']);expect(e.figure.value.nodes[0]!.visible).toBe(false);e.toggleVisible(['a']);expect(e.figure.value.nodes[0]!.visible).toBe(true)
    e.updateEdgeLabel('ab','Success',.7);e.setEdgeRouting('ab','manual');expect(e.figure.value.edges[0]!.manualRoute).toBeDefined();e.setEdgeRouting('ab','curved');expect(e.figure.value.edges[0]).toMatchObject({routing:'curved',label:'Success',labelPosition:.7});expect(e.figure.value.edges[0]!.manualRoute).toBeUndefined()
  })
  it('copies default object styles and edge appearance without retaining old overrides',()=>{const e=editor();e.select('a');e.copyStyle();e.update(doc=>{doc.nodes[1]!.visual={fill:'#ff0000',shadow:true}});e.select('b');e.pasteStyle();expect(e.selectedNode.value!.visual).toEqual({});e.select('ab');e.update(doc=>{doc.edges[0]!.appearance={stroke:'#123456',strokeWidth:3}});e.copyStyle();e.connectObjects('b','c','right','left');e.select(e.figure.value.edges.at(-1)!.id);e.pasteStyle();expect(e.selectedEdge.value!.appearance).toEqual({stroke:'#123456',strokeWidth:3})})
  it('commits Alt-drag cloning as one undoable gesture',()=>{const e=editor(),before=clone(e.figure.value);e.beginDrag();const ids=e.duplicateSelection(['a'],{x:0,y:0},true);e.moveSelection(40,10);e.endDrag();expect(e.figure.value.nodes.find(n=>n.id===ids[0])!.x).toBe(140);expect(e.past.value).toHaveLength(1);e.undo();expect(e.figure.value).toEqual(before)})
  it('quick-adds in a direction and creates connections atomically',()=>{
    const e=editor();e.quickAdd('a','right');const n=e.selectedNode.value!;expect(n.x).toBe(260);expect(e.figure.value.edges.at(-1)).toMatchObject({source:'a',target:n.id,sourcePort:'right',targetPort:'left'});e.undo();expect(e.figure.value.nodes).toHaveLength(3);expect(e.figure.value.edges).toHaveLength(1)
  })
})

describe('equal spacing and optional grid snapping',()=>{
  it('snaps between siblings and beyond an equal-gap pair on either axis',()=>{
    const doc=fixture();Object.assign(doc.nodes[0]!,{x:100,y:200});Object.assign(doc.nodes[1]!,{x:400,y:200});Object.assign(doc.nodes[2]!,{x:700,y:200})
    const middle=snapSelection(doc,['c'],{x:252,y:200,width:100,height:60});expect(middle.x).toBe(250);expect(middle.spacingGuides).toHaveLength(2);expect(middle.spacingGuides.map(g=>g.distance)).toEqual([50,50])
    const after=snapSelection(doc,['c'],{x:703,y:200,width:100,height:60});expect(after.x).toBe(700);expect(after.spacingGuides.map(g=>g.distance)).toEqual([200,200])
    Object.assign(doc.nodes[1]!,{x:100,y:500});const vertical=snapSelection(doc,['c'],{x:100,y:352,width:100,height:60});expect(vertical.y).toBe(350);
  })
  it('leaves free dragging unchanged and snaps to 10px only when requested',()=>{
    const doc=fixture(),wanted={x:633,y:413,width:100,height:60};expect(snapSelection(doc,['a'],wanted).x).toBe(633);expect(snapSelection(doc,['a'],wanted,5,true)).toMatchObject({x:630,y:410});doc.nodes[1]!.visible=false;expect(snapSelection(doc,['a'],{...wanted,x:402,y:300}).guides).toHaveLength(0)
  })
})
