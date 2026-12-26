<script setup lang="ts">
import {Box,Field,Text,TextField} from '@fastrd/ui-vue'
import type {ReferenceGuide} from '../../core/referenceInputs'
const props=defineProps<{guide?:ReferenceGuide;disabled?:boolean}>()
const emit=defineEmits<{change:[guide:ReferenceGuide]}>()
const fields=[
  {key:'borrow',label:'借鉴什么',placeholder:'例如分组留白与箭头方向'},
  {key:'avoid',label:'不要沿用',placeholder:'例如原文标签、数值和标志'},
  {key:'target',label:'用在哪里',placeholder:'例如右侧解码分支'},
] as const
function update(key:keyof ReferenceGuide,event:Event){
  emit('change',{borrow:'',avoid:'',target:'',...props.guide,[key]:(event.target as HTMLInputElement).value})
}
</script>
<template>
  <Box class="reference-guide-fields">
    <Field v-for="field in fields" :key="field.key">
      <Text>{{ field.label }}</Text>
      <TextField :value="guide?.[field.key]??''" :aria-label="field.label" :placeholder="field.placeholder" :maxlength="field.key==='target'?120:240" :disabled="disabled" @input="update(field.key,$event)" />
    </Field>
  </Box>
</template>
