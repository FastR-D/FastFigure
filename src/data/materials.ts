import {mentionsIconTerm,researchMatches} from './researchIcons.ts'
import {paperIcons} from './paperIcons.ts'
import themePalettes from './materials/theme-palettes.json' with {type:'json'}
import paletteData from './materials/palettes.json' with { type: 'json' }
import iconData from './materials/icons.json' with { type: 'json' }
import figureforgePalettes from './materials/figureforge-palettes.json' with {type:'json'}

export interface ColorPalette { id: string; title: string; family: string; kind: string; colors: string[]; source: string; sourceUrl: string; license: string; tags: string[] }
export interface IconElement { tag: string; attrs: Record<string, string>; children?: IconElement[] }
export interface MaterialIcon { id: string; name: string; category: string; tags: string[]; width: number; height: number; elements: IconElement[] }
export const colorPalettes: ColorPalette[] = [...paletteData.entries,...figureforgePalettes,...themePalettes]
export const paletteById = new Map(colorPalettes.map(p => [p.id, p]))
export const defaultPaletteId = 'plotly-plotly-39871828'
export const materialIcons: MaterialIcon[] = [...paperIcons,...iconData]
export const iconById = new Map(materialIcons.map(i => [i.id, i]))
export const fontFamilies = ['MiSans', 'Noto Serif SC', 'JetBrains Mono', 'Comic Sans MS', 'Comic Neue', 'Patrick Hand', 'Excalifont'] as const
export const fontOptions = [{ value: 'MiSans', label: 'MiSans · 小米黑体' }, { value: 'Noto Serif SC', label: '思源宋体 · 衬线' }, { value: 'JetBrains Mono', label: 'JetBrains Mono · 代码' },{value:'Comic Sans MS',label:'Comic Sans MS · 系统 / Comic Neue 回退'},{value:'Comic Neue',label:'Comic Neue · 漫画'},{value:'Patrick Hand',label:'Patrick Hand · 手稿'},{value:'Excalifont',label:'Excalifont · 白板'}]
export function fontStack(family = 'MiSans') { if(family==='MiSans')return '"MiSans", sans-serif'; if(family==='Comic Sans MS')return '"Comic Sans MS", "Comic Neue", "MiSans", cursive';if(['Comic Neue','Patrick Hand','Excalifont'].includes(family))return `"${family}", "MiSans", cursive`;return `${['serif','sans-serif','monospace','system-ui'].includes(family)?family:`"${family}"`}, "MiSans", sans-serif` }
export function searchIcons(query: string, category = 'all') {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches=researchMatches(query)
  const icons=materialIcons.filter(icon => (category === 'all' || icon.category === category) && (
    matches.iconIds.includes(icon.id)||terms.every(term => `${icon.id} ${icon.name} ${icon.tags.join(' ')}`.toLowerCase().includes(term))))
  const rank=(i:MaterialIcon)=>matches.iconIds.includes(i.id)?matches.iconIds.indexOf(i.id):Infinity
  return icons.sort((a,b)=>rank(a)-rank(b))
}

export function suggestedIconIds(content:string){
  const query=content.toLowerCase()
  const ids=new Set(researchMatches(content).iconIds)
  for(const icon of materialIcons){
    if([icon.id,icon.name,...icon.tags.filter(term=>term.length>1&&!['paper','论文','线性',icon.category].includes(term))].some(term=>mentionsIconTerm(query,term)))ids.add(icon.id)
  }
  return ids
}
export function searchPalettes(query: string, source = 'all') {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return colorPalettes.filter(p => (source === 'all' || p.source === source) && terms.every(term => `${p.title} ${p.source} ${p.tags.join(' ')} ${p.colors.join(' ')}`.toLowerCase().includes(term)))
}
