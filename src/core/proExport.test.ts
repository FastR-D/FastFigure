import {afterEach,describe,expect,it,vi} from 'vitest'
import {createBlank,clone} from './model'
import {exportSvg,exportPublicationSvg} from './svg'
import {exportSelection} from './exportOptions'
import {pngSize,exportPng,copySvg,copyPng,printVectorPdf} from './export'
import {rasterizeFigure} from './figureRaster'
// Vitest stubs CSS modules. Use the same local font declarations as the print window.
vi.mock('../styles/fonts.css?raw',async()=>({
  default:(await import('node:fs')).readFileSync(new URL('../styles/fonts.css',import.meta.url),'utf8'),
}))
function fixture(){const doc=createBlank();doc.containers[0]!.visual={fill:'none',stroke:'none'};doc.containers[0]!.titleDetached=true;doc.nodes=[{id:'a',parentId:'stage',kind:'rectangle' as const,label:'Selected',x:100,y:200,width:100,height:60},{id:'b',parentId:'stage',kind:'rectangle' as const,label:'Other',x:400,y:200,width:100,height:60}];doc.edges=[{id:'e',source:'a',target:'b',sourcePort:'right',targetPort:'left'}];return doc}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})
describe('professional export',()=>{
  it('omits unpainted imported text but keeps visible outlines in the publication copy',()=>{
    const doc=fixture()
    for(const [id,label,visual] of [
      ['clear-fill','Private note',{fillOpacity:0}],
      ['clear-outline','Hidden outline',{fill:'none',stroke:'#000000',strokeOpacity:0}],
      ['outline','Visible outline',{fillOpacity:0,stroke:'#000000'}],
    ] as const){
      doc.nodes.push({...doc.nodes[0]!,id,kind:'text',label,visual,textLayout:{x:0,y:.5,matrix:[1,0,0,1]}})
    }
    const publicSvg=exportPublicationSvg(doc)
    expect(publicSvg).not.toMatch(/Private note|Hidden outline/)
    expect(publicSvg).toContain('Visible outline')
    expect(exportSvg(doc)).toContain('Private note')
  })
  it('keeps printable geometry in the submission copy, without editor fields or private layers',()=>{
    const doc=fixture()
    doc.publication={version:1,widthMm:90,minFontPt:8,minStrokePt:.25,showTitle:false}
    doc.title='Private filename'
    doc.nodes.push({...doc.nodes[1]!,id:'hidden',label:'Internal note',visible:false})
    doc.nodes.push({...doc.nodes[1]!,id:'transparent',label:'Invisible caption',visual:{opacity:0}})
    doc.edges[0]!.id='private-edge'
    doc.edges[0]!.appearance={stroke:'#ff3344'}
    const before=clone(doc),svg=exportPublicationSvg(doc)
    expect(svg).toContain('width="90mm" height="55.8mm"')
    expect(svg).toContain('Selected')
    expect(svg).not.toMatch(/metadata|data-|<title|Private filename|Internal note|Invisible caption|private-edge/)
    const marker=/marker-end="url\(#([^)]+)\)"/.exec(svg)
    expect(marker).toBeTruthy()
    expect(svg).toContain('id="'+marker![1]+'"')
    expect(exportPublicationSvg(doc,{selectedIds:['a'],transparent:true})).not.toMatch(/mm"|Other|metadata/)
    expect(exportSvg(doc)).toContain('Internal note')
    expect(doc).toEqual(before)
  })
  it('crops selected objects with 16px padding, omits unselected paint and includes internal edges',()=>{
    const doc=fixture(),before=clone(doc),options={selectedIds:['a']},svg=exportSvg(doc,options)
    expect(exportSelection(doc,options).frame).toEqual({x:84,y:184,width:132,height:92});expect(svg).toContain('viewBox="84 184 132 92"');expect(svg).toContain('data-object-id="a"');expect(svg).not.toContain('data-object-id="b"');expect(svg).not.toContain('data-container-id="stage"');expect(svg).not.toContain('data-edge-id="e"');expect(exportSvg(doc,{selectedIds:['a','b']})).toContain('data-edge-id="e"');expect(doc).toEqual(before)
    doc.nodes[0]!.rotation=90;expect(exportSelection(doc,options).frame.width).toBeCloseTo(92)
  })
  it('includes long connector labels in a selected crop',()=>{const doc=fixture();doc.edges[0]!.label='Long label '.repeat(10);const frame=exportSelection(doc,{selectedIds:['a','b']}).frame;expect(frame.width).toBeGreaterThan(432)})
  it('exports a selected container with descendants but without unrelated objects',()=>{
    const doc=fixture();doc.containers.push({id:'g',parentId:'stage',role:'component',title:'Group',x:90,y:190,width:130,height:90});doc.nodes[0]!.parentId='g'
    const svg=exportSvg(doc,{selectedIds:['g']});expect(svg).toContain('data-container-id="g"');expect(svg).toContain('data-object-id="a"');expect(svg).not.toContain('data-object-id="b"')
  })
  it.each([1,2,3,4] as const)('computes %ix PNG dimensions from the selected crop',scale=>{expect(pngSize(fixture(),{scale,selectedIds:['a']})).toEqual({width:132*scale,height:92*scale})})
  it('omits the SVG canvas background for transparent output',()=>{
    expect(exportSvg(fixture(),{transparent:true})).not.toContain('height="620" fill="#fff"');expect(exportSvg(fixture())).toContain('fill="#fff"')
  })
  function browser(){
    const fillRect=vi.fn(),drawImage=vi.fn(),ctx={fillRect,drawImage,fillStyle:'',measureText:(text:string)=>({width:text.length*7,actualBoundingBoxAscent:10,actualBoundingBoxDescent:3})},canvas={width:0,height:0,getContext:()=>ctx,toBlob:(callback:(blob:Blob)=>void)=>callback(new Blob(['PNG'],{type:'image/png'}))},holder={style:{cssText:''},append:vi.fn(),remove:vi.fn()},svg={querySelectorAll:()=>[],getBoundingClientRect:()=>({})}
    vi.stubGlobal('document',{createElement:(tag:string)=>tag==='canvas'?canvas:holder,importNode:()=>svg,body:{append:vi.fn()}})
    vi.stubGlobal('DOMParser',class{parseFromString(){return{documentElement:svg}}});vi.stubGlobal('XMLSerializer',class{serializeToString(){return '<svg />'}});vi.stubGlobal('Image',class{src='';decode(){return Promise.resolve()}})
    vi.spyOn(URL,'createObjectURL').mockReturnValue('blob:fixture');vi.spyOn(URL,'revokeObjectURL').mockImplementation(()=>{})
    return{fillRect,drawImage,canvas,holder}
  }
  it('keeps transparent raster alpha and passes crop, scale and transparency through PNG export',async()=>{
    const b=browser(),doc=fixture();const png=await exportPng(doc,{scale:3,transparent:true,selectedIds:['a']})
    expect(png.type).toBe('image/png');expect(b.canvas).toMatchObject({width:396,height:276});expect(b.fillRect).not.toHaveBeenCalled();expect(b.drawImage).toHaveBeenCalledOnce();expect(b.holder.remove).toHaveBeenCalledOnce()
    await rasterizeFigure(doc,{x:0,y:0,width:1000,height:620},100,62);expect(b.fillRect).toHaveBeenCalledWith(0,0,100,62)
  })
  it('copies SVG text and a PNG ClipboardItem',async()=>{
    browser();const writeText=vi.fn().mockResolvedValue(undefined),write=vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator',{clipboard:{writeText,write}});vi.stubGlobal('ClipboardItem',class{constructor(public items:Record<string,Promise<Blob>>){}})
    await copySvg(fixture(),{selectedIds:['a']});expect(writeText.mock.calls[0]![0]).toContain('viewBox="84 184 132 92"')
    await copyPng(fixture(),{scale:1,transparent:true});const item=write.mock.calls[0]![0][0] as {items:Record<string,Promise<Blob>>};expect((await item.items['image/png'])!.type).toBe('image/png')
  })
  it('prints a vector SVG with exact page dimensions and reports blocked popups',async()=>{
    const write=vi.fn(),print=vi.fn(),popup={document:{open:vi.fn(),write,close:vi.fn(),fonts:{ready:Promise.resolve()},images:[]},focus:vi.fn(),print}
    vi.stubGlobal('window',{open:()=>popup});await printVectorPdf(fixture(),{selectedIds:['a']});expect(write.mock.calls[0]![0]).toContain('@page{size:132px 92px;margin:0}');expect(write.mock.calls[0]![0]).toContain('<svg');expect(print).toHaveBeenCalledOnce()
    print.mockImplementationOnce(()=>{throw new Error('Print failed')});await expect(printVectorPdf(fixture())).rejects.toThrow('Print failed')
    const sized=fixture()
    sized.publication={version:1,widthMm:90,minFontPt:8,minStrokePt:.25,showTitle:false}
    await printVectorPdf(sized)
    expect(write.mock.calls.at(-1)![0]).toMatch(/@font-face\s*\{[^}]*MiSans/)
    expect(write.mock.calls.at(-1)![0]).toContain('@page{size:90mm 55.8mm;margin:0}')
    expect(write.mock.calls.at(-1)![0]).not.toContain('<metadata')
    vi.stubGlobal('window',{open:()=>null});expect(()=>printVectorPdf(fixture())).toThrow('打印窗口')
  })
})
