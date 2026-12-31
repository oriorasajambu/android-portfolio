/**
 * A JSON reader that remembers the line of every value, so a content mistake can point at it.
 * It accepts exactly standard JSON; `JSON.parse` stays the source of the values themselves.
 */
export interface JsonNode {
  /** 1-based line where the value starts. */
  line: number;
  /** For objects: each field's node, and the line its name is on. */
  fields?: Map<string, { line: number; node: JsonNode }>;
  /** For arrays: each item's node. */
  items?: JsonNode[];
}

export class JsonSyntaxError extends Error {
  readonly line: number;
  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

const NUMBER_OR_WORD = /(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/y;

export function readJsonLines(src: string): JsonNode {
  let i = 0;
  const lineAt = (pos: number) => src.slice(0, pos).split('\n').length;
  const fail = (message: string, pos = i): never => {
    throw new JsonSyntaxError(lineAt(pos), message);
  };
  const skipSpace = () => {
    while (/[ \t\r\n]/.test(src[i] ?? '')) i++;
  };
  /** Position of the last thing written before the cursor: where a missing comma belongs. */
  const lastWritten = () => {
    let p = i - 1;
    while (p > 0 && /\s/.test(src[p]!)) p--;
    return p;
  };

  const readString = (): string => {
    const start = i++;
    while (src[i] !== '"') {
      if (i >= src.length || src[i] === '\n') fail('This text has no closing quote mark (").', start);
      i += src[i] === '\\' ? 2 : 1;
    }
    i++;
    try {
      return JSON.parse(src.slice(start, i)) as string;
    } catch {
      return fail('This text has a character that JSON can\'t hold. Write \\" for a quote mark and \\\\ for a backslash.', start);
    }
  };

  /** After an item: move past a comma, or return true at the closing bracket. */
  const atEnd = (close: '}' | ']', what: string): boolean => {
    skipSpace();
    if (src[i] === close) {
      i++;
      return true;
    }
    if (src[i] !== ',')
      fail(
        i >= src.length ? `The file ends before ${what} is closed with ${close}.` : 'Add a comma at the end of this line.',
        lastWritten(),
      );
    const comma = i++;
    skipSpace();
    if (src[i] === close) fail('Remove this comma: nothing comes after it.', comma);
    return false;
  };

  const readValue = (): JsonNode => {
    skipSpace();
    const line = lineAt(i);
    if (src[i] === '{') {
      i++;
      const fields: NonNullable<JsonNode['fields']> = new Map();
      skipSpace();
      if (src[i] === '}') {
        i++;
        return { line, fields };
      }
      do {
        skipSpace();
        if (src[i] !== '"') fail('A field name needs quote marks around it, like "title".');
        const nameLine = lineAt(i);
        const name = readString();
        if (fields.has(name)) fail(`"${name}" is written twice in this block. Keep one.`, i - 1);
        skipSpace();
        if (src[i] !== ':') fail(`Put a colon after "${name}".`, lastWritten());
        i++;
        fields.set(name, { line: nameLine, node: readValue() });
      } while (!atEnd('}', 'this block'));
      return { line, fields };
    }
    if (src[i] === '[') {
      i++;
      const items: JsonNode[] = [];
      skipSpace();
      if (src[i] === ']') {
        i++;
        return { line, items };
      }
      do items.push(readValue());
      while (!atEnd(']', 'the list'));
      return { line, items };
    }
    if (src[i] === '"') {
      readString();
      return { line };
    }
    NUMBER_OR_WORD.lastIndex = i;
    const m = NUMBER_OR_WORD.exec(src);
    if (!m) return fail(i >= src.length ? 'The file ends too early.' : 'Text needs quote marks around it.');
    i += m[0].length;
    return { line };
  };

  const root = readValue();
  skipSpace();
  if (i < src.length) fail('There is extra text after the end of the list.');
  return root;
}
