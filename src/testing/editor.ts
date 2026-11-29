import {createEditor as productionEditor} from '../composables/useEditor'
import type {FigureDocument} from '../core/model'
// Editor algorithm tests use an explicit synchronous storage port. Production
// always uses the authenticated PostgreSQL project API.
export function createEditor(){return productionEditor({read:()=>{try{const raw=localStorage.getItem('fastfigure.project.v2');return raw?JSON.parse(raw) as FigureDocument:undefined}catch{return undefined}},save:figure=>{localStorage.setItem('fastfigure.project.v2',JSON.stringify(figure));return true}})}
