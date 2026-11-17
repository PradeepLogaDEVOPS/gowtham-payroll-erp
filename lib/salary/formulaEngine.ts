/**
 * Custom Formula Engine for Gowtham Enterprises Payroll ERP
 *
 * Safe mathematical expression tokenizer, parser, and AST evaluator.
 * NEVER uses eval(), new Function(), or arbitrary string execution.
 * Completely sandboxed, deterministic, and decimal-safe.
 */

import { roundPaise } from './calculations';

// ─────────────────────────────────────────────────────────
// AST Node Types
// ─────────────────────────────────────────────────────────

export type ASTNode =
  | { type: 'number'; value: number }
  | { type: 'variable'; name: string }
  | { type: 'unary'; op: '-' | '+'; expr: ASTNode }
  | {
      type: 'binary';
      op: '+' | '-' | '*' | '/' | '%' | '>' | '<' | '>=' | '<=' | '==' | '!=';
      left: ASTNode;
      right: ASTNode;
    }
  | {
      type: 'function';
      name: 'MIN' | 'MAX' | 'IF' | 'ROUND' | 'FLOOR' | 'CEIL';
      args: ASTNode[];
    };

// ─────────────────────────────────────────────────────────
// Tokenizer
// ─────────────────────────────────────────────────────────

type TokenType =
  | 'NUMBER'
  | 'IDENTIFIER'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'COMMA'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const APPROVED_FUNCTIONS = new Set(['MIN', 'MAX', 'IF', 'ROUND', 'FLOOR', 'CEIL']);

export const APPROVED_COMPONENTS = [
  'BASIC',
  'DA',
  'HRA',
  'CONVEYANCE',
  'MEDICAL',
  'SPECIAL',
  'OTHER_ALLOWANCE',
  'OT_EARNING',
  'BONUS',
  'INCENTIVES',
  'BASIC_DA',
  'GROSS',
  'TARGET_GROSS',
  'CALENDAR_DAYS',
  'SCHEDULED_DAYS',
  'PAID_DAYS',
  'PRESENT_DAYS',
  'ABSENT_DAYS',
  'HALF_DAYS',
  'OT_HOURS',
  'WEEKLY_OFFS',
  'HOLIDAYS',
  'DIVISOR',
  'DAILY_RATE',
  'HOURLY_RATE',
  'EARNED_BASIC',
  'EARNED_DA',
  'EARNED_GROSS',
];

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Number literals (e.g. 1000, 0.75, 12.5)
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] || ''))) {
      const start = i;
      let hasDot = false;
      while (i < input.length && (/[0-9]/.test(input[i]) || input[i] === '.')) {
        if (input[i] === '.') {
          if (hasDot) break;
          hasDot = true;
        }
        i++;
      }
      tokens.push({
        type: 'NUMBER',
        value: input.slice(start, i),
        pos: start,
      });
      continue;
    }

    // Identifiers (variable names, function names)
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        i++;
      }
      const raw = input.slice(start, i);
      tokens.push({
        type: 'IDENTIFIER',
        value: raw.toUpperCase(),
        pos: start,
      });
      continue;
    }

    // Two-character operators
    const two = input.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ type: 'OP', value: two, pos: i });
      i += 2;
      continue;
    }

    // Single-character operators and symbols
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%' || ch === '>' || ch === '<') {
      tokens.push({ type: 'OP', value: ch, pos: i });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(', pos: i });
      i++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')', pos: i });
      i++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',', pos: i });
      i++;
      continue;
    }

    throw new Error(`Unexpected character '${ch}' at position ${i}`);
  }

  tokens.push({ type: 'EOF', value: '', pos: i });
  return tokens;
}

// ─────────────────────────────────────────────────────────
// Recursive Descent Parser
// ─────────────────────────────────────────────────────────

