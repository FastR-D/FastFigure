import {describe,expect,it} from 'vitest'
import {ablationExample} from './ablationExample'
import {componentDocument} from './assets'
import {reviseChartData} from './chartReflow'
import {clone,parseDocument,type FigureDocument} from './model'
import {recolorChartSeries} from './paint'
import {pathPoints} from './paths'
import {buildDataChart} from './dataChart'
import {chartLegendTargets} from './sharedLegend'
import {exportPublicationSvg} from './svg'
import {colorPalettes} from '../data/materials'

function colors(doc:FigureDocument,id:string){
  const spec=doc.containers.find(c=>c.id===id)!.dataChart!.spec
  return Object.fromEntries(spec.x.map((method,i)=>{
    const bar=doc.nodes.find(n=>n.parentId===id&&n.chart?.key===`series-0-point-${i}`)!
    return [method,bar.visual?.stroke]
  }))
}

describe('multi-metric ablation style on existing bars',()=>{
  it('keeps six methods consistent across four editable panels without presenting examples as results',()=>{
    const doc=componentDocument(ablationExample())
    const panels=doc.containers.filter(c=>c.dataChart)
    expect(panels).toHaveLength(4)
    const shared=colors(doc,panels[0]!.id)
    expect(new Set(Object.values(shared)).size).toBe(6)
    for(const [i,panel] of panels.entries()){
      expect(panel.dataChart!.spec).toMatchObject({kind:'bar',origin:'example',errorLabel:'Mean ± SD'})
      expect(panel.title).toContain(i<2?'↓':'↑')
      expect(colors(doc,panel.id)).toEqual(shared)
      const marks=doc.nodes.filter(n=>n.parentId===panel.id)
      const errors=pathPoints(doc,marks.find(n=>n.chart?.key==='series-0-errors')!)
      for(let j=0;j<6;j++){
        const label=marks.find(n=>n.chart?.key===`series-0-value-${j}`)!
        expect(label.y+label.height).toBeLessThan(errors[j*6]!.y)
      }
    }
    expect(chartLegendTargets(doc).every(row=>row.error.includes('按方法'))).toBe(true)
    expect(exportPublicationSvg(doc)).toContain('Illustrative data')
    expect(doc.nodes.length).toBeLessThanOrEqual(240)
  })
  it('recomputes changed points and errors by panel, preserving method identity on a row permutation and a new palette',()=>{
    const doc=componentDocument(ablationExample()),before=clone(doc)
    const [panel,...others]=doc.containers.filter(c=>c.dataChart)
    const spec=clone(panel!.dataChart!.spec)
    spec.x.reverse()
    const series=spec.series[0]!
    series.values.reverse();series.errors!.reverse()
    series.values[0]=0
    series.errors![0]=0
    spec.origin='user';spec.dataSource='Author table';spec.errorLabel='Mean ± SE'
    const result=reviseChartData(doc,panel!.id,spec,true).document
    expect(colors(result,panel!.id)).toEqual(colors(doc,panel!.id))
    expect(result.containers.find(c=>c.id===panel!.id)?.dataChart?.spec).toEqual(spec)
    for(const other of others){
      expect(result.nodes.filter(n=>n.parentId===other.id)).toEqual(before.nodes.filter(n=>n.parentId===other.id))
      expect(result.containers.find(c=>c.id===other.id)).toEqual(other)
    }
    const palette=colorPalettes.find(p=>p.id!==spec.paletteId&&new Set(p.colors.slice(0,6)).size===6)!
    recolorChartSeries(result,palette.id)
    const saved=parseDocument(JSON.parse(JSON.stringify(result)))
    for(const other of others)expect(colors(saved,panel!.id)).toEqual(colors(saved,other.id))
    expect(colors(saved,panel!.id)).not.toEqual(colors(doc,panel!.id))
    expect(doc).toEqual(before)
  })
  it('rejects ambiguous category matches and insufficient palettes before repainting',()=>{
    const doc=componentDocument(ablationExample()),before=clone(doc)
    const spec=clone(doc.containers.find(c=>c.dataChart)!.dataChart!.spec)
    spec.x[0]='New method'
    expect(()=>buildDataChart(spec)).toThrow('方法名称')
    const short=colorPalettes.find(p=>p.colors.length<6)!
    expect(()=>recolorChartSeries(doc,short.id)).toThrow('区分全部方法')
    expect(doc).toEqual(before)
  })
})
