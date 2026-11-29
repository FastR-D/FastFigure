/** Small arithmetic grammar. No JavaScript execution, identifiers, or implicit coercion. */
export function parseNumericExpression(input: string): number | null {
  if (!input.trim() || input.length > 200) return null
  const tokens = input.match(/(?:\d+(?:\.\d*)?|\.\d+)|[()+\-*/]|\S/g) ?? []
  let index = 0
  function primary(): number {
    const token = tokens[index++]
    if (token === '+' || token === '-') return (token === '-' ? -1 : 1) * primary()
    if (token === '(') { const value = sum(); if (tokens[index++] !== ')') throw Error(); return value }
    if (!token || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) throw Error()
    return Number(token)
  }
  function product(): number {
    let value = primary()
    while (tokens[index] === '*' || tokens[index] === '/') { const op = tokens[index++], right = primary(); value = op === '*' ? value * right : value / right }
    return value
  }
  function sum(): number {
    let value = product()
    while (tokens[index] === '+' || tokens[index] === '-') { const op = tokens[index++], right = product(); value = op === '+' ? value + right : value - right }
    return value
  }
  try { const value = sum(); return index === tokens.length && Number.isFinite(value) ? value : null } catch { return null }
}
export const numericStep = (step: number, shift = false, alt = false) => step * (shift ? 10 : alt ? .5 : 1)
