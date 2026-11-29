// @vitest-environment happy-dom
import {afterEach,describe,expect,it} from 'vitest'
import {createApp,h,nextTick,ref,type App} from 'vue'
import ScrubInput from './ScrubInput.vue'
let app:App,host:HTMLElement
function mount(){const value=ref(120);host=document.createElement('div');document.body.append(host);app=createApp({render:()=>h(ScrubInput,{modelValue:value.value,label:'X',min:0,max:500,step:2,'onUpdate:modelValue':v=>{value.value=v}})});app.mount(host);return{value,input:host.querySelector('input')!}}
afterEach(()=>{app.unmount();host.remove()})
describe('ScrubInput keyboard and commit',()=>{
 it('evaluates arithmetic on Enter and blur, and clamps bounds',async()=>{const {value,input}=mount();input.value='200*1.5';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await nextTick();expect(value.value).toBe(300);input.value='1000+20';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new FocusEvent('blur'));expect(value.value).toBe(500)})
 it('supports arrow increments and Escape restoring the focus value',async()=>{const {value,input}=mount();input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',shiftKey:true,bubbles:true}));await nextTick();expect(value.value).toBe(140);input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await nextTick();expect(value.value).toBe(120);input.dispatchEvent(new FocusEvent('blur'));expect(value.value).toBe(120)})
 it('does not round stored precision on an untouched blur',async()=>{const {value,input}=mount();value.value=120.00123456;await nextTick();expect(input.value).toBe('120');input.focus();input.dispatchEvent(new FocusEvent('blur'));expect(value.value).toBe(120.00123456)})
 it('rejects executable input without changing the value',async()=>{const {value,input}=mount();input.value='globalThis.alert(1)';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new FocusEvent('blur'));expect(value.value).toBe(120);await nextTick();expect(input.value).toBe('120')})
})
