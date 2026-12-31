import {describe,expect,it} from 'vitest'
import {setEdgeWaypointFrame} from './edgeWaypoints.ts'
import {clone,createBlank,createExample,type FigureDocument,type FigureNode} from './model.ts'
import {defaultPublicationSettings,publicationSettingsSchema,publicationVenuePresets} from './publicationContract.ts'
import {auditFigureSvg,grayscaleContrastSummary,luminanceGrayHex,rgbToLab} from './svgAudit.ts'
import {svgAuditIssueSchema,svgAuditReportSchema} from './svgAuditContract.ts'

function node(id:string,x:number,y:number,extra:Partial<FigureNode>={}):FigureNode{
  return {id,x,y,width:100,height:60,kind:'rectangle',parentId:'stage',label:id,...extra}
}
function row(){
  const doc=createBlank()
  doc.nodes=[node('a',100,270),node('b',700,270)]
  doc.edges=[{id:'ab',source:'a',target:'b',sourcePort:'right',targetPort:'left',routing:'straight'}]
  return doc
}
const codes=(doc:FigureDocument)=>auditFigureSvg(doc).issues.map(i=>i.code)

describe('确定性 SVG 结构审计',()=>{
  it('标准图通过硬检查，报告可复现，且不改变输入',()=>{
    for(const doc of [row(),createExample()]){
      const before=clone(doc),report=auditFigureSvg(doc)
      expect(report.issues.filter(i=>i.severity==='hard')).toEqual([])
      expect(report.passedHard).toBe(true)
      expect(svgAuditReportSchema.parse(report)).toEqual(auditFigureSvg(doc))
      expect(doc).toEqual(before)
      expect(svgAuditReportSchema.safeParse({...report,extra:0}).success).toBe(false)
    }
  })

  it('按实际旋转后的范围检查重叠，过滤透明、背景、隐藏和内嵌对象',()=>{
    const doc=createBlank()
    doc.nodes=[node('a',100,200),node('b',199,200),node('bg',160,200,{visual:{role:'band'}}),
      node('hidden',170,200,{visible:false}),node('clear',170,200,{visual:{opacity:0}}),
      node('inset',120,210,{width:60,height:40,label:''})]
    expect(codes(doc)).not.toContain('shape_overlap')
    doc.nodes[1]!.rotation=30
    const report=auditFigureSvg(doc)
    expect(report.metrics.shapeOverlaps).toBe(1)
    const issue=report.issues.find(i=>i.code==='shape_overlap')!
    expect(issue).toMatchObject({elementId:'a',relatedIds:['b'],severity:'hard'})
    expect(svgAuditIssueSchema.safeParse({...issue,severity:'soft'}).success).toBe(false)
  })

  it('受阻直线和手动线穿框，限制明细不影响计数或结论',()=>{
    const doc=row()
    doc.nodes.push(node('wall',400,270))
    Object.assign(doc.edges[0]!,{label:'路径',labelPosition:.5})
    expect(codes(doc)).toEqual(expect.arrayContaining(['blocked_route','connector_through_shape','label_collision']))
    setEdgeWaypointFrame(doc,doc.edges[0]!,[{x:450,y:300}],'horizontal')
    const report=auditFigureSvg(doc)
    expect(report.metrics.connectorsThroughShapes).toBe(1)
    expect(auditFigureSvg(doc,{limit:0})).toEqual({...report,issues:[],passedHard:false})
  })

  it('独立文字只检查字行，空白不算穿字，容器标题按实际基线检查',()=>{
    const doc=row()
    doc.nodes.push(node('caption',350,250,{kind:'text',label:'说明',height:140}))
    expect(codes(doc)).not.toContain('connector_through_text')
    doc.nodes[2]!.y=230
    doc.containers.push({id:'panel',role:'panel',parentId:'stage',title:'标题',x:500,y:275,width:150,height:130})
    const issues=auditFigureSvg(doc).issues.filter(i=>i.code==='connector_through_text')
    expect(issues.flatMap(i=>i.relatedIds)).toEqual(expect.arrayContaining(['caption','panel']))
  })

  it('曲线按真实弧线检查，旋转节点的空角不算穿框',()=>{
    const doc=row()
    doc.edges[0]!.routing='curved'
    doc.edges[0]!.sourcePort='bottom'
    doc.edges[0]!.targetPort='bottom'
    doc.nodes.push(node('wall',400,490))
    expect(codes(doc)).toContain('connector_through_shape')
    doc.nodes[2]!.y=300
    expect(codes(doc)).not.toContain('connector_through_shape')
    const rotated=row()
    rotated.nodes.push(node('corner',140,324,{rotation:45,label:''}))
    expect(codes(rotated)).not.toContain('connector_through_shape')
  })

  it('共享端口允许短距离汇合，长距离重叠仍报告',()=>{
    const doc=row()
    doc.nodes.push(node('c',700,400))
    doc.edges.push({...doc.edges[0]!,id:'ac',target:'c'})
    const branch=doc.edges[1]!
    setEdgeWaypointFrame(doc,branch,[{x:225,y:300},{x:225,y:430}],'horizontal')
    expect(codes(doc)).not.toContain('connector_overlap')
    setEdgeWaypointFrame(doc,branch,[{x:350,y:300},{x:350,y:430}],'horizontal')
    expect(codes(doc)).toContain('connector_overlap')
  })

  it('识别反向共线重叠和两个标签重叠',()=>{
    const doc=row()
    doc.nodes.push(node('c',250,270),node('d',550,270))
    Object.assign(doc.edges[0]!,{label:'A',labelPosition:.5})
    doc.edges.push({id:'dc',source:'d',target:'c',sourcePort:'left',targetPort:'right',routing:'straight',label:'B',labelPosition:.5})
    expect(auditFigureSvg(doc).issues).toEqual(expect.arrayContaining([
      expect.objectContaining({code:'connector_overlap',relatedIds:['dc']}),
      expect.objectContaining({code:'label_collision',relatedIds:['dc']}),
    ]))
  })

  it('区分十字交叉、标签压线和标签压边框',()=>{
    const doc=row()
    doc.nodes.push(node('c',400,160),node('d',400,380))
    doc.edges.push({id:'cd',source:'c',target:'d',sourcePort:'bottom',targetPort:'top',routing:'straight'})
    expect(auditFigureSvg(doc)).toMatchObject({passedHard:true,metrics:{connectorCrossings:1}})
    Object.assign(doc.edges[0]!,{label:'A',labelPosition:.5})
    doc.containers.push({id:'panel',role:'panel',parentId:'stage',title:'P',x:450,y:200,width:150,height:200})
    expect(codes(doc)).not.toContain('label_on_border')
    doc.containers[1]!.visual={stroke:'#333333'}
    expect(codes(doc)).toEqual(expect.arrayContaining(['label_on_connector','label_on_border']))
  })

  it('按出图区域检查越界，并保留截断对象和坐标',()=>{
    const doc=row()
    doc.canvas.frame={x:120,y:170,width:760,height:300}
    doc.nodes[0]!.label='过长的文字'.repeat(30)
    setEdgeWaypointFrame(doc,doc.edges[0]!,[{x:400,y:500}],'horizontal')
    const {issues}=auditFigureSvg(doc)
    expect(issues.filter(i=>i.code==='canvas_overflow').map(i=>i.elementId)).toEqual(expect.arrayContaining(['a','ab']))
    expect(issues.find(i=>i.code==='text_overflow')).toMatchObject({elementId:'a',region:{x:100,y:270}})
  })

  it('区分已渲染行内 TeX、裸露未渲染 TeX、价格、代码和隐藏文本',()=>{
    const doc=createBlank()
    doc.nodes=['$\\alpha$','x_{t}','\\frac{a}{b}','x^{2}','$a+b$','$5 and $10','$5 vs $10','\\theta','\\sum'].map((label,i)=>
      node('t'+i,100+i%3*250,170+Math.floor(i/3)*100,{kind:'text',width:220,label,textRole:i===7?'code':'body',visible:i!==8}))
    // Raw textRuns containing unrendered `$...$` should still be flagged.
    doc.nodes.push(node('t9',100,470,{kind:'text',width:220,label:'$a+b$',textRuns:[{text:'$a+b$'}]}))
    const report=auditFigureSvg(doc)
    expect(report.issues.filter(i=>i.code==='unrendered_markup').map(i=>i.elementId)).toEqual(['t1','t2','t3','t9'])
  })

  it('区分中线、边沿和标题基线偏差',()=>{
    const doc=createBlank()
    doc.nodes=[node('a',100,200),node('b',260,204)]
    expect(codes(doc)).toContain('alignment_error')
    for(const d of [.5,1,12,30]){
      doc.nodes[1]!.y=200+d
      expect(codes(doc)).not.toContain('alignment_error')
    }
    Object.assign(doc.nodes[1]!,{y:200,height:66})
    expect(codes(doc)).toContain('edge_misaligned')
    doc.nodes.forEach(n=>{n.textRole='heading'})
    expect(codes(doc)).toContain('title_baseline_misaligned')
  })

  it('用线性亮度生成灰度，并比较描边和填充的 L*',()=>{
    expect(rgbToLab('#fff').L).toBeCloseTo(100)
    expect(rgbToLab({r:255,g:0,b:0}).L).toBeCloseTo(53.24)
    expect(luminanceGrayHex('#ff0000')).toBe('#7f7f7f')
    expect(luminanceGrayHex('none')).toBe('none')
    const doc=row()
    doc.nodes[0]!.visual={fill:'#ff0000',stroke:'#ff0000'}
    doc.nodes[1]!.visual={fill:'#009400',stroke:'#009400'}
    expect(grayscaleContrastSummary(doc).ambiguousPairs).toHaveLength(1)
    expect(codes(doc)).toContain('grayscale_ambiguous')
    doc.nodes[1]!.visual!.fill='#0000ff'
    expect(codes(doc)).not.toContain('grayscale_ambiguous')
  })

  it('预设保留原出版配置，字号和线宽按出图宽度换算',()=>{
    expect(publicationVenuePresets.map(p=>[p.id,p.widthMm,p.minFontPt])).toEqual([
      ['neurips',140,7],['icml',171,7],['cvpr',174,7],['aaai',177,7],['ieee_1col',88.9,8],
      ['ieee_2col',182,8],['nature_1col',89,6],['nature_2col',183,6],['slides_16_9',254,10],
    ])
    for(const {widthMm,minFontPt,minStrokePt,typeScale} of publicationVenuePresets){
      expect(typeScale.small).toBeGreaterThanOrEqual(minFontPt)
      publicationSettingsSchema.parse({...defaultPublicationSettings,widthMm,minFontPt,minStrokePt})
    }
    const doc=row()
    doc.nodes[0]!.visual={strokeWidth:.1}
    doc.publication=defaultPublicationSettings
    expect(codes(doc)).toEqual(expect.arrayContaining(['small_font','thin_stroke']))
    doc.canvas.frame={x:0,y:250,width:1000,height:100}
    expect(codes(doc)).not.toContain('awkward_aspect_ratio')
    const report=auditFigureSvg(doc,{publication:{...defaultPublicationSettings,widthMm:182,minFontPt:1}})
    expect(report.issues.map(i=>i.code)).toEqual(['thin_stroke','awkward_aspect_ratio'])
    expect(report.issues[0]!.region).toMatchObject({x:100,y:270})
  })

  it('检测斜向 straight 连线的 X 形交叉',()=>{
    const doc=createBlank()
    doc.nodes=[
      {id:'tl',parentId:'stage',kind:'module',label:'TL',x:100,y:120,width:90,height:50},
      {id:'bl',parentId:'stage',kind:'module',label:'BL',x:100,y:320,width:90,height:50},
      {id:'tr',parentId:'stage',kind:'module',label:'TR',x:380,y:120,width:90,height:50},
      {id:'br',parentId:'stage',kind:'module',label:'BR',x:380,y:320,width:90,height:50},
    ]
    doc.edges=[
      {id:'x1',source:'tl',target:'br',sourcePort:'right',targetPort:'left',routing:'straight'},
      {id:'x2',source:'bl',target:'tr',sourcePort:'right',targetPort:'left',routing:'straight'},
    ]
    const report=auditFigureSvg(doc)
    expect(report.metrics.connectorCrossings).toBeGreaterThanOrEqual(1)
    expect(report.issues.some(i=>i.code==='connector_crossing')).toBe(true)
  })
})
