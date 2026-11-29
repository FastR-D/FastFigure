// @vitest-environment happy-dom
import {afterEach,describe,expect,it,vi} from 'vitest'
import {createApp,h,nextTick,type App} from 'vue'
import InlineTextEditor from './InlineTextEditor.vue'
import {createEditor,editorKey,type Editor} from '../../composables/useEditor'
import {createBlank} from '../../core/model'
let app:App|undefined,editor:Editor,host:HTMLElement
async function mount(id='a'){
  const doc=createBlank();doc.containers[0]!.title='Canvas';doc.nodes=[{id:'a',parentId:'stage',kind:'rectangle',label:'Original',x:100,y:200,width:140,height:80},{id:'b',parentId:'stage',kind:'text',label:'Body',x:350,y:200,width:140,height:80}];doc.edges=[{id:'ab',source:'a',target:'b',sourcePort:'right',targetPort:'left'}]
  editor=createEditor({read:()=>doc,save:()=>true});host=document.createElement('div');document.body.append(host);app=createApp({render:()=>h(InlineTextEditor)});app.provide(editorKey,editor);app.mount(host);editor.beginTextEdit(id);await nextTick();await nextTick();return host.querySelector('textarea')!
}
function input(el:HTMLTextAreaElement,value:string){el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
afterEach(()=>{app?.unmount();editor?.dispose();host?.remove();vi.restoreAllMocks()})
describe('inline text editing lifecycle',()=>{
 it('commits on focus leaving the editor exactly once',async()=>{const el=await mount();input(el,'Committed on blur');el.dispatchEvent(new FocusEvent('focusout',{bubbles:true,relatedTarget:document.body}));expect(editor.figure.value.nodes[0]!.label).toBe('Committed on blur');expect(editor.textEdit.value).toBeNull();el.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));expect(editor.past.value).toHaveLength(1)})
 it('commits on outside pointerdown, including when another object is selected',async()=>{const el=await mount();input(el,'Outside');document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));editor.select('b');expect(editor.figure.value.nodes[0]!.label).toBe('Outside')})
 it('Escape alone cancels and subsequent blur cannot commit',async()=>{const el=await mount();input(el,'Discard');el.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));el.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));expect(editor.figure.value.nodes[0]!.label).toBe('Original');expect(editor.past.value).toHaveLength(0)})
 it('Enter commits a label while Shift+Enter and IME composition remain editable',async()=>{const el=await mount();input(el,'Label');el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true}));expect(editor.textEdit.value).not.toBeNull();el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));expect(editor.textEdit.value).not.toBeNull();el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));expect(editor.figure.value.nodes[0]!.label).toBe('Label')})
 it('keeps multiline text open on Enter and commits on Cmd+Enter',async()=>{const el=await mount('b');input(el,'First\nSecond');el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));expect(editor.textEdit.value).not.toBeNull();el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',metaKey:true,bubbles:true}));expect(editor.selectedNode.value!.label).toBe('First\nSecond')})
 it('edits edge labels inline and commits on blur',async()=>{const el=await mount('ab');expect(el).not.toBeNull();input(el,'Success');el.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));expect(editor.figure.value.edges[0]!.label).toBe('Success')})
 it('edits a container title and its detached heading together',async()=>{const el=await mount('stage');input(el,'Renamed container');el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));expect(editor.figure.value.containers[0]!.title).toBe('Renamed container');expect(editor.figure.value.nodes.find(n=>n.titleBlock)!.label).toBe('Renamed container')})
})
