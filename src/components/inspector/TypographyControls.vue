<script setup lang="ts">
import {computed} from 'vue'
import {Box,Heading,Select,Button} from '@fastrd/ui-vue'
import ScrubInput from '../ui/ScrubInput.vue'
import ColorSwatchInput from '../ui/ColorSwatchInput.vue'
import {useEditor} from '../../composables/useEditor'
import {findObject,isLocked,resolveStyle} from '../../core/geometry'
import {canvasNodeTextStyle,canvasContainerTextStyle,resolvedTextStyle} from '../../core/typography'
import {fontOptions} from '../../data/materials'
const editor=useEditor()
const object=computed(()=>findObject(editor.figure.value,editor.selectedId.value))
const applicable=computed(()=>object.value&&object.value.id!=='stage'&&(!('kind'in object.value)||!['path','port','image'].includes(object.value.kind)))
const locked=computed(()=>!!object.value&&isLocked(editor.figure.value,object.value.id))
const style=computed(()=>{const o=object.value;return o?'kind'in o?canvasNodeTextStyle(o,editor.textTarget.value==='description',resolveStyle(editor.figure.value,o.parentId)):canvasContainerTextStyle(o,editor.activeStyle.value):resolvedTextStyle()})
const fonts=computed(()=>fontOptions.some(f=>f.value===style.value.family)?fontOptions:[{value:style.value.family,label:style.value.family},...fontOptions])
</script>
<template>
  <Box v-if="applicable" class="inspector-section typography-controls"><Heading>文字</Heading><Select v-if="object&&'kind'in object&&object.description" aria-label="文字区域" :value="editor.textTarget.value" :options="[{value:'label',label:'标题'},{value:'description',label:'注释'}]" @change="editor.textTarget.value=$event as 'label'|'description'" /><Select aria-label="文字字体" :disabled="locked" :value="style.family" :options="fonts" @change="editor.formatText({family:$event})" /><Box class="geometry-grid"><ScrubInput label="文字字号" prefix="T" :min="1" :max="256" :model-value="style.size" :disabled="locked" @update:model-value="editor.formatText({size:$event})" @start="editor.beginDrag" @end="editor.endDrag()" @cancel="editor.cancelDrag" /><Box class="segmented"><Button aria-label="文字加粗" class="format-bold" :disabled="locked" :aria-pressed="style.bold" @click="editor.formatText({bold:!style.bold})">B</Button><Button aria-label="文字斜体" class="format-italic" :disabled="locked" :aria-pressed="style.italic" @click="editor.formatText({italic:!style.italic})">I</Button></Box></Box><Box class="segmented" role="group" aria-label="文字对齐"><Button v-for="(label,align) in {left:'左对齐',center:'居中',right:'右对齐'}" :key="align" :aria-pressed="style.align===align" :disabled="locked" @click="editor.formatText({align})">{{ label }}</Button></Box><ColorSwatchInput label="文字颜色" :model-value="style.color" :disabled="locked" @update:model-value="editor.formatText({color:$event})" /></Box>
</template>
