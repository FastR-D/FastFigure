import {describe,it,expect} from 'vitest'
import {harnessPrompt} from '../core/harness.ts'
import {createExample} from '../core/model.ts'
import {iconById,searchIcons,suggestedIconIds} from './materials.ts'
import {researchMatches} from './researchIcons.ts'

describe('research vocabulary',()=>{
  it.each([
    ['火焰','paper:fire'],['冻结编码器','paper:lock'],['frozen encoder','paper:lock'],
    ['RAG','paper:search'],['向量检索','paper:search'],['embedding','mdi:layers-triple'],
    ['智能体','mdi:robot-outline'],['微调','paper:fire'],['消融实验','mdi:chart-bar'],
  ])('shares %s between the icon library and the assistant catalogue',(query,id)=>{
    expect(searchIcons(query)[0]?.id).toBe(id)
    const prompt=harnessPrompt({sessionId:'868201df-df6f-44b4-9be4-80a6a39de380',figure:createExample(),content:`请为 ${query} 选合适的图标`,selectedIds:[],catalogue:[]})
    const context=JSON.parse(prompt.split('以下是当前工程快照（最新状态优先于历史会话）：\n')[1]!.split('\n')[0]!)
    expect(context.materials.icons.map((i:{id:string})=>i.id)).toContain(id)
  })
  it('keeps category filtering and avoids substring matches in unrelated English words',()=>{
    expect(searchIcons('冻结编码器','论文线性图标').map(i=>i.id)).toEqual(['paper:lock'])
    expect(researchMatches('storage capacity and fragmentation').iconIds).toEqual([])
    expect(suggestedIconIds('capital and firewall')).not.toContain('mdi:api')
    expect(suggestedIconIds('capital and firewall')).not.toContain('paper:fire')
    expect(suggestedIconIds('用 mdi:cloud-upload-outline')).toContain('mdi:cloud-upload-outline')
  })
  it('offers meaningfully editable modules and never sets an editor lock',()=>{
    const {modules}=researchMatches('冻结编码器、可训练编码器、向量检索、特征融合、记忆库')
    expect(modules).toHaveLength(5)
    expect(modules[0]).toMatchObject({label:'Frozen encoder',type:'encoder',iconId:'paper:lock'})
    for(const item of modules){expect(iconById.has(item.iconId)).toBe(true);expect(item).not.toHaveProperty('locked')}
  })
})
