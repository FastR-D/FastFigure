export interface ProductUser{id:string;name:string;email:string;role:'user'|'admin';enabled:boolean;subject:string}
export type ProjectRole='owner'|'maintainer'|'editor'|'commenter'|'viewer'|''
export interface ProjectAccess{hasAccess:boolean;projectId:string;projectName:string;myRole:ProjectRole;canRequestAccess:boolean;canRead:boolean;canWrite:boolean;canComment:boolean;canInvite:boolean;canManage:boolean;canUseHarness:boolean}
export interface ProductProject extends ProjectAccess{id:string;name:string;revision:number;payload:{figure?:unknown};archived:boolean;updatedAt:string;ownerId:string;ownerName:string;teamId:string;teamName:string;visibility:'private'|'team';memberCount:number}
export interface ProductTeam{id:string;name:string;slug:string;myRole:'owner'|'admin'|'member';memberCount:number;projectCount:number}
export interface Member{userId:string;name:string;email:string;role:string;source?:string}
export interface Invitation{id:string;email:string;role:string;message:string;status:string;expiresAt:string}
export interface Share{id:string;permission:'read'|'comment';label:string;expiresAt:string|null;revokedAt:string|null}
export interface CommentThread{id:string;shareId:string|null;authorName:string;targetType:string;targetRef:{id?:string;label?:string};status:'open'|'resolved';messages:{id:string;authorName:string;body:string;createdAt:string}[]}
export interface Checkpoint{id:string;label:string;note:string;source:string;createdAt:string}
export interface AccessRequest{id:string;userId:string;name:string;requestedRole:string;message:string;status:string}
export const roleLabel=(role:string)=>({owner:'所有者',maintainer:'维护者',editor:'编辑者',commenter:'评论者',viewer:'查看者',admin:'管理员',member:'成员'}[role]??role)
export const projectId=()=>new URL(location.href).searchParams.get('project')??''
export function projectURL(path=''){const id=projectId();if(!id)throw new Error('请从管理台打开项目');return `/api/projects/${encodeURIComponent(id)}${path}`}
export class ProductAPIError extends Error{constructor(readonly status:number,message:string){super(message)}}
export async function productAPI<T=unknown>(path:string,init?:RequestInit):Promise<T>{const response=await fetch(path,{...init,headers:{'Content-Type':'application/json',...init?.headers}});const value=await response.json();if(!response.ok)throw new ProductAPIError(response.status,value.error??`请求失败 (${response.status})`);return value as T}
export const mutation=(method:string,value:unknown={}):RequestInit=>({method,body:JSON.stringify(value)})
export const putRecord=async(kind:string,id:string,revision:number,data:unknown)=>productAPI<{revision:number}>(projectURL(`/records/${kind}/${encodeURIComponent(id)}`),mutation('PUT',{revision,data}))
export const records=async<T>(kind:string)=>productAPI<{id:string;revision:number;data:T}[]>(projectURL(`/records/${kind}`))
