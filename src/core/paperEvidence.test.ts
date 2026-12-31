import { describe, expect, it } from 'vitest'
import { collectLatexMacros, expandLatexMacros, formatEvidencePromptBlock, indexPaperEvidence } from './paperEvidence'

describe('paper evidence indexer', () => {
  it('expands argument-free LaTeX macros and strips preamble/comments/citations', () => {
    const tex = `
\\documentclass{article}
\\newcommand{\\method}{FlowNav\\xspace}
\\newcommand{\\loss}{\\mathcal{L}_{\\text{flow}}}
\\begin{document}
\\begin{abstract}
We introduce \\method, a trajectory-guided planner for embodied navigation.
\\end{abstract}
\\section{Method}
% comment should disappear
\\method encodes observations with a frozen ViT backbone~\\cite{dosovitskiy2020} and predicts velocity fields.
\\begin{equation}
\\loss = \\mathbb{E}[\\|v_\\theta(x_t, t) - u_t\\|^2]
\\end{equation}
\\begin{figure}
\\caption{Overview of \\method encoder, flow predictor, and action decoder.}
\\end{figure}
\\section{Related Work}
Prior planners rely on discrete grid maps for navigation.
\\end{document}`

    const macros = collectLatexMacros(tex)
    expect(macros.get('method')).toBe('FlowNav')
    expect(expandLatexMacros('\\method uses \\loss', macros)).toBe('FlowNav uses \\mathcal{L}_{\\text{flow}}')

    const indexed = indexPaperEvidence(tex, 'Overview of FlowNav encoder and flow velocity predictor')
    expect(indexed.units.some(u => u.kind === 'equation' && u.text.includes('v_\\theta'))).toBe(true)
    expect(indexed.units.some(u => u.kind === 'caption' && u.text.includes('FlowNav'))).toBe(true)
    expect(indexed.units.every(u => !u.text.includes('comment should disappear'))).toBe(true)
    expect(indexed.units.every(u => !u.text.includes('dosovitskiy2020'))).toBe(true)
    expect(indexed.topUnits[0]?.section).not.toBe('Related Work')
    expect(formatEvidencePromptBlock(indexed.topUnits)).toContain('FlowNav')
  })

  it('indexes Markdown sections and display equations with bilingual queries', () => {
    const md = `
# 方法架构
系统包含跨视图注意力编码器与时序记忆读取模块，负责把历史帧特征写入记忆槽。

$$h_t = \\text{Attn}(q_t, K_{1:t}, V_{1:t})$$

# 实验设置
我们在标准基准上评估零样本泛化性能。
`
    const indexed = indexPaperEvidence(md, '跨视图注意力与记忆读取', { maxTopUnits: 2 })
    expect(indexed.topUnits.length).toBe(2)
    expect(indexed.topUnits.some(u => u.section === '方法架构')).toBe(true)
    expect(indexed.topUnits.some(u => u.kind === 'equation')).toBe(true)
  })

  it('preserves percentages in Markdown and strips only line-local LaTeX comments without truncating subsequent lines', () => {
    const md = `
# Results
Accuracy improved from 80% to 94% on this dataset.
The second experiment showed no benefit.
`
    const mdIndexed = indexPaperEvidence(md, 'Accuracy experiment')
    expect(mdIndexed.units.some(u => u.text.includes('80% to 94%'))).toBe(true)
    expect(mdIndexed.units.some(u => u.text.includes('second experiment'))).toBe(true)

    const tex = `
\\section{Results}
Accuracy reached 94\\% on this benchmark. % inline note to drop
The second experiment still ran cleanly.
`
    const texIndexed = indexPaperEvidence(tex, 'Accuracy benchmark')
    expect(texIndexed.units.some(u => u.text.includes('94%'))).toBe(true)
    expect(texIndexed.units.some(u => u.text.includes('second experiment'))).toBe(true)
    expect(texIndexed.units.every(u => !u.text.includes('inline note'))).toBe(true)
  })
})
