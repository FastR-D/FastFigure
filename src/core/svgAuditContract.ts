import {z} from 'zod'

const hardCodes=[
  'shape_overlap','blocked_route','connector_through_shape','connector_through_text','connector_overlap',
  'label_collision','label_on_connector','label_on_border','canvas_overflow','text_overflow',
  'unrendered_markup','small_font','thin_stroke',
] as const
const softCodes=[
  'connector_crossing','alignment_error','edge_misaligned','title_baseline_misaligned',
  'grayscale_ambiguous','awkward_aspect_ratio',
] as const
export const svgAuditCodeSchema=z.enum([...hardCodes,...softCodes])
export type SvgAuditCode=z.infer<typeof svgAuditCodeSchema>
export const auditSeverity=(code:SvgAuditCode)=>hardCodes.some(value=>value===code)?'hard' as const:'soft' as const

const count=z.number().int().nonnegative()
const positive=z.number().positive()
const text=z.string().min(1)
export const svgAuditIssueSchema=z.strictObject({
  id:text,code:svgAuditCodeSchema,severity:z.enum(['hard','soft']),elementId:text,
  relatedIds:z.array(text).optional(),
  region:z.strictObject({x:z.number(),y:z.number(),width:z.number().nonnegative(),height:z.number().nonnegative()}).optional(),
  message:text,patchHint:text,
}).refine(issue=>issue.severity===auditSeverity(issue.code),'问题等级与检查项不一致')
export type SvgAuditIssue=z.infer<typeof svgAuditIssueSchema>

export const svgAuditReportSchema=z.strictObject({
  version:z.literal(1),engine:z.literal('fastfigure-svg-audit-v1'),
  passedHard:z.boolean(),hardCount:count,softCount:count,
  canvas:z.strictObject({width:positive,height:positive}),
  publication:z.strictObject({widthMm:positive,minFontPt:positive,minStrokePt:positive}).optional(),
  metrics:z.strictObject({
    shapeOverlaps:count,blockedRoutes:count,connectorsThroughShapes:count,connectorsThroughText:count,
    connectorOverlaps:count,connectorCrossings:count,labelCollisions:count,textOverflows:count,
    unrenderedMarkups:count,alignmentErrors:count,grayscaleAmbiguities:count,aspectRatio:positive,
  }),
  issues:z.array(svgAuditIssueSchema),
}).refine(report=>report.passedHard===(report.hardCount===0),'硬错误计数与通过状态不一致')
export type SvgAuditReport=z.infer<typeof svgAuditReportSchema>
