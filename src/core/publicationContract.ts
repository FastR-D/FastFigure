import {z} from 'zod'
export const publicationSettingsSchema=z.object({version:z.literal(1),widthMm:z.number().finite().min(20).max(420),minFontPt:z.number().finite().min(1).max(24),minStrokePt:z.number().finite().min(.05).max(3),showTitle:z.boolean()}).strict()
export type PublicationSettings=z.infer<typeof publicationSettingsSchema>
export const defaultPublicationSettings:PublicationSettings={version:1,widthMm:88.9,minFontPt:9,minStrokePt:.25,showTitle:false}
export const publicationSizeReferences=[{name:'IEEE 单栏参考 · 88.9 mm',widthMm:88.9},{name:'IEEE 双栏参考 · 182 mm',widthMm:182}]
export const publicationSizeSource='https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/create-graphics-for-your-article/resolution-and-size/'
export const publicationTypeSource='https://conferences.ieeeauthorcenter.ieee.org/write-your-paper/improve-your-graphics/'
export interface PublicationMeasure {objectId:string;kind:'node'|'container'|'edge'|'document';label:string;field:string;sample:string;minPt:number;maxPt:number;parts:number;transformed:boolean}
export interface PublicationReport {version:1;engine:'native-svg-physical-v1';widthMm:number;heightMm:number;pointsPerUnit:number;textFields:number;strokeObjects:number;minFontPt:number|null;minStrokePt:number|null;smallText:number;thinStroke:number;total:number;omitted:number;issues:(PublicationMeasure&{reason:'text'|'stroke'})[]}

/** Suggested sizes in printed points. Applying a preset leaves title visibility to the caller. */
function venue<const T extends string>(id:T,name:string,widthMm:number,minFontPt:number,title:number,label:number,caption=minFontPt){
  return {id,name,widthMm,minFontPt,minStrokePt:defaultPublicationSettings.minStrokePt,typeScale:{title,label,caption,small:minFontPt}}
}
export const publicationVenuePresets=[
  venue('neurips','NeurIPS / ICLR 通栏',140,7,9,8),
  venue('icml','ICML 双栏',171,7,9,8),
  venue('cvpr','CVPR 双栏',174,7,9,8),
  venue('aaai','AAAI 双栏',177,7,9,8),
  venue('ieee_1col','IEEE 单栏',88.9,8,10,9),
  venue('ieee_2col','IEEE 双栏',182,8,10,9),
  venue('nature_1col','Nature 单栏',89,6,7,7),
  venue('nature_2col','Nature 双栏',183,6,7,7),
  venue('slides_16_9','演示文稿 16:9',254,10,16,14,12),
] as const
export type VenuePresetId=typeof publicationVenuePresets[number]['id']
