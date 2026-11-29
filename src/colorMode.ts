import { shallowRef } from 'vue'
import { initColorMode } from '@fastrd/ui-foundation'

// One preference controls the portal, native dialogs and the workbench.
export const colorMode = initColorMode({ storageKey: 'fastfigure.color-mode' })
export const resolvedColorMode = shallowRef(colorMode.resolved)
const unsubscribe = colorMode.subscribe(state => { resolvedColorMode.value = state.resolved })
if (import.meta.hot) import.meta.hot.dispose(() => { unsubscribe(); colorMode.dispose() })
