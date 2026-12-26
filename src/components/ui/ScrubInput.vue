<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Box, Button, TextField } from '@fastrd/ui-vue'
import { numericStep, parseNumericExpression } from '../../core/numericExpression'
const props = withDefaults(defineProps<{ modelValue:number; label:string; prefix?:string; min?:number; max?:number; step?:number; disabled?:boolean; strictInteger?:boolean }>(), { step:1, min:-Infinity, max:Infinity, prefix:'' })
const emit = defineEmits<{ 'update:modelValue':[value:number]; start:[]; end:[]; cancel:[] }>()
const display=(value:number)=>String(Math.round(value*100)/100)
const draft = ref(display(props.modelValue)), invalid = ref(false)
let dirty=false
let previous = props.modelValue, cleanup: (()=>void) | undefined
watch(()=>props.modelValue,value=>{draft.value=display(value);if(props.strictInteger)invalid.value=false})
function rejectDraft(){invalid.value=true;draft.value=String(props.modelValue)}
function set(value:number){
  const next=Math.round(Math.max(props.min,Math.min(props.max,value))*10000)/10000
  draft.value=display(next);invalid.value=false;dirty=false
  if(next===props.modelValue)return
  emit('update:modelValue',next)
  // The canvas may still reject a valid dimension if it would crop existing objects.
  if(props.strictInteger)void nextTick(()=>{
    if(!dirty&&props.modelValue!==next&&draft.value===display(next))rejectDraft()
  })
}
function commit(){
  if(!dirty)return
  dirty=false
  const value=parseNumericExpression(draft.value)
  if(value===null||props.strictInteger&&(!Number.isInteger(value)||value<props.min||value>props.max))rejectDraft()
  else set(value)
}
function key(event:KeyboardEvent){
  if(event.key==='Enter'){event.preventDefault();commit();previous=props.modelValue}
  else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(cleanup){cleanup();emit('cancel')}else set(previous);invalid.value=false}
  else if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();set((dirty?(parseNumericExpression(draft.value)??props.modelValue):props.modelValue)+(event.key==='ArrowUp'?1:-1)*numericStep(props.step,event.shiftKey,event.altKey))}
}
function scrub(event:PointerEvent){
  if(props.disabled||event.button!==0)return
  event.preventDefault();cleanup?.();previous=props.modelValue;emit('start')
  const origin=props.modelValue,start=event.clientX,target=event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  const move=(e:PointerEvent)=>{if(e.pointerId===event.pointerId)set(origin+(e.clientX-start)*numericStep(props.step,e.shiftKey,e.altKey))}
  const end=(e:PointerEvent)=>{if(e.pointerId===event.pointerId){cleanup?.();emit('end')}}
  const cancel=()=>{cleanup?.();draft.value=String(previous);emit('cancel')}
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel()}}
  cleanup=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',cancel);window.removeEventListener('blur',cancel);window.removeEventListener('keydown',escape,true);target.removeEventListener('lostpointercapture',cancel);cleanup=undefined;if(target.hasPointerCapture(event.pointerId))target.releasePointerCapture(event.pointerId)}
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',cancel);window.addEventListener('blur',cancel);window.addEventListener('keydown',escape,true);target.addEventListener('lostpointercapture',cancel)
}
onBeforeUnmount(()=>{if(cleanup){cleanup();emit('cancel')}})
</script>
<template>
  <Box class="scrub-input" :class="{'is-disabled':disabled}" @keydown="key">
    <Button class="scrub-prefix" variant="quiet" :disabled="disabled" :aria-label="`拖动调整${label}`" :title="`${label} · 拖动调整，Shift 加速，Alt 精调`" tabindex="-1" @pointerdown="scrub">{{ prefix||label }}</Button>
    <TextField v-model="draft" type="text" inputmode="decimal" role="spinbutton" :aria-label="label" :aria-valuenow="modelValue" :aria-valuemin="Number.isFinite(min)?min:undefined" :aria-valuemax="Number.isFinite(max)?max:undefined" :aria-invalid="invalid" :disabled="disabled" @input="dirty=true" @focus="previous=modelValue" @blur="commit" />
  </Box>
</template>
