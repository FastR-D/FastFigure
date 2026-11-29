import {shallowRef} from 'vue'
import type {ProductProject} from './api'
export const activeProject=shallowRef<ProductProject|null>(null)
