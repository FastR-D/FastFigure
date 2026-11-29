import {describe,expect,it} from 'vitest'
import {numericStep,parseNumericExpression} from './numericExpression'
describe('ScrubInput arithmetic grammar',()=>{
  it.each([['120+40',160],['200*1.5',300],['4 + 6 / 2',7],['(12-4)*2',16],['-10 + .5',-9.5],['2*-3',-6],['12 / (3+1)',3]])('evaluates %s with arithmetic precedence',(text,result)=>expect(parseNumericExpression(text)).toBe(result))
  it.each(['','NaN','Infinity','1/0','0/0','1e5','2**5','Math.random()','alert(1)','1;2','2abc','(1+2','1 2','1+'.repeat(200)])('rejects invalid or executable input %s',text=>expect(parseNumericExpression(text)).toBeNull())
  it('supports fast and fine increments',()=>{expect(numericStep(2)).toBe(2);expect(numericStep(2,true)).toBe(20);expect(numericStep(2,false,true)).toBe(1)})
})