class FormulaParser {
  private tokens: Token[];
  private current = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.current];
  }

  private advance(): Token {
    return this.tokens[this.current++];
  }

  private match(type: TokenType, value?: string): boolean {
    const tok = this.peek();
    if (tok.type !== type) return false;
    if (value !== undefined && tok.value !== value) return false;
    this.advance();
    return true;
  }

  private expect(type: TokenType, value?: string): Token {
    const tok = this.peek();
    if (tok.type !== type || (value !== undefined && tok.value !== value)) {
      throw new Error(
        `Expected '${value || type}' at position ${tok.pos}, but found '${tok.value || tok.type}'`
      );
    }
    return this.advance();
  }

  parse(): ASTNode {
    const expr = this.parseComparison();
    if (this.peek().type !== 'EOF') {
      throw new Error(`Unexpected token '${this.peek().value}' at position ${this.peek().pos}`);
    }
    return expr;
  }

  private parseComparison(): ASTNode {
    let left = this.parseAddSub();

    while (
      this.peek().type === 'OP' &&
      ['==', '!=', '<', '>', '<=', '>='].includes(this.peek().value)
    ) {
      const op = this.advance().value as any;
      const right = this.parseAddSub();
      left = { type: 'binary', op, left, right };
    }

    return left;
  }

  private parseAddSub(): ASTNode {
    let left = this.parseMulDiv();

    while (this.peek().type === 'OP' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.advance().value as '+' | '-';
      const right = this.parseMulDiv();
      left = { type: 'binary', op, left, right };
    }

    return left;
  }

  private parseMulDiv(): ASTNode {
    let left = this.parseUnary();

    while (
      this.peek().type === 'OP' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.advance().value as '*' | '/' | '%';
      const right = this.parseUnary();
      left = { type: 'binary', op, left, right };
    }

    return left;
  }

  private parseUnary(): ASTNode {
    if (this.peek().type === 'OP' && (this.peek().value === '-' || this.peek().value === '+')) {
      const op = this.advance().value as '-' | '+';
      const expr = this.parseUnary();
      return { type: 'unary', op, expr };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ASTNode {
    const tok = this.peek();

    if (tok.type === 'NUMBER') {
      this.advance();
      const val = parseFloat(tok.value);
      if (isNaN(val)) throw new Error(`Invalid number '${tok.value}' at position ${tok.pos}`);
      return { type: 'number', value: val };
    }

    if (tok.type === 'IDENTIFIER') {
      this.advance();
      const name = tok.value;

      // Function call (e.g. IF, MIN, MAX, ROUND)
      if (this.match('LPAREN')) {
        if (!APPROVED_FUNCTIONS.has(name)) {
          throw new Error(
            `Function '${name}' is not recognized. Approved functions: ${Array.from(APPROVED_FUNCTIONS).join(', ')}`
          );
        }

        const args: ASTNode[] = [];
        if (!this.match('RPAREN')) {
          do {
            args.push(this.parseComparison());
          } while (this.match('COMMA'));
          this.expect('RPAREN', ')');
        }

        // Validate argument counts
        if (name === 'IF' && args.length !== 3) {
          throw new Error(`IF function requires exactly 3 arguments (condition, true_val, false_val)`);
        }
        if ((name === 'MIN' || name === 'MAX') && args.length < 1) {
          throw new Error(`${name} function requires at least 1 argument`);
        }
        if (name === 'ROUND' && (args.length < 1 || args.length > 2)) {
          throw new Error(`ROUND function requires 1 or 2 arguments (value, decimals)`);
        }
        if ((name === 'FLOOR' || name === 'CEIL') && args.length !== 1) {
          throw new Error(`${name} function requires exactly 1 argument`);
        }

        return { type: 'function', name: name as any, args };
      }

      // Variable identifier
      return { type: 'variable', name };
    }

    if (this.match('LPAREN')) {
      const expr = this.parseComparison();
      this.expect('RPAREN', ')');
      return expr;
    }

    throw new Error(`Unexpected token '${tok.value || tok.type}' at position ${tok.pos}`);
  }
}

// ─────────────────────────────────────────────────────────
// AST Evaluator
// ─────────────────────────────────────────────────────────

export function evaluateAST(node: ASTNode, variables: Record<string, number>): number {
  switch (node.type) {
    case 'number':
      return node.value;

    case 'variable': {
      const val = variables[node.name.toUpperCase()];
      if (val === undefined || isNaN(val)) {
        return 0;
      }
      return val;
    }

    case 'unary': {
      const inner = evaluateAST(node.expr, variables);
      return node.op === '-' ? -inner : inner;
    }

    case 'binary': {
      const l = evaluateAST(node.left, variables);
      const r = evaluateAST(node.right, variables);

      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          return r === 0 ? 0 : l / r;
        case '%':
          return r === 0 ? 0 : l % r;
        case '>':
          return l > r ? 1 : 0;
        case '<':
          return l < r ? 1 : 0;
        case '>=':
          return l >= r ? 1 : 0;
        case '<=':
          return l <= r ? 1 : 0;
        case '==':
          return Math.abs(l - r) < 0.000001 ? 1 : 0;
        case '!=':
          return Math.abs(l - r) >= 0.000001 ? 1 : 0;
      }
      break;
    }

    case 'function': {
      const evaluatedArgs = node.args.map((arg) => evaluateAST(arg, variables));

      if (node.name === 'IF') {
        const condition = evaluatedArgs[0];
        return condition !== 0 ? evaluatedArgs[1] : evaluatedArgs[2];
      }

      if (node.name === 'MIN') {
        return Math.min(...evaluatedArgs);
      }

      if (node.name === 'MAX') {
        return Math.max(...evaluatedArgs);
      }

      if (node.name === 'ROUND') {
        const val = evaluatedArgs[0];
        const decimals = evaluatedArgs[1] !== undefined ? Math.round(evaluatedArgs[1]) : 2;
        const factor = Math.pow(10, decimals);
        return Math.round(val * factor) / factor;
      }

      if (node.name === 'FLOOR') {
        return Math.floor(evaluatedArgs[0]);
      }

      if (node.name === 'CEIL') {
        return Math.ceil(evaluatedArgs[0]);
      }
      break;
    }
  }

  return 0;
}

