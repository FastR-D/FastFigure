import {createBlank} from './model.ts'
import {instantiateComponentAt,parseAsset} from './assets.ts'
import {buildDataChart} from './dataChart.ts'
import {chartExample} from './dataChartTable.ts'

// Synthetic fixture, not experimental results. All four panels reuse the normal editable bar compiler.
export function ablationExample(){
  const methods=['Base','− Gate','− Memory','− Fusion','− Norm','Full']
  const metrics=[
    {name:'RMSE',direction:'↓',values:[.46,.38,.39,.35,.32,.28],errors:[.03,.02,.03,.04,.02,.02]},
    {name:'MAE',direction:'↓',values:[.37,.32,.28,.31,.27,.23],errors:[.03,.01,.03,.02,.01,.01]},
    {name:'PCC',direction:'↑',values:[.62,.75,.74,.78,.83,.86],errors:[.04,.03,.01,.04,.03,.02]},
    {name:'SCC',direction:'↑',values:[.54,.68,.67,.79,.76,.84],errors:[.05,.02,.02,.03,.01,.02]},
  ]
  const name='消融对比 · 六种方法与四项指标（示例）'
  const base=chartExample('bar')
  let figure=createBlank()
  figure.title=name
  figure.canvas={width:1592,height:992,titleHidden:true}
  figure.style={...figure.style,preset:'precise',paletteId:base.paletteId}
  Object.assign(figure.containers[0]!,{x:0,y:0,width:1592,height:992,title:name,titleDetached:true,visual:{fill:'none',stroke:'none'}})
  metrics.forEach(({name:metric,direction,values,errors},i)=>{
    const asset=buildDataChart({...base,x:methods,methodOrder:methods,title:`(${'abcd'[i]}) ${metric} ${direction}`,
      xLabel:'Method',yLabel:metric,series:[{name:metric,values,errors}],origin:'example',errorLabel:'Mean ± SD',
      note:'',dataSource:'',showValues:true})
    figure=instantiateComponentAt(figure,asset,'stage',{x:24+i%2*784,y:24+Math.floor(i/2)*484},'metric-'+metric,true).document
  })
  return parseAsset({format:'fastfigure.component',version:1,id:'paper-ablation-four-metrics',name,
    description:'仅为合成示例。每张图的数值、方向和误差定义均需核对。按横轴方法名固定颜色，单独换表不会改变其他面板。',
    tags:['消融','多指标','示例数据'],createdAt:'2026-12-26T00:00:00.000Z',updatedAt:'2026-12-26T00:00:00.000Z',
    sources:[{title:'示例数据',reference:'FastFigure 内置合成表，用于核对排版与换表流程。'}],lineage:[],figure})
}
