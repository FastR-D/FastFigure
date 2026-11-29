import {editableFigure} from '../core/editableFigure'
import type {ProductProject} from './api'
export async function workspaceComponent(project:ProductProject){
 if(project.payload.figure)editableFigure(project.payload.figure)
 return (await import('../components/workspace/WorkspaceShell.vue')).default
}