// ─────────────────────────────────────────────────────────
// Public Validation & Execution APIs
// ─────────────────────────────────────────────────────────

export interface FormulaValidationResult {
  valid: boolean;
  error?: string;
  referencedVariables: string[];
  ast?: ASTNode;
}

export function extractReferencedVariables(node: ASTNode): string[] {
  const vars = new Set<string>();

  function walk(n: ASTNode) {
    if (n.type === 'variable') {
      vars.add(n.name.toUpperCase());
    } else if (n.type === 'unary') {
      walk(n.expr);
    } else if (n.type === 'binary') {
      walk(n.left);
      walk(n.right);
    } else if (n.type === 'function') {
      n.args.forEach(walk);
    }
  }

  walk(node);
  return Array.from(vars);
}

export function validateFormula(
  expression: string,
  allowedVariables?: string[]
): FormulaValidationResult {
  if (!expression || !expression.trim()) {
    return { valid: false, error: 'Formula expression cannot be empty.', referencedVariables: [] };
  }

  try {
    const tokens = tokenize(expression);
    const parser = new FormulaParser(tokens);
    const ast = parser.parse();
    const referenced = extractReferencedVariables(ast);

    if (allowedVariables && allowedVariables.length > 0) {
      const allowedSet = new Set(allowedVariables.map((v) => v.toUpperCase()));
      for (const ref of referenced) {
        if (!allowedSet.has(ref)) {
          return {
            valid: false,
            error: `Variable '${ref}' is not an approved salary component. Allowed: ${allowedVariables.join(', ')}`,
            referencedVariables: referenced,
          };
        }
      }
    }

    return {
      valid: true,
      referencedVariables: referenced,
      ast,
    };
  } catch (err: any) {
    return {
      valid: false,
      error: err?.message || 'Invalid formula syntax.',
      referencedVariables: [],
    };
  }
}

export function evaluateFormula(
  expression: string,
  variables: Record<string, number>
): { success: boolean; value: number; error?: string } {
  const validation = validateFormula(expression);
  if (!validation.valid || !validation.ast) {
    return { success: false, value: 0, error: validation.error };
  }

  try {
    // Normalize keys to uppercase
    const normalized: Record<string, number> = {};
    for (const [k, v] of Object.entries(variables)) {
      normalized[k.toUpperCase()] = typeof v === 'number' && !isNaN(v) ? v : 0;
    }

    const rawResult = evaluateAST(validation.ast, normalized);
    return { success: true, value: roundPaise(rawResult) };
  } catch (err: any) {
    return { success: false, value: 0, error: err?.message || 'Evaluation error.' };
  }
}
