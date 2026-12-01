<script setup lang="ts">
import { Box } from '@fastrd/ui-vue'
withDefaults(defineProps<{ href: string; variant?: 'primary' | 'secondary' | 'quiet' }>(), { variant: 'secondary' })
const variants = {
  primary: 'fastui-button--primary',
  secondary: 'fastui-button--secondary',
  quiet: 'fastui-button--quiet',
}
</script>

<template>
  <Box as="a" :href="href" class="fastui-button fastui-button--sm" :class="variants[variant]"><slot /></Box>
</template>
