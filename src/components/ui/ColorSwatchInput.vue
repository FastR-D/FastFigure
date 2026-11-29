<script setup lang="ts">
import { ref, watch } from 'vue'
import { Box, Button, Text, TextField } from '@fastrd/ui-vue'
const props=withDefaults(defineProps<{modelValue:string;label:string;allowNone?:boolean;disabled?:boolean;compact?:boolean}>(),{allowNone:false})
const emit=defineEmits<{'update:modelValue':[value:string]}>()
const open=ref(false),draft=ref(props.modelValue),invalid=ref(false)
const palette=['#ffffff','#111827','#64748b','#cbd5e1','#2563eb','#60a5fa','#0d9488','#34d399','#7c3aed','#c4b5fd','#e11d48','#fda4af','#d97706','#fcd34d','#e0f2fe','#f0fdf4']
watch(()=>props.modelValue,value=>draft.value=value)
function choose(value:string){if(/^#[\da-f]{3}$/i.test(value))value='#'+[...value.slice(1)].map(c=>c+c).join('');emit('update:modelValue',value);draft.value=value;invalid.value=false;open.value=false}
function commit(){let value=draft.value.trim();if(/^[\da-f]{3}([\da-f]{3})?$/i.test(value))value='#'+value;if(/^#[\da-f]{3}([\da-f]{3})?$/i.test(value)||(props.allowNone&&value==='none'))choose(value);else{invalid.value=true;draft.value=props.modelValue}}
</script>
<template>
  <Box class="color-swatch-input" :class="{'is-compact':compact}" @keydown.esc.stop="open=false" @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node)&&(open=false)">
    <Button class="swatch-trigger" variant="quiet" :disabled="disabled" :aria-label="`${label}调色板`" :title="label" :aria-expanded="open" @click="open=!open"><Box class="color-chip" :class="{'no-color':modelValue==='none'}" :style="{backgroundColor:modelValue==='none'?'transparent':modelValue}" /></Button>
    <TextField v-if="!compact" v-model="draft" :aria-label="label" :aria-invalid="invalid" :disabled="disabled" spellcheck="false" @blur="commit" @keydown.enter.prevent="commit" />
    <Box v-if="open" class="swatch-popover studio-glass" role="group" :aria-label="`${label}调色板`"><Text class="section-eyebrow">{{ label }} · 快捷配色</Text><Box class="swatch-grid"><Button v-for="color in palette" :key="color" class="palette-swatch" :aria-label="`${label} ${color}`" :aria-pressed="modelValue===color" :style="{backgroundColor:color}" @click="choose(color)" /></Box><Button v-if="allowNone" size="xs" @click="choose('none')">无 / 透明</Button><TextField type="color" :aria-label="`${label}自定颜色`" :value="modelValue==='none'?'#ffffff':modelValue" @input="choose(($event.target as HTMLInputElement).value)" /></Box>
  </Box>
</template>
