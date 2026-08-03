/**
 * Minimal recursive-descent arithmetic evaluator (+ - * / % ^, parens,
 * unary minus). Deliberately avoids `eval`/`Function` so a tool-calling
 * agent can never smuggle in arbitrary JS via the calculator tool.
 */
export function evaluateArithmetic(expression: string): number {
  const tokens = tokenize(expression);
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseExpr(): number {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = next();
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }

  function parseTerm(): number {
    let value = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = next();
      const rhs = parsePower();
      if ((op === '/' || op === '%') && rhs === 0) {
        throw new Error('Division by zero');
      }
      value = op === '*' ? value * rhs : op === '/' ? value / rhs : value % rhs;
    }
    return value;
  }

  function parsePower(): number {
    const base = parseUnary();
    if (peek() === '^') {
      next();
      return Math.pow(base, parsePower());
    }
    return base;
  }

  function parseUnary(): number {
    if (peek() === '-') {
      next();
      return -parseUnary();
    }
    if (peek() === '+') {
      next();
      return parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const token = next();
    if (token === undefined) {
      throw new Error('Unexpected end of expression');
    }
    if (token === '(') {
      const value = parseExpr();
      if (next() !== ')') {
        throw new Error('Missing closing parenthesis');
      }
      return value;
    }
    const num = Number(token);
    if (Number.isNaN(num)) {
      throw new Error(`Unexpected token "${token}"`);
    }
    return num;
  }

  const result = parseExpr();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos]}"`);
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not a finite number');
  }
  return result;
}

function tokenize(expression: string): string[] {
  const tokens: string[] = [];
  const re = /\s*(\d+\.?\d*|\.\d+|[()+\-*/%^])\s*/y;
  let index = 0;

  while (index < expression.length) {
    re.lastIndex = index;
    const match = re.exec(expression);
    if (!match || match.index !== index) {
      throw new Error(`Invalid character in expression at position ${index}`);
    }
    tokens.push(match[1]);
    index = re.lastIndex;
  }

  return tokens;
}
