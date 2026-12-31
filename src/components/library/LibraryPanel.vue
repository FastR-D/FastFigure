<script setup lang="ts">
import {readImageAsset} from '../../core/imageAsset'
import {paperExamples,paperPrimitives,paperRobot} from '../../data/paperExamples'
import {templateComponents} from '../../data/templateComponents'
import {galleryPrimitives} from '../../data/galleryPrimitives'
import { computed, defineAsyncComponent, ref } from 'vue'
import { Aside, Box, Text, Heading, TextField, Button, Select, Field } from '@fastrd/ui-vue'
import { Icon } from '../ui'
import { useEditor } from '../../composables/useEditor'
import { ancestors,findObject } from '../../core/geometry'
import { componentSeeds as seeds } from '../../data/components'
import { buildRecipe, componentRecipes } from '../../data/recipes'
import AssetPreview from './AssetPreview.vue'
import ComponentPreview from './ComponentPreview'
import StyleGallery from './StyleGallery.vue'
import StyleAssetLibrary from './StyleAssetLibrary.vue'
import {researchMatches} from '../../data/researchIcons'
import ResearchModuleChoices from './ResearchModuleChoices.vue'
import ReferencePanel from '../references/ReferencePanel.vue'
import IconLibrary from './IconLibrary.vue'
import PaletteLibrary from './PaletteLibrary.vue'
import { materialIcons, colorPalettes } from '../../data/materials'
import { nodeKindLabels,type NodeKind } from '../../core/model'
const PaperGallery=defineAsyncComponent(()=>import('../references/PaperGallery.vue'))
const FigureforgeLibrary=defineAsyncComponent(()=>import('./FigureforgeLibrary.vue'))
const GalleryBenchmarkLibrary=defineAsyncComponent(()=>import('./GalleryBenchmarkLibrary.vue'))
const DataChartLibrary=defineAsyncComponent(()=>import('../charts/DataChartLibrary.vue'))
const editor = useEditor()
const layerQuery=ref(''),collapsed=ref(new Set<string>()),renaming=ref(''),renameValue=ref('')
const diagramKinds:NodeKind[]=['cylinder','hexagon','parallelogram','triangle','callout','document']
const diagramShapes=computed(()=>diagramKinds.filter(k=>(category.value==='all'||category.value==='basic')&&`${k} ${nodeKindLabels[k]}`.toLowerCase().includes(query.value.toLowerCase())))
function collapse(id:string){const next=new Set(collapsed.value);if(next.has(id))next.delete(id);else next.add(id);collapsed.value=next}
function rename(id:string,label:string){renaming.value=id;renameValue.value=label}
function finishRename(){const id=renaming.value;renaming.value='';if(!id||!renameValue.value.trim())return;editor.update(doc=>{const o=findObject(doc,id);if(o){if('kind'in o){o.label=renameValue.value;delete o.name}else o.title=renameValue.value}})}
const query = ref(''), category = ref('all')
const error = ref('')
const suggestedModules=computed(()=>['all','model'].includes(category.value)?researchMatches(query.value).modules:[])
const filtered = computed(() => seeds.filter(s => (category.value === 'all' || s.category === category.value) && `${s.name} ${s.label} ${s.note} ${s.kind}`.toLowerCase().includes(query.value.toLowerCase())))
const galleryParts=galleryPrimitives()
const filteredGalleryParts=computed(()=>galleryParts.filter(a=>(category.value==='all'||a.tags.includes(category.value))&&`${a.name} ${a.description} ${a.tags.join(' ')}`.toLowerCase().includes(query.value.trim().toLowerCase())))
const paperAssets=[...paperExamples(),...paperPrimitives(),paperRobot(),...templateComponents()]
const filteredPaperAssets=computed(()=>paperAssets.filter(a=>(category.value==='all'||(a.id.startsWith('paper-template-')?a.tags.includes(category.value):category.value==='structure'))&&(!query.value||`${a.name} ${a.description} ${a.tags.join(' ')} ${a.sources.map(s=>`${s.title} ${s.reference}`).join(' ')}`.toLowerCase().includes(query.value.toLowerCase()))))
const recipes = componentRecipes.map(r => ({ ...r, asset: buildRecipe(r.id, r.defaults) }))
const filteredRecipes = computed(() => recipes.filter(r => (category.value === 'all' || r.category === category.value) && `${r.name} ${r.description} ${r.tags.join(' ')}`.toLowerCase().includes(query.value.toLowerCase())))
async function importIllustration(event:Event){const input=event.target as HTMLInputElement,file=input.files?.[0];if(!file)return;try{const asset=await readImageAsset(file,file.name.replace(/\.[^.]+$/,''));editor.assetDialog.value={mode:'template',asset};error.value=''}catch(cause){error.value=(cause as Error).message}finally{input.value=''}}
const layers = computed(() => {
  const doc = editor.figure.value
  const result: { id: string; label: string; isContainer: boolean; depth: number;locked?:boolean;visible?:boolean }[] = []
  function visit(parentId: string) {
    for (const child of [...doc.containers, ...doc.nodes].filter(o => o.parentId === parentId)) {
      if('interfaceFor' in child&&child.interfaceFor)continue
      result.push({ id: child.id, label: 'label' in child ? child.name||child.label||nodeKindLabels[child.kind] : child.title, isContainer: !('kind' in child), depth: ancestors(doc, child.id).length,locked:child.locked,visible:child.visible })
      if (!('kind' in child)&&(!collapsed.value.has(child.id)||layerQuery.value)) visit(child.id)
    }
  }
  const root=doc.containers.find(c=>c.id==='stage')!;result.unshift({id:root.id,label:'主容器',isContainer:true,depth:0,locked:root.locked,visible:root.visible})
  if(!collapsed.value.has('stage')||layerQuery.value)visit('stage'); return result.filter(o=>!layerQuery.value||o.label.toLowerCase().includes(layerQuery.value.toLowerCase())||o.id.toLowerCase().includes(layerQuery.value.toLowerCase()))
})
</script>

