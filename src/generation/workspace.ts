import {Buffer} from 'buffer'
import {sha256} from '@noble/hashes/sha2.js'
// Transient generation attachments live in browser memory, never on a server filesystem.
// Project and library persistence is handled separately by the authenticated Go API.
const files=new Map<string,Buffer>();let total=0
export const randomUUID=()=>crypto.randomUUID()
export const join=(...parts:string[])=>parts.join('/').replace(/\/{2,}/g,'/')
export const resolve=(value:string)=>value
export const tmpdir=()=> 'attachments'
export async function mkdtemp(prefix:string){return prefix+randomUUID()}
export async function mkdir(_path:string,_options?:unknown){}
export async function writeFile(path:string,value:Buffer|string,_options?:unknown){const bytes=Buffer.from(value);const next=total-(files.get(path)?.length??0)+bytes.length;if(next>128_000_000)throw new Error('本页生成附件超过 128 MB，请保存项目并重新打开');files.set(path,bytes);total=next}
export function readFile(path:string):Promise<Buffer>
export function readFile(path:string,encoding:"utf8"):Promise<string>
export async function readFile(path:string,encoding?:"utf8"):Promise<Buffer|string>{const value=files.get(path);if(!value)throw new Error('本页附件已过期');return encoding?value.toString(encoding):value}
export async function rm(path:string,_options?:unknown){for(const [key,value] of files)if(key===path||key.startsWith(path+'/')){total-=value.length;files.delete(key)}}
export function createHash(algorithm:string){if(algorithm!=='sha256')throw new Error('Unsupported digest');const hash=sha256.create();return{update(value:string|Uint8Array){hash.update(typeof value==='string'?new TextEncoder().encode(value):value);return this},digest(_encoding:'hex'){return Buffer.from(hash.digest()).toString('hex')}}}
function canonical(value:unknown):string{return JSON.stringify(value,(_,v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v)}
export const isDeepStrictEqual=(a:unknown,b:unknown)=>canonical(a)===canonical(b)
