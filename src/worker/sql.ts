import { HttpError } from "./env";

export type Vars = { from: number; to: number; project: string };

const MACRO = /^\{\{\s*(\w+)\s*\}\}/;

/**
 * Turns the SQL an agent wrote into something safe to run, or throws saying why not.
 *
 * D1 has no read-only role, so read-only has to come from the grammar: the text is placed inside
 * `SELECT * FROM ( … ) LIMIT n`, and SQLite accepts nothing but a query between those
 * parentheses. An INSERT, a DROP or a PRAGMA there is a syntax error, with no list of forbidden
 * words to keep up to date. That only holds while the text cannot close the parenthesis, so this
 * scanner's whole job is to refuse what could: a `;`, an unbalanced `)`, or a string or comment
 * left open that would swallow ours.
 *
 * `{{from}}`, `{{to}}` and `{{project}}` become bound parameters, never pasted text.
 */
export function prepareSql(source: string, vars: Vars, limit: number): { sql: string; params: (string | number)[] } {
  if (source.length > 20_000) throw new HttpError(400, "SQL is longer than 20000 characters");
  const values: Record<string, string | number> = { ...vars };
  const params: (string | number)[] = [];
  const numbers = new Map<string, number>();
  let out = "";
  let depth = 0;

  for (let i = 0; i < source.length; ) {
    const rest = source.slice(i);
    const c = source[i]!;

    if (rest.startsWith("--")) {
      const end = source.indexOf("\n", i);
      i = end < 0 ? source.length : end;
      continue;
    }
    if (rest.startsWith("/*")) {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) throw new HttpError(400, "unterminated comment");
      out += " ";
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c;
      let end = i + 1;
      for (;;) {
        end = source.indexOf(close, end);
        if (end < 0) throw new HttpError(400, `unterminated ${c}`);
        // A doubled quote is an escaped one. Brackets have no escape.
        if (close !== "]" && source[end + 1] === close) end += 2;
        else break;
      }
      const literal = source.slice(i, end + 1);
      if (literal.includes("{{")) throw new HttpError(400, `do not quote variables: ${literal.slice(0, 60)}`);
      out += literal;
      i = end + 1;
      continue;
    }
    if (c === "{") {
      const name = MACRO.exec(rest)?.[1];
      if (!name || !Object.hasOwn(values, name)) {
        throw new HttpError(400, `unknown variable near "${rest.slice(0, 30)}"; use {{from}}, {{to}} or {{project}}`);
      }
      if (!numbers.has(name)) {
        params.push(values[name]!);
        numbers.set(name, params.length);
      }
      out += `?${numbers.get(name)}`;
      i += MACRO.exec(rest)![0].length;
      continue;
    }
    if (c === ";") {
      if (/^;\s*$/.test(rest)) break;
      throw new HttpError(400, "only one statement at a time");
    }
    if (c === "?") throw new HttpError(400, "use {{from}}, {{to}} or {{project}} instead of ?");
    if (c === "(") depth++;
    if (c === ")" && --depth < 0) throw new HttpError(400, "unbalanced )");
    out += c;
    i++;
  }
  if (depth !== 0) throw new HttpError(400, "unbalanced (");
  if (!/^\s*(select|with)\b/i.test(out)) throw new HttpError(400, "only SELECT (or WITH … SELECT) is allowed");
  return { sql: `SELECT * FROM (${out}\n) LIMIT ${limit}`, params };
}
