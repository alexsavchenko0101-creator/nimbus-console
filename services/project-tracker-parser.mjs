const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_DEPTH = 64;
const MAX_NODES = 100_000;
const RESERVED_KEYS = new Set(['__proto__', 'prototype', 'constructor', 'toJSON']);
const RESERVED_BINDINGS = new Set(['await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'finally', 'for', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'null', 'package', 'private', 'protected', 'public', 'return', 'static', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'true', 'false', 'declarations', 'exports']);

export class TrackerParseError extends Error {
  constructor(message, offset) {
    super(`${message} (at character ${offset + 1})`);
    this.name = 'TrackerParseError';
    this.offset = offset;
  }
}

class LiteralParser {
  constructor(source) {
    this.source = source;
    this.offset = 0;
    this.nodes = 0;
  }

  fail(message) {
    throw new TrackerParseError(message, this.offset);
  }

  skipTrivia() {
    while (this.offset < this.source.length) {
      const char = this.source[this.offset];
      if (/\s/.test(char)) {
        this.offset++;
        continue;
      }
      if (char === '/' && this.source[this.offset + 1] === '/') {
        this.offset += 2;
        while (this.offset < this.source.length && !/[\r\n]/.test(this.source[this.offset])) this.offset++;
        continue;
      }
      if (char === '/' && this.source[this.offset + 1] === '*') {
        const end = this.source.indexOf('*/', this.offset + 2);
        if (end < 0) this.fail('Unterminated block comment');
        this.offset = end + 2;
        continue;
      }
      return;
    }
  }

  peek() {
    this.skipTrivia();
    return this.source[this.offset];
  }

  expect(char) {
    this.skipTrivia();
    if (this.source[this.offset] !== char) this.fail(`Expected "${char}"`);
    this.offset++;
  }

  parseIdentifier() {
    this.skipTrivia();
    const match = /^[A-Za-z_$][\w$]*/.exec(this.source.slice(this.offset));
    if (!match) this.fail('Expected an identifier');
    this.offset += match[0].length;
    return match[0];
  }

  parseString() {
    const quote = this.source[this.offset++];
    let value = '';
    while (this.offset < this.source.length) {
      const char = this.source[this.offset++];
      if (char === quote) return value;
      if (char === '\n' || char === '\r') this.fail('Unescaped line break in string');
      if (char !== '\\') {
        value += char;
        continue;
      }

      if (this.offset >= this.source.length) this.fail('Unterminated escape sequence');
      const escaped = this.source[this.offset++];
      const simpleEscapes = { "'": "'", '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
      if (Object.hasOwn(simpleEscapes, escaped)) {
        value += simpleEscapes[escaped];
      } else if (escaped === '0') {
        if (/\d/.test(this.source[this.offset] || '')) this.fail('Legacy octal escapes are not supported');
        value += '\0';
      } else if (escaped === 'x') {
        value += String.fromCharCode(this.readHex(2));
      } else if (escaped === 'u') {
        if (this.source[this.offset] === '{') {
          this.offset++;
          const end = this.source.indexOf('}', this.offset);
          if (end < 0) this.fail('Invalid Unicode escape');
          const digits = this.source.slice(this.offset, end);
          if (!/^[\da-fA-F]{1,6}$/.test(digits)) this.fail('Invalid Unicode escape');
          const codePoint = Number.parseInt(digits, 16);
          if (codePoint > 0x10ffff) this.fail('Invalid Unicode code point');
          value += String.fromCodePoint(codePoint);
          this.offset = end + 1;
        } else {
          value += String.fromCharCode(this.readHex(4));
        }
      } else {
        this.fail('Unsupported string escape');
      }
    }
    this.fail('Unterminated string');
  }

  readHex(length) {
    const digits = this.source.slice(this.offset, this.offset + length);
    if (digits.length !== length || !new RegExp(`^[\\da-fA-F]{${length}}$`).test(digits)) this.fail('Invalid hexadecimal escape');
    this.offset += length;
    return Number.parseInt(digits, 16);
  }

  parseNumber() {
    this.skipTrivia();
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(this.source.slice(this.offset));
    if (!match) this.fail('Expected a finite number');
    this.offset += match[0].length;
    const value = Number(match[0]);
    if (!Number.isFinite(value)) this.fail('Number must be finite');
    return value;
  }

  countNode(depth) {
    if (depth > MAX_DEPTH) this.fail('Tracker data is nested too deeply');
    this.nodes++;
    if (this.nodes > MAX_NODES) this.fail('Tracker data contains too many values');
  }

  parseValue(depth = 0) {
    this.skipTrivia();
    this.countNode(depth);
    const char = this.source[this.offset];
    if (char === '[') return this.parseArray(depth);
    if (char === '{') return this.parseObject(depth);
    if (char === "'" || char === '"') return this.parseString();
    if (char === '-' || /\d/.test(char || '')) return this.parseNumber();

    const identifier = this.parseIdentifier();
    if (identifier === 'true') return true;
    if (identifier === 'false') return false;
    if (identifier === 'null') return null;
    this.fail(`Unsupported identifier "${identifier}"`);
  }

  parseArray(depth) {
    this.expect('[');
    const values = [];
    if (this.peek() === ']') {
      this.offset++;
      return values;
    }
    while (true) {
      values.push(this.parseValue(depth + 1));
      const delimiter = this.peek();
      if (delimiter === ']') {
        this.offset++;
        return values;
      }
      this.expect(',');
      if (this.peek() === ']') {
        this.offset++;
        return values;
      }
    }
  }

  parseObject(depth) {
    this.expect('{');
    const value = {};
    const keys = new Set();
    if (this.peek() === '}') {
      this.offset++;
      return value;
    }
    while (true) {
      this.skipTrivia();
      const key = this.source[this.offset] === "'" || this.source[this.offset] === '"'
        ? this.parseString()
        : this.parseIdentifier();
      if (RESERVED_KEYS.has(key)) this.fail(`Unsupported object key "${key}"`);
      if (keys.has(key)) this.fail(`Duplicate object key "${key}"`);
      keys.add(key);
      this.expect(':');
      value[key] = this.parseValue(depth + 1);
      const delimiter = this.peek();
      if (delimiter === '}') {
        this.offset++;
        return value;
      }
      this.expect(',');
      if (this.peek() === '}') {
        this.offset++;
        return value;
      }
    }
  }

  parseProgram() {
    const declarations = {};
    let exports = null;
    this.skipTrivia();
    while (this.offset < this.source.length) {
      const statement = this.parseIdentifier();
      if (statement === 'const') {
        const name = this.parseIdentifier();
        if (RESERVED_KEYS.has(name) || RESERVED_BINDINGS.has(name)) this.fail(`Unsupported tracker declaration "${name}"`);
        if (Object.hasOwn(declarations, name)) this.fail(`Duplicate tracker declaration "${name}"`);
        this.expect('=');
        declarations[name] = this.parseValue();
        this.skipTrivia();
        if (this.source[this.offset] === ';') this.offset++;
      } else if (statement === 'export') {
        if (exports) this.fail('Only one export declaration is supported');
        this.expect('{');
        exports = [];
        const exportedNames = new Set();
        if (this.peek() !== '}') {
          while (true) {
            const name = this.parseIdentifier();
            if (exportedNames.has(name)) this.fail(`Duplicate exported name "${name}"`);
            exportedNames.add(name);
            exports.push(name);
            if (this.peek() === '}') break;
            this.expect(',');
            if (this.peek() === '}') break;
          }
        }
        this.expect('}');
        this.skipTrivia();
        if (this.source[this.offset] === ';') this.offset++;
      } else {
        this.fail('Only const literal declarations and a named export are supported');
      }
      this.skipTrivia();
    }
    if (!Object.hasOwn(declarations, 'phases') || !Object.hasOwn(declarations, 'tasks')) {
      this.fail('Tracker data must declare both phases and tasks');
    }
    if (!Array.isArray(declarations.phases) || !Array.isArray(declarations.tasks)) {
      this.fail('Tracker declarations "phases" and "tasks" must be arrays');
    }
    if (exports && exports.some(name => !Object.hasOwn(declarations, name))) {
      this.fail('Tracker export references an undeclared value');
    }
    return { ...declarations, phases: declarations.phases, tasks: declarations.tasks, declarations, exports: exports || [] };
  }
}

/**
 * Parse the supported, non-executable subset of Nimbus tracker JavaScript.
 * Only `const name = literal;` declarations and an optional named export are
 * accepted. The phases and tasks declarations must be arrays. Values may be
 * arrays, objects, strings, finite numbers, booleans, or null. Comments,
 * single-quoted strings, and trailing commas are supported.
 */
export function parseTrackerData(source) {
  if (typeof source !== 'string') throw new TypeError('Tracker data must be a string.');
  if (Buffer.byteLength(source, 'utf8') > MAX_SOURCE_BYTES) throw new TrackerParseError('Tracker data is too large', 0);
  return new LiteralParser(source).parseProgram();
}

function normalizeValue(value, state, depth = 0) {
  if (depth > MAX_DEPTH) throw new TypeError('Tracker data is nested too deeply.');
  state.nodes++;
  if (state.nodes > MAX_NODES) throw new TypeError('Tracker data contains too many values.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Tracker numbers must be finite.');
    return value;
  }
  if (Array.isArray(value)) {
    const normalized = [];
    for (let index = 0; index < value.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Tracker arrays must contain only data values.');
      normalized.push(normalizeValue(descriptor.value, state, depth + 1));
    }
    const extraKeys = Reflect.ownKeys(value).filter(key => key !== 'length' && !(typeof key === 'string' && /^(?:0|[1-9]\d*)$/.test(key) && Number(key) < value.length));
    if (extraKeys.length) throw new TypeError('Tracker arrays cannot have extra properties.');
    return normalized;
  }
  if (typeof value !== 'object') throw new TypeError('Tracker data may contain only literal values.');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Tracker records must be plain objects.');
  const normalized = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || RESERVED_KEYS.has(key)) throw new TypeError(`Unsupported tracker object key "${String(key)}".`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Tracker objects cannot contain accessors.');
    normalized[key] = normalizeValue(descriptor.value, state, depth + 1);
  }
  return normalized;
}

/**
 * Serialize tracker records back to executable-free JS literal declarations.
 * Objects are normalized first so getters, custom prototypes, functions,
 * cycles, and prototype-sensitive keys cannot execute or enter the output.
 * Parsed auxiliary declarations and their named exports are preserved.
 */
export function serializeTrackerData(data) {
  if (!data || !Array.isArray(data.phases) || !Array.isArray(data.tasks)) {
    throw new TypeError('Tracker data must include phases and tasks arrays.');
  }
  const state = { nodes: 0 };
  const declarationsDescriptor = Object.getOwnPropertyDescriptor(data, 'declarations');
  if (declarationsDescriptor && !Object.hasOwn(declarationsDescriptor, 'value')) throw new TypeError('Tracker data cannot contain accessors.');
  const baseDeclarations = declarationsDescriptor?.value ?? {};
  const declarations = normalizeValue(baseDeclarations, state);
  if (!declarations || Array.isArray(declarations) || typeof declarations !== 'object') {
    throw new TypeError('Tracker declarations must be a plain object.');
  }
  for (const key of Object.keys(data)) {
    if (['declarations', 'exports'].includes(key)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(data, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Tracker data cannot contain accessors.');
    if (RESERVED_KEYS.has(key) || RESERVED_BINDINGS.has(key)) throw new TypeError(`Unsupported tracker declaration "${key}".`);
    declarations[key] = normalizeValue(descriptor.value, state);
  }
  if (!Object.hasOwn(declarations, 'phases') || !Object.hasOwn(declarations, 'tasks') || !Array.isArray(declarations.phases) || !Array.isArray(declarations.tasks)) {
    throw new TypeError('Tracker data must include phases and tasks arrays.');
  }

  const lines = Object.entries(declarations).map(([name, value]) => {
    if (!/^[A-Za-z_$][\w$]*$/.test(name) || RESERVED_BINDINGS.has(name) || RESERVED_KEYS.has(name)) throw new TypeError(`Invalid tracker declaration "${name}".`);
    return `const ${name} = ${JSON.stringify(value, null, 2)};`;
  });
  const exportDescriptor = Object.getOwnPropertyDescriptor(data, 'exports');
  if (exportDescriptor && !Object.hasOwn(exportDescriptor, 'value')) throw new TypeError('Tracker data cannot contain accessors.');
  const exports = normalizeValue(exportDescriptor?.value ?? [], state);
  if (!Array.isArray(exports) || exports.some((name, index) => typeof name !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(name) || RESERVED_BINDINGS.has(name) || RESERVED_KEYS.has(name) || !Object.hasOwn(declarations, name) || exports.indexOf(name) !== index)) {
    throw new TypeError('Tracker exports must reference declared values.');
  }
  if (exports.length) lines.push(`export { ${exports.join(', ')} };`);
  return `${lines.join('\n\n')}\n`;
}
