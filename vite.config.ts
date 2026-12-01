import { compressWorkspaceAssets } from './compress-workspace-assets.ts'
import {defineConfig,type Plugin} from 'vite'
import vue from '@vitejs/plugin-vue'
import {readFileSync} from 'node:fs'

// The palette catalogue repeats source metadata and color strings thousands of times.
// Intern those strings in the web bundle while preserving the canonical JSON for tools.
function compactPalettes():Plugin{
 return{name:'compact-palette-catalogue',enforce:'post',apply:'build',transform(_code,id){
  if(!id.endsWith('/src/data/materials/palettes.json'))return
  const catalogue=JSON.parse(readFileSync(id,'utf8')) as {entries:Record<string,unknown>[];version:number;sources:unknown[]}
  const fields=Object.keys(catalogue.entries[0]!),strings:unknown[]=[],indices=new Map<unknown,number>()
  const intern=(value:unknown)=>{let index=indices.get(value);if(index===undefined){index=strings.length;strings.push(value);indices.set(value,index)}return index}
  const rows=catalogue.entries.map(entry=>fields.map(field=>{const value=entry[field]!;return Array.isArray(value)?value.map(intern):intern(value)}))
  return {code:`const strings=${JSON.stringify(strings)},fields=${JSON.stringify(fields)},rows=${JSON.stringify(rows)};export default {version:${catalogue.version},sources:${JSON.stringify(catalogue.sources)},entries:rows.map(row=>Object.fromEntries(fields.map((field,i)=>[field,Array.isArray(row[i])?row[i].map(n=>strings[n]):strings[row[i]]])))};`,map:null}
 }}
}
// assistant-ui shares its runtime with React; the standalone shim replaces React's hooks so no React ships.
export const assistantReactShim=[
 {find:/^react\/compiler-runtime$/,replacement:'@assistant-ui/tap/standalone-shim/compiler-runtime'},
 {find:/^react$/,replacement:'@assistant-ui/tap/standalone-shim'},
]
export default defineConfig({plugins:[vue(),compactPalettes(),compressWorkspaceAssets()],resolve:{alias:assistantReactShim},server:{strictPort:true,proxy:{'/api':{target:'http://127.0.0.1:5178'}}},build:{rolldownOptions:{output:{codeSplitting:{groups:[{name:'palette-catalogue',test:/materials\/palettes\.json$/}]}}}}})
