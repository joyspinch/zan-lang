const cellRefPattern = /\[([^\]]+)\]/g
const formulaMetaKey = Symbol('zanGridFormulaMeta')

type FormulaMeta = Record<string, string>
type FormulaTokenType = 'number' | 'string' | 'boolean' | 'null' | 'field' | 'operator' | 'leftParen' | 'rightParen'

interface FormulaToken {
  type: FormulaTokenType
  value: string | number | boolean | null
}

const isFormulaString = (value: any): value is string => {
  return typeof value === 'string' && value.startsWith('=')
}

const getFormulaMeta = (row: any): FormulaMeta => {
  if (!row || typeof row !== 'object') {
    return {}
  }
  const meta = row[formulaMetaKey]
  if (!meta || typeof meta !== 'object') {
    return {}
  }
  return meta as FormulaMeta
}

const setFormulaMeta = (row: any, meta: FormulaMeta) => {
  if (!row || typeof row !== 'object') {
    return
  }

  if (Object.keys(meta).length === 0) {
    delete row[formulaMetaKey]
    return
  }

  row[formulaMetaKey] = meta
}

const isSameFormulaMeta = (left: FormulaMeta, right: FormulaMeta): boolean => {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) {
    return false
  }

  return leftKeys.every(key => left[key] === right[key])
}

const getFormulaEntries = (row: any): Array<[string, string]> => {
  if (!row || typeof row !== 'object') {
    return []
  }

  const meta = { ...getFormulaMeta(row) }

  Object.keys(row).forEach((field) => {
    const value = row[field]
    if (isFormulaString(value)) {
      meta[field] = value.slice(1)
    }
  })

  return Object.entries(meta)
}

