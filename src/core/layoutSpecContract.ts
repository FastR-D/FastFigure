import { z } from 'zod'
import { publicationSettingsSchema } from './publicationContract.ts'

const name = z.string().trim().min(1)
const id = name.max(240)
const classes = z.union([name, z.array(name)]).optional()
const side = z.enum(['auto', 'left', 'right', 'top', 'bottom'])
export const layoutSpecEdgeSchema = z.strictObject({
  id: id.optional(),
  from: id,
  to: id,
  label: z.string().max(120).optional(),
  class: classes,
  kind: z.enum(['flow', 'residual', 'cond', 'loss', 'control', 'dashed']).optional(),
  fromSide: side.optional(),
  toSide: side.optional(),
  bidirectional: z.boolean().optional(),
})
export type LayoutSpecEdge = z.infer<typeof layoutSpecEdgeSchema>

const common = { id, class: classes, role: name.optional() }
const label = name.max(100)
const titled = { ...common, label, sublabel: z.string().max(240).optional() }
const lines = z.array(z.string()).min(1).max(240)
const leaves = [
  z.strictObject({
    ...titled,
    kind: z.literal('module'),
    iconId: name.optional(),
    emphasis: z.enum(['normal', 'hero', 'solid', 'muted']).optional(),
  }),
  z.strictObject({ ...titled, kind: z.literal('io'), dashed: z.boolean().optional() }),
  z.strictObject({ ...common, kind: z.literal('op'), symbol: name.max(100), label: label.optional() }),
  z.strictObject({ ...titled, kind: z.literal('tensor') }),
  z.strictObject({ ...titled, kind: z.literal('trapezoid'), dir: z.enum(['compress', 'expand']).optional() }),
  z.strictObject({ ...common, kind: z.literal('equation'), lines, label: label.optional() }),
  z.strictObject({ ...common, kind: z.literal('code'), lines, title: label.optional() }),
  z.strictObject({ ...common, kind: z.literal('note'), label, items: lines.optional() }),
] as const
export type LayoutSpecLeaf = z.infer<(typeof leaves)[number]>
const instance = z.strictObject({
  ...common,
  kind: z.undefined().optional(),
  use: name,
  with: z.record(name, z.unknown()).optional(),
})
const group = z.strictObject({
  ...common,
  kind: z.enum(['row', 'col', 'grid', 'panel', 'stack']),
  title: label.optional(),
  subtitle: label.optional(),
  repeat: name.optional(),
  gap: z.enum(['xs', 'sm', 'md', 'lg']).optional(),
  align: z.enum(['start', 'center', 'end', 'stretch']).optional(),
  frame: z.enum(['card', 'dashed', 'tinted', 'none']).optional(),
  layout: z.enum(['row', 'col', 'grid']).optional(),
  columns: z.number().int().min(1).max(6).optional(),
})
export type LayoutSpecContainer = z.infer<typeof group> & { children: LayoutSpecNode[] }
export type LayoutSpecNode = LayoutSpecContainer | LayoutSpecLeaf | z.infer<typeof instance>
const container = group.extend({
  children: z
    .array(z.lazy((): z.ZodType<LayoutSpecNode> => layoutSpecNodeSchema))
    .min(1)
    .max(240),
})
export const layoutSpecNodeSchema = z.discriminatedUnion('kind', [container, ...leaves, instance])
const edges = z.array(layoutSpecEdgeSchema).max(120).optional()
const component = z.strictObject({
  params: z.union([z.record(name, z.union([z.string(), z.number(), z.null()])), z.array(name)]).optional(),
  node: layoutSpecNodeSchema,
  edges,
})

const coordinates = new Set(['x', 'y', 'width', 'height', 'cx', 'cy', 'points', 'x1', 'x2', 'y1', 'y2', 'rx', 'ry', 'r'])
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

// Inspect only layout objects. A component argument named "x" may be a perfectly valid equation variable.
const coordinateFree = z.unknown().superRefine((raw, ctx) => {
  if (!record(raw)) return
  function check(value: unknown, path: (string | number)[]) {
    if (!record(value)) return
    if (path.length > 128) {
      ctx.addIssue({ code: 'custom', path, message: 'LayoutSpec 布局嵌套过深' })
      return
    }
    for (const key of Object.keys(value)) {
      if (coordinates.has(key))
        ctx.addIssue({
          code: 'custom',
          path: [...path, key],
          message: `LayoutSpec 为无坐标声明式规范，禁止写入 ${key}，请使用 row/col/grid/panel/stack 容器组织布局`,
        })
    }
    if (Array.isArray(value.children)) value.children.forEach((child, i) => check(child, [...path, 'children', i]))
  }
  check(raw.root, ['root'])
  if (record(raw.components))
    for (const [key, def] of Object.entries(raw.components)) {
      if (record(def)) check(def.node, ['components', key, 'node'])
    }
  if (record(raw.styles)) for (const [key, style] of Object.entries(raw.styles)) check(style, ['styles', key])
})

export const layoutSpecSchema = coordinateFree.pipe(
  z.strictObject({
    version: z.literal('1.0').default('1.0'),
    meta: z.strictObject({
      title: label,
      claim: z.string().optional(),
      direction: z.enum(['LR', 'TB']).optional(),
      density: z.enum(['compact', 'balanced', 'detailed']).optional(),
      targetWidthMm: publicationSettingsSchema.shape.widthMm.optional(),
      minFontPt: publicationSettingsSchema.shape.minFontPt.optional(),
      themeId: name.optional(),
      paletteId: name.optional(),
      negativePaths: z.array(name).optional(),
    }),
    styles: z.record(name, z.record(z.string(), z.unknown())).optional(),
    components: z.record(name, component).optional(),
    root: container,
    edges,
  }),
)
export type LayoutSpec = z.infer<typeof layoutSpecSchema>
