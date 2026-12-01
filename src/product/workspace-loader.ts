import { editableFigure } from '../core/editableFigure'
import { createBlank } from '../core/model'
import type { ProductProject } from './api'

export function initialWorkspaceFigure(project: ProductProject) {
  return editableFigure(project.payload.figure ?? { ...createBlank(), title: project.name })
}