<template>
  <Aside class="library-panel" aria-label="素材与图层" @dragend="editor.libraryDrag.clear">
    <Box class="panel-title"><Heading>{{ editor.activePanel.value === 'gallery' ? '顶会图库' : editor.activePanel.value === 'components' ? '组件库' : editor.activePanel.value === 'icons' ? '图标' : editor.activePanel.value === 'palettes' ? '配色' : editor.activePanel.value === 'layers' ? '图层结构' : editor.activePanel.value === 'references' ? '参考图重绘' : '容器样式' }}</Heading><Text v-if="!['components','styles'].includes(editor.activePanel.value)" class="count-badge">{{ editor.activePanel.value === 'gallery' ? '3449' : editor.activePanel.value === 'icons' ? materialIcons.length : editor.activePanel.value === 'palettes' ? colorPalettes.length : editor.activePanel.value === 'styles' ? '论文风格 + 手绘主题' : editor.activePanel.value === 'references' ? editor.figure.value.references.length : editor.nodeCount.value }}</Text></Box>
    <IconLibrary v-if="editor.activePanel.value === 'icons'" /><PaletteLibrary v-else-if="editor.activePanel.value === 'palettes'" />
    <PaperGallery v-else-if="editor.activePanel.value==='gallery'" />
    <ReferencePanel v-else-if="editor.activePanel.value === 'references'" />
    <Box v-else-if="editor.activePanel.value === 'components'" class="library-body">
      <Box class="library-tabs" role="group" aria-label="组件来源"><Button :aria-pressed="editor.libraryTab.value === 'basic'" variant="quiet" @click="editor.libraryTab.value = 'basic'">基础</Button><Button :aria-pressed="editor.libraryTab.value === 'recipes'" variant="quiet" @click="editor.libraryTab.value = 'recipes'">参数化组合</Button><Button :aria-pressed="editor.libraryTab.value === 'benchmarks'" variant="quiet" @click="editor.libraryTab.value='benchmarks'">标杆主题</Button><Button :aria-pressed="editor.libraryTab.value === 'templates'" variant="quiet" @click="editor.libraryTab.value = 'templates'">论文模板</Button><Button :aria-pressed="editor.libraryTab.value === 'charts'" variant="quiet" @click="editor.libraryTab.value = 'charts'">实验图表</Button></Box>
      <GalleryBenchmarkLibrary v-if="editor.libraryTab.value==='benchmarks'" />
      <FigureforgeLibrary v-else-if="editor.libraryTab.value==='templates'" />
      <DataChartLibrary v-else-if="editor.libraryTab.value==='charts'" />
      <template v-else>
      <Box class="library-search"><Icon name="search" /><TextField v-model="query" aria-label="搜索组件" placeholder="搜索组件..." /></Box>
      <Select :value="category" :options="[{value:'all',label:'全部组件'}, {value:'basic',label:'基础形状'}, {value:'model',label:'模型与计算'}, {value:'system',label:'系统与数据'}, {value:'structure',label:'论文结构图'}]" aria-label="组件分类" @change="category = $event" />
      <Text v-if="editor.libraryTab.value==='recipes'" class="panel-description">支持分层、层级、辐射、双循环、泳道、集合交叠和圈层等论文结构。配置预览后插入，内部图元可独立编辑。</Text>
      <Box class="section-eyebrow"><Text>{{ editor.libraryTab.value === 'basic' ? '基础科研组件' : '可调参数的组合' }}</Text><Text>{{ editor.libraryTab.value === 'basic' ? filtered.length+diagramShapes.length+filteredGalleryParts.length+suggestedModules.length : filteredRecipes.length+filteredPaperAssets.length }} 个</Text></Box>
      <template v-if="editor.libraryTab.value === 'basic'">
      <ResearchModuleChoices :items="suggestedModules" />
      <Box class="component-grid">
        <Button v-for="kind in diagramShapes" :key="kind" variant="quiet" class="component-card" draggable="true" :aria-label="`添加${nodeKindLabels[kind]}`" @dragstart="editor.libraryDrag.start($event,{kind:'node',nodeKind:kind,label:nodeKindLabels[kind],extras:{}})" @click="editor.addNode(kind,nodeKindLabels[kind])"><Box class="component-thumbnail"><ComponentPreview :kind="kind" :label="nodeKindLabels[kind]" /></Box><Text class="component-name">{{ nodeKindLabels[kind] }}</Text></Button>
        <Button v-for="seed in filtered" :key="seed.id" variant="quiet" class="component-card" draggable="true" @dragstart="editor.libraryDrag.start($event,{kind:'node',nodeKind:seed.kind,label:seed.label,extras:{visual:seed.visual,structure:seed.structure,path:seed.path}})" :title="seed.reference?.description ?? seed.note" :aria-label="`添加${seed.name}`" @click="editor.addNode(seed.kind, seed.label, {visual:seed.visual,structure:seed.structure,path:seed.path})">
          <Box class="component-thumbnail"><ComponentPreview :kind="seed.kind" :label="seed.label" :radius="seed.visual?.radius" :structure="seed.structure" /><Icon name="plus" /></Box>
          <Text class="component-name">{{ seed.name }}</Text><Text class="component-note">{{ seed.note }}</Text>
        </Button>
      </Box>
      <Box class="section-eyebrow"><Text>图库提炼 · 基础构件</Text><Text>{{ filteredGalleryParts.length }} 个</Text></Box>
      <Box class="asset-grid"><Button v-for="asset in filteredGalleryParts" :key="asset.id" class="asset-card" variant="quiet" draggable="true" :aria-label="`查看图库构件 ${asset.name}`" @dragstart="editor.libraryDrag.start($event,{kind:'asset',asset})" @click="editor.assetDialog.value={mode:'template',asset}"><AssetPreview :asset="asset" /><Box><Text class="asset-name">{{ asset.name }}</Text><Text class="component-note">{{ asset.description }}</Text></Box></Button></Box>
      </template>
      <Box v-else-if="editor.libraryTab.value === 'recipes'" class="asset-grid"><Button v-for="asset in filteredPaperAssets" :key="asset.id" class="asset-card" variant="quiet" draggable="true" @dragstart="editor.libraryDrag.start($event,{kind:'asset',asset})" :aria-label="`查看论文图示 ${asset.name}`" @click="editor.assetDialog.value={mode:'template',asset}"><AssetPreview :asset="asset" /><Box><Text class="asset-name">{{ asset.name }}</Text><Text class="component-note">论文图示 · 点击预览</Text></Box></Button><Button v-for="r in filteredRecipes" :key="r.id" class="asset-card" variant="quiet" draggable="true" @dragstart="editor.libraryDrag.start($event,{kind:'asset',asset:r.asset})" :aria-label="`配置${r.name}`" @click="editor.assetDialog.value = {mode:'recipe',recipeId:r.id}"><AssetPreview :asset="r.asset" /><Box><Text class="asset-name">{{ r.name }}</Text><Text class="component-note">{{ r.asset.figure.nodes.length }} 个节点 · 点击配置</Text></Box></Button></Box>
      <Text v-if="editor.libraryTab.value === 'basic' && !suggestedModules.length&&!filtered.length&&!diagramShapes.length&&!filteredGalleryParts.length || editor.libraryTab.value === 'recipes' && !filteredRecipes.length&&!filteredPaperAssets.length" class="empty-state">没有匹配的组件，试试其他关键词。</Text>
      <Box class="library-tip"><Icon name="info" /><Text>{{ editor.libraryTab.value === 'basic' ? '拖到画布指定位置，或点击自动添加。' : '拖拽使用默认参数；点击可配置，内部图元保持可编辑。' }}</Text></Box>
      <Field><Text>导入插画图片</Text><TextField type="file" accept="image/png,image/jpeg,image/webp" aria-label="导入插画图片" @change="importIllustration" /></Field><Text v-if="error" role="alert" class="error-text">{{ error }}</Text>
      <Button size="xs" @click="editor.vectorImportOpen.value=true">导入 SVG / draw.io</Button>
      <Box class="library-source"><Icon name="book" /><Text>图元 · 组合配方 · 标杆主题</Text></Box>
      </template>
    </Box>
    <Box v-else-if="editor.activePanel.value === 'layers'" class="library-body layer-list">
      <TextField v-model="layerQuery" aria-label="搜索图层" placeholder="搜索图层…" />
      <Box v-for="item in layers" :key="item.id" class="pro-layer-row" :style="{paddingLeft:`${4+item.depth*8}px`}">
        <Button v-if="item.isContainer" size="xs" variant="quiet" :aria-label="`${collapsed.has(item.id)?'展开':'折叠'} ${item.label}`" @click="collapse(item.id)">{{ collapsed.has(item.id)?'▸':'▾' }}</Button>
        <TextField v-if="renaming===item.id" v-model="renameValue" aria-label="重命名图层" autofocus @blur="finishRename" @keydown.enter="finishRename" @keydown.esc="renaming=''" />
        <Button v-else class="layer-name" size="xs" variant="quiet" :aria-pressed="editor.selectedIds.value.includes(item.id)" @click="editor.select(item.id,$event.shiftKey)" @dblclick="rename(item.id,item.label)">{{ item.label }}</Button>
        <Button size="xs" variant="quiet" :aria-label="`${item.visible===false?'显示':'隐藏'} ${item.label}`" @click="editor.toggleVisible([item.id])"><Icon :name="item.visible===false?'eye-off':'eye'" /></Button>
        <Button size="xs" variant="quiet" :aria-label="`${item.locked?'解锁':'锁定'} ${item.label}`" @click="editor.toggleLocked([item.id])"><Icon :name="item.locked?'lock':'unlock'" /></Button>
        <Button size="xs" variant="quiet" :aria-label="`上移 ${item.label}`" :disabled="item.id==='stage'" @click="editor.reorderSelection('forward',[item.id])">↑</Button><Button size="xs" variant="quiet" :aria-label="`下移 ${item.label}`" :disabled="item.id==='stage'" @click="editor.reorderSelection('backward',[item.id])">↓</Button>
      </Box>
      <Box class="section-eyebrow"><Text>连接</Text><Text>{{ editor.figure.value.edges.length }}</Text></Box>
      <Button v-for="(edge, i) in editor.figure.value.edges" :key="edge.id" variant="quiet" :aria-pressed="editor.selectedId.value === edge.id" @click="editor.select(edge.id)"><Icon name="connect" /><Text>连接 {{ i + 1 }}</Text><Text class="layer-type" :class="{'error-text':editor.routes.value.get(edge.id)?.status === 'blocked'}">{{ editor.routes.value.get(edge.id)?.status === 'blocked' ? '受阻' : 'EDGE' }}</Text></Button>
    </Box>
    <Box v-else class="library-body"><Text class="panel-description">为同一图结构切换视觉风格，保留模块和连接。</Text><StyleGallery /><StyleAssetLibrary /><Box class="library-tip"><Icon name="info" /><Text>手绘笔触使用固定种子，修改和移动时保持风格稳定。</Text></Box></Box>
  </Aside>
</template>

<style scoped>.pro-layer-row{display:flex;align-items:center;gap:1px;min-width:0}.pro-layer-row :deep(button){min-width:22px;padding:3px}.pro-layer-row .layer-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;justify-content:flex-start}</style>
