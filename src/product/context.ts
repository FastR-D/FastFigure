import {computed,shallowRef} from 'vue'
import type {ProductProject,ProductUser,ProjectAccess} from './api'
export const activeProject=shallowRef<ProductProject|null>(null)
export const activeUser=shallowRef<ProductUser|null>(null)
export const activeAccess=shallowRef<ProjectAccess|null>(null)
export const canWrite=computed(()=>activeAccess.value?.canWrite===true)
