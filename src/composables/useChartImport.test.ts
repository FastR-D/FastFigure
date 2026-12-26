import {expect,it} from 'vitest'
import {useChartImport} from './useChartImport'

it('updates automatic provenance, keeps citations and ignores a late read after paste',async()=>{
  let text=''
  const form=useChartImport('用户导入文件：A.csv\nAuthor, table 2',value=>{text=value})
  const upload=(file:File)=>form.file({target:{files:[file]}} as unknown as Event)
  await upload(new File(['x,y\na,1\nb,2'],'B.csv'))
  expect(form.dataSource.value).toMatch(/^用户导入文件：B.csv · SHA-256 [a-f0-9]{64}\nAuthor, table 2$/)
  const previous=form.dataSource.value
  await upload(new File(['x,y\na,1\nb,3'],'B.csv'))
  expect(form.dataSource.value).not.toBe(previous)
  const late=upload(new File(['file'],'C.csv'))
  form.changeTable('clipboard')
  await late
  expect(text).toBe('clipboard')
  expect(form.dataSource.value).toBe('Author, table 2')
  expect(form.pending.value).toBe(false)
})