const toNumber = (value: any): number => {
  const parsed = Number(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

const isDigit = (char: string) => char >= '0' && char <= '9'
const isIdentifierStart = (char: string) => /[A-Za-z_$]/.test(char)
const isIdentifierPart = (char: string) => /[A-Za-z0-9_$]/.test(char)

const readStringToken = (expression: string, start: number): { token: FormulaToken; nextIndex: number } => {
  const quote = expression[start]
  let value = ''
  let index = start + 1

  while (index < expression.length) {
    const char = expression[index]
    if (char === '\\') {
      const nextChar = expression[index + 1]
      if (!nextChar) {
        throw new Error('Invalid escape sequence')
      }

      if (nextChar === 'n') {
        value += '\n'
      } else if (nextChar === 'r') {
        value += '\r'
      } else if (nextChar === 't') {
        value += '\t'
      } else {
        value += nextChar
      }
      index += 2
      continue
    }

    if (char === quote) {
      return {
        token: {
          type: 'string',
          value
        },
        nextIndex: index + 1
      }
    }

    value += char
    index += 1
  }

  throw new Error('Unterminated string literal')
}

const tokenizeFormulaExpression = (expression: string): FormulaToken[] => {
  const tokens: FormulaToken[] = []
  let index = 0

  while (index < expression.length) {
    const char = expression[index]

    if (/\s/.test(char)) {
      index += 1
      continue
    }

    if (char === '[') {
      const closeIndex = expression.indexOf(']', index + 1)
      if (closeIndex < 0) {
        throw new Error('Unterminated field reference')
      }

      const field = expression.slice(index + 1, closeIndex).trim()
      if (!field) {
        throw new Error('Empty field reference')
      }

      tokens.push({
        type: 'field',
        value: field
      })
      index = closeIndex + 1
      continue
    }

    if (char === '\'' || char === '"') {
      const stringToken = readStringToken(expression, index)
      tokens.push(stringToken.token)
      index = stringToken.nextIndex
      continue
    }

    if (char === '(') {
      tokens.push({
        type: 'leftParen',
        value: char
      })
      index += 1
      continue
    }

    if (char === ')') {
      tokens.push({
        type: 'rightParen',
        value: char
      })
      index += 1
      continue
    }

    const threeCharOperator = expression.slice(index, index + 3)
    if (threeCharOperator === '===' || threeCharOperator === '!==') {
      tokens.push({
        type: 'operator',
        value: threeCharOperator
      })
      index += 3
      continue
    }

    const twoCharOperator = expression.slice(index, index + 2)
    if (['>=', '<=', '==', '!=', '&&', '||'].includes(twoCharOperator)) {
      tokens.push({
        type: 'operator',
        value: twoCharOperator
      })
      index += 2
      continue
    }

    if (['+', '-', '*', '/', '%', '>', '<', '!'].includes(char)) {
      tokens.push({
        type: 'operator',
        value: char
      })
      index += 1
      continue
    }

    if (isDigit(char) || (char === '.' && isDigit(expression[index + 1] || ''))) {
      let end = index + 1
      while (end < expression.length && /[0-9.]/.test(expression[end])) {
        end += 1
      }

      const numberText = expression.slice(index, end)
      const value = Number(numberText)
      if (!Number.isFinite(value)) {
        throw new Error('Invalid number literal')
      }

      tokens.push({
        type: 'number',
        value
      })
      index = end
      continue
    }

    if (isIdentifierStart(char)) {
      let end = index + 1
      while (end < expression.length && isIdentifierPart(expression[end])) {
        end += 1
      }

      const identifier = expression.slice(index, end)
      if (identifier === 'true' || identifier === 'false') {
        tokens.push({
          type: 'boolean',
          value: identifier === 'true'
        })
        index = end
        continue
      }

      if (identifier === 'null') {
        tokens.push({
          type: 'null',
          value: null
        })
        index = end
        continue
      }

      throw new Error(`Unsupported identifier: ${identifier}`)
    }

    throw new Error(`Unsupported token: ${char}`)
  }

  return tokens
}

const normalizeFieldValue = (value: any): any => {
  if (typeof value === 'string') {
    return value
  }

  return toNumber(value)
}

const applyUnaryOperator = (operator: string, value: any) => {
  if (operator === '!') {
    return !value
  }

  if (operator === '+') {
    return Number(value)
  }

  if (operator === '-') {
    return -Number(value)
  }

  throw new Error(`Unsupported unary operator: ${operator}`)
}

const applyBinaryOperator = (operator: string, left: any, right: any) => {
  switch (operator) {
    case '||':
      return left || right
    case '&&':
      return left && right
    case '==':
      // eslint-disable-next-line eqeqeq
      return left == right
    case '!=':
      // eslint-disable-next-line eqeqeq
      return left != right
    case '===':
      return left === right
    case '!==':
      return left !== right
    case '>':
      return left > right
    case '>=':
      return left >= right
    case '<':
      return left < right
    case '<=':
      return left <= right
    case '+':
      if (typeof left === 'string' || typeof right === 'string') {
        return String(left) + String(right)
      }
      return Number(left) + Number(right)
    case '-':
      return Number(left) - Number(right)
    case '*':
      return Number(left) * Number(right)
    case '/':
      return Number(left) / Number(right)
    case '%':
      return Number(left) % Number(right)
    default:
      throw new Error(`Unsupported operator: ${operator}`)
  }
}

const createFormulaParser = (tokens: FormulaToken[], getFieldValue: (field: string) => any) => {
  let index = 0

  const peek = () => tokens[index]
  const consume = () => {
    const token = tokens[index]
    index += 1
    return token
  }

  const parsePrimary = (): any => {
    const token = consume()
    if (!token) {
      throw new Error('Unexpected end of expression')
    }

    if (token.type === 'number' || token.type === 'string' || token.type === 'boolean' || token.type === 'null') {
      return token.value
    }

    if (token.type === 'field') {
      return normalizeFieldValue(getFieldValue(String(token.value)))
    }

    if (token.type === 'leftParen') {
      const value = parseLogicalOr()
      const closing = consume()
      if (!closing || closing.type !== 'rightParen') {
        throw new Error('Missing closing parenthesis')
      }
      return value
    }

    throw new Error('Unexpected token')
  }

  const parseUnary = (): any => {
    const token = peek()
    if (token?.type === 'operator' && ['!', '+', '-'].includes(String(token.value))) {
      consume()
      return applyUnaryOperator(String(token.value), parseUnary())
    }

    return parsePrimary()
  }

  const parseMultiplicative = (): any => {
    let value = parseUnary()

    while (true) {
      const token = peek()
      if (!token || token.type !== 'operator' || !['*', '/', '%'].includes(String(token.value))) {
        break
      }

      consume()
      value = applyBinaryOperator(String(token.value), value, parseUnary())
    }

    return value
  }

  const parseAdditive = (): any => {
    let value = parseMultiplicative()

    while (true) {
      const token = peek()
      if (!token || token.type !== 'operator' || !['+', '-'].includes(String(token.value))) {
        break
      }

      consume()
      value = applyBinaryOperator(String(token.value), value, parseMultiplicative())
    }

    return value
  }

  const parseComparison = (): any => {
    let value = parseAdditive()

    while (true) {
      const token = peek()
      if (!token || token.type !== 'operator' || !['>', '>=', '<', '<='].includes(String(token.value))) {
        break
      }

      consume()
      value = applyBinaryOperator(String(token.value), value, parseAdditive())
    }

    return value
  }

  const parseEquality = (): any => {
    let value = parseComparison()

    while (true) {
      const token = peek()
      if (!token || token.type !== 'operator' || !['==', '!=', '===', '!=='].includes(String(token.value))) {
        break
      }

      consume()
      value = applyBinaryOperator(String(token.value), value, parseComparison())
    }

    return value
  }

  const parseLogicalAnd = (): any => {
    let value = parseEquality()

    while (true) {
      const token = peek()
      if (!token || token.type !== 'operator' || token.value !== '&&') {
        break
      }

      consume()
      value = applyBinaryOperator(String(token.value), value, parseEquality())
    }

    return value
  }

  const parseLogicalOr = (): any => {
    let value = parseLogicalAnd()

    while (true) {
      const token = peek()
      if (!token || token.type !== 'operator' || token.value !== '||') {
        break
      }

      consume()
      value = applyBinaryOperator(String(token.value), value, parseLogicalAnd())
    }

    return value
  }

  return {
    parse() {
      const value = parseLogicalOr()
      if (index < tokens.length) {
        throw new Error('Unexpected trailing token')
      }
      return value
    }
  }
}

export const clearFormulaField = <TRow extends Record<string, any>>(row: TRow, field: string): TRow => {
  if (!row || typeof row !== 'object') {
    return row
  }

  const currentMeta = getFormulaMeta(row)
  if (!Object.prototype.hasOwnProperty.call(currentMeta, field)) {
    return row
  }

  const nextMeta = { ...currentMeta }
  delete nextMeta[field]
  setFormulaMeta(row, nextMeta)
  return row
}

export const evaluateFormulaCell = (
  row: any,
  expression: string,
  getFieldValue: (field: string) => any
) => {
  try {
    const normalizedExpression = expression.replace(cellRefPattern, (_, field: string) => `[${String(field).trim()}]`)
    const parser = createFormulaParser(tokenizeFormulaExpression(normalizedExpression), (field) => getFieldValue(field))
    return parser.parse()
  } catch {
    return '#ERROR!'
  }
}

const hasRowFormula = (row: any): boolean => {
  if (!row || typeof row !== 'object') {
    return false
  }
  const existingMeta = row[formulaMetaKey]
  if (existingMeta && typeof existingMeta === 'object') {
    for (const _key in existingMeta) {
      if (Object.prototype.hasOwnProperty.call(existingMeta, _key)) {
        return true
      }
    }
  }
  for (const field in row) {
    if (Object.prototype.hasOwnProperty.call(row, field) && isFormulaString(row[field])) {
      return true
    }
  }
  return false
}

export const evaluateFormulasForRow = (row: any): any => {
  if (!hasRowFormula(row)) {
    return row
  }

  const formulaEntries = getFormulaEntries(row)
  if (formulaEntries.length === 0) {
    return row
  }

  let rowChanged = false
  const clone = { ...row }
  const nextMeta: FormulaMeta = {}
  for (let i = 0; i < formulaEntries.length; i += 1) {
    const [field, expression] = formulaEntries[i]
    nextMeta[field] = expression
  }

  for (let i = 0; i < formulaEntries.length; i += 1) {
    const [field, expression] = formulaEntries[i]
    const currentValue = clone[field]
    const evaluated = evaluateFormulaCell(row, expression, (refField) => clone[refField])
    if (evaluated !== currentValue || isFormulaString(row[field])) {
      clone[field] = evaluated
      rowChanged = true
    }
  }

  setFormulaMeta(clone, nextMeta)

  if (rowChanged) {
    return clone
  }

  if (!isSameFormulaMeta(getFormulaMeta(row), nextMeta)) {
    return clone
  }

  return row
}

export const evaluateFormulasForRows = (rows: any[]): any[] => {
  let nextRows: any[] | null = null
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    const evaluated = evaluateFormulasForRow(row)
    if (evaluated !== row) {
      if (!nextRows) {
        nextRows = rows.slice()
      }
      nextRows[i] = evaluated
    }
  }
  return nextRows || rows
}

export const evaluateFormulasForRowSubset = (rows: any[], targetRows: ReadonlySet<any>): any[] => {
  if (targetRows.size === 0) {
    return rows
  }
  let nextRows: any[] | null = null
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    if (!targetRows.has(row)) {
      continue
    }
    const evaluated = evaluateFormulasForRow(row)
    if (evaluated !== row) {
      if (!nextRows) {
        nextRows = rows.slice()
      }
      nextRows[i] = evaluated
    }
  }
  return nextRows || rows
}
