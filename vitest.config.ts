import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'
import { assistantReactShim } from './vite.config.ts'

export default defineConfig({ plugins:[vue()], resolve:{ alias:assistantReactShim }, test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'] } })
