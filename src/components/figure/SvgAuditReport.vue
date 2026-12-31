<script setup lang="ts">
import { Box, Button, Disclosure, DisclosureTrigger, Text } from '@fastrd/ui-vue'
import type { SvgAuditCode, SvgAuditReport } from '../../core/svgAuditContract'

withDefaults(defineProps<{ report: SvgAuditReport; expanded?: boolean }>(), { expanded: false })
const emit = defineEmits<{ locate: [elementId: string] }>()

const codeLabels: Record<SvgAuditCode, string> = {
  shape_overlap: '节点重叠',
  blocked_route: '连线受阻',
  connector_through_shape: '连线穿框',
  connector_through_text: '连线穿字',
  connector_overlap: '连线共线重叠',
  label_collision: '标签遮挡',
  label_on_connector: '标签压线',
  label_on_border: '标签压边框',
  canvas_overflow: '画布越界',
  text_overflow: '文字溢出',
  unrendered_markup: '未渲染 TeX',
  small_font: '字号偏小',
  thin_stroke: '描边过细',
  connector_crossing: '连线交叉',
  alignment_error: '中线近对齐偏差',
  edge_misaligned: '边沿错位',
  title_baseline_misaligned: '标题基线不齐',
  grayscale_ambiguous: '灰度难区分',
  awkward_aspect_ratio: '纵横比失衡',
}
</script>
<template>
  <Disclosure :open="expanded" class="publication-report" aria-label="SVG 结构审计">
    <DisclosureTrigger size="xs">
      结构审计 · {{ report.passedHard ? '硬检查通过' : `${report.hardCount} 项硬错误` }} · {{ report.softCount }} 项建议
    </DisclosureTrigger>
    <Text class="muted-caption">
      重叠 {{ report.metrics.shapeOverlaps }} · 穿框/穿字 {{ report.metrics.connectorsThroughShapes + report.metrics.connectorsThroughText }} ·
      共线 {{ report.metrics.connectorOverlaps }} · 标签冲突 {{ report.metrics.labelCollisions }} ·
      对齐建议 {{ report.metrics.alignmentErrors }} · 灰度提示 {{ report.metrics.grayscaleAmbiguities }}
    </Text>
    <Text v-if="!report.issues.length" class="muted-caption">未检出几何、连线、标记或灰度对比问题。</Text>
    <Box v-for="issue in report.issues" :key="issue.id" class="publication-issue">
      <Button
        size="xs"
        variant="quiet"
        :aria-label="`定位审计问题 ${issue.code} ${issue.elementId}`"
        @click="emit('locate', issue.elementId)"
      >
        [{{ issue.severity === 'hard' ? '硬错误' : '建议' }}] {{ codeLabels[issue.code] }} · {{ issue.elementId }}
      </Button>
      <Text :class="issue.severity === 'hard' ? 'error-text' : 'muted-caption'">{{ issue.message }}</Text>
      <Text class="muted-caption">建议：{{ issue.patchHint }}</Text>
    </Box>
  </Disclosure>
</template>
