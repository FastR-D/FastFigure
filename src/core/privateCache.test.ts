import {beforeEach,afterEach,it,expect,vi} from 'vitest'
import {activatePrivateCache,announcePrivateCacheIdentity,clearPrivateCacheIdentity,privateCache,privateCacheIdentityChanged} from './privateCache'
import {cacheOriginalImage,originalImage} from './originalImages'
let storage:Map<string,string>
beforeEach(()=>{storage=new Map();vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});clearPrivateCacheIdentity()})
afterEach(()=>{clearPrivateCacheIdentity();vi.unstubAllGlobals()})
it('never loads anonymous legacy data or persists without a verified identity',()=>{
  storage.set('drafts','other user content')
  const cache=privateCache('drafts');expect(cache.read()).toBeNull();expect(()=>cache.write('text')).toThrow()
  activatePrivateCache('alice','paper');expect(privateCache('drafts').read()).toBeNull()
  expect(storage.get('drafts')).toBe('other user content')
})
it('isolates projects and accounts while personal libraries follow only their owner',()=>{
  activatePrivateCache('alice','paper');const old=privateCache('drafts');old.write('alice draft');privateCache('library','user').write('alice library')
  activatePrivateCache('alice','poster');expect(privateCache('drafts').read()).toBeNull();expect(privateCache('library','user').read()).toBe('alice library');expect(()=>old.write('stale')).toThrow()
  activatePrivateCache('bob','paper');expect(privateCache('drafts').read()).toBeNull();expect(privateCache('library','user').read()).toBeNull()
  activatePrivateCache('alice','paper');expect(privateCache('drafts').read()).toBe('alice draft')
})
it('invalidates stale tab handles before their next read or write and on logout',()=>{
  activatePrivateCache('alice','paper');const cache=privateCache('drafts');cache.write('private')
  announcePrivateCacheIdentity('bob');expect(cache.read()).toBeNull();expect(()=>cache.write('oops')).toThrow()
  expect(privateCacheIdentityChanged({key:'fastfigure.cache.identity.v1',newValue:'bob'} as StorageEvent)).toBe(true)
  clearPrivateCacheIdentity(false);expect(storage.get('fastfigure.cache.identity.v1')).toBe('bob')
  activatePrivateCache('bob','paper');const bob=privateCache('drafts');clearPrivateCacheIdentity();expect(bob.valid()).toBe(false)
})
it('does not open IndexedDB without scope, or return an image after scope changes while opening',async()=>{
  const requests:{onsuccess?:()=>void;result:{close:ReturnType<typeof vi.fn>}}[]=[]
  const open=vi.fn(()=>{const request={result:{close:vi.fn()}};requests.push(request);return request})
  vi.stubGlobal('indexedDB',{open})
  expect(await originalImage('a'.repeat(64))).toBeNull();expect(open).not.toHaveBeenCalled()
  activatePrivateCache('alice','paper');const pending=originalImage('a'.repeat(64));const aliceKey=open.mock.calls[0]
  activatePrivateCache('bob','paper');requests[0]!.onsuccess!();expect(await pending).toBeNull();expect(requests[0]!.result.close).toHaveBeenCalled()
  const other=cacheOriginalImage('a'.repeat(64),new Blob(['x']),1,1);expect(open.mock.calls[1]).not.toEqual(aliceKey)
  clearPrivateCacheIdentity();requests[1]!.onsuccess!();expect(await other).toBe(false)
})
