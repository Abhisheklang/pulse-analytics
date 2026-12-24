// Sandboxed SQL for the More tools SQL panel.
//
// User SQL text is never executed. It is tokenised and parsed against a
// small allowlist grammar, then rebuilt from the parsed pieces with every
// literal bound as a parameter. The only tables are pageviews, events and
// sessions, each replaced by a subquery already scoped to the caller's
// website, and the only columns are the ones that subquery exposes.
// Anything outside the grammar (joins, subqueries, CTEs,
// UNION, comments, qualified names, function calls other than the five
// aggregates, other tables) is rejected before anything reaches Postgres.

export const SQL_TABLE_COLUMNS: Record<string, string[]> = {
  pageviews: ["path", "event_name", "referrer_domain", "hostname", "created_at"],
  events: ["path", "event_name", "referrer_domain", "hostname", "created_at"],
  sessions: [
    "country", "region", "city", "browser", "os", "device",
    "channel", "isp", "organization", "created_at",
  ],
};

const AGGREGATES = new Set(["count", "sum", "avg", "min", "max"]);
const RESERVED = new Set([
  "select", "from", "where", "group", "by", "having", "order", "limit",
  "offset", "as", "and", "or", "not", "in", "is", "null", "like",
  "distinct", "asc", "desc", "between", "case", "when", "then", "else",
  "end", "union", "join", "inner", "left", "right", "full", "outer",
  "cross", "on", "with", "into", "insert", "update", "delete", "drop",
  "create", "alter", "table", "grant", "revoke", "copy", "values",
  "exists", "all", "any", "true", "false",
]);

type Token =
  | { kind: "ident"; value: string }
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "op"; value: string }
  | { kind: "punct"; value: string };

export class SqlSandboxError extends Error {}

function fail(message: string): never {
  throw new SqlSandboxError(message);
}

function tokenize(raw: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === "'") {
      let value = "";
      i += 1;
      for (;;) {
        if (i >= raw.length) fail("Unterminated string in SQL query");
        if (raw[i] === "'") {
          if (raw[i + 1] === "'") { value += "'"; i += 2; continue; }
          i += 1;
          break;
        }
        value += raw[i];
        i += 1;
      }
      if (value.length > 500) fail("String values in SQL queries are limited to 500 characters");
      tokens.push({ kind: "string", value });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(raw[i + 1] || "")
      && (tokens.length === 0 || tokens[tokens.length - 1].kind === "op"
        || tokens[tokens.length - 1].kind === "punct"))) {
      const match = /^-?\d+(\.\d+)?/.exec(raw.slice(i));
      if (!match) fail("That number is not supported in SQL queries");
      tokens.push({ kind: "number", value: Number(match[0]) });
      i += match[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(raw.slice(i))!;
      tokens.push({ kind: "ident", value: match[0].toLowerCase() });
      i += match[0].length;
      continue;
    }
    const two = raw.slice(i, i + 2);
    if (["<=", ">=", "<>", "!="].includes(two)) {
      tokens.push({ kind: "op", value: two === "!=" ? "<>" : two });
      i += 2;
      continue;
    }
    if (["=", "<", ">"].includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i += 1;
      continue;
    }
    if (["(", ")", ",", "*"].includes(ch)) {
      tokens.push({ kind: "punct", value: ch });
      i += 1;
      continue;
    }
    // Semicolons, comment markers, dots (qualified names), double quotes,
    // dollar placeholders, backslashes and every other character land here.
    fail("Only a single read-only SELECT over pageviews, events or sessions runs here");
  }
  return tokens;
}

class Parser {
  private pos = 0;
  readonly values: unknown[] = [];
  constructor(private tokens: Token[], private columns: Set<string>) {}

  peek(): Token | undefined { return this.tokens[this.pos]; }
  next(): Token | undefined { return this.tokens[this.pos++]; }
  atEnd() { return this.pos >= this.tokens.length; }

  isKeyword(word: string) {
    const token = this.peek();
    return token?.kind === "ident" && token.value === word;
  }
  eatKeyword(word: string) {
    if (!this.isKeyword(word)) return false;
    this.pos += 1;
    return true;
  }
  expectKeyword(word: string) {
    if (!this.eatKeyword(word)) fail(`Expected ${word.toUpperCase()} in SQL query`);
  }
  eatPunct(value: string) {
    const token = this.peek();
    if (token?.kind !== "punct" || token.value !== value) return false;
    this.pos += 1;
    return true;
  }
  expectPunct(value: string) {
    if (!this.eatPunct(value)) fail(`Expected "${value}" in SQL query`);
  }
  ident(what: string): string {
    const token = this.next();
    if (token?.kind !== "ident") fail(`Expected ${what} in SQL query`);
    return token.value;
  }
  column(): string {
    const name = this.ident("a column name");
    if (!this.columns.has(name)) {
      fail(`Column "${name}" is not available here. Available columns: ${[...this.columns].join(", ")}`);
    }
    return name;
  }
  param(value: unknown): string {
    this.values.push(value);
    // $1 is the website id, bound by the caller.
    return `$${this.values.length + 1}`;
  }
  literal(): string {
    const token = this.next();
    if (token?.kind === "string" || token?.kind === "number") {
      return this.param(token.value);
    }
    return fail("Only literal values can be compared in SQL queries here");
  }

  aggregate(): string {
    const name = this.ident("an aggregate function");
    if (!AGGREGATES.has(name)) {
      fail(`Function "${name}" is not available here. Use count, sum, avg, min or max.`);
    }
    this.expectPunct("(");
    let inner: string;
    if (this.eatPunct("*")) {
      if (name !== "count") fail("Only count(*) can use * here");
      inner = "*";
    } else if (this.eatKeyword("distinct")) {
      if (name !== "count") fail("DISTINCT is only available inside count here");
      inner = `DISTINCT ${this.column()}`;
    } else {
      inner = this.column();
    }
    this.expectPunct(")");
    return `${name}(${inner})`;
  }

  condition(depth = 0): string {
    if (depth > 8) fail("That SQL condition is nested too deeply");
    let left = this.conditionTerm(depth);
    for (;;) {
      if (this.eatKeyword("and")) left = `(${left} AND ${this.conditionTerm(depth)})`;
      else if (this.eatKeyword("or")) left = `(${left} OR ${this.conditionTerm(depth)})`;
      else return left;
    }
  }

  private conditionTerm(depth: number): string {
    if (this.eatPunct("(")) {
      const inner = this.condition(depth + 1);
      this.expectPunct(")");
      return `(${inner})`;
    }
    const column = this.column();
    if (this.eatKeyword("is")) {
      const negated = this.eatKeyword("not");
      this.expectKeyword("null");
      return `${column} IS ${negated ? "NOT " : ""}NULL`;
    }
    const negated = this.eatKeyword("not");
    if (this.eatKeyword("in")) {
      this.expectPunct("(");
      const items = [this.literal()];
      while (this.eatPunct(",")) {
        if (items.length >= 100) fail("IN lists are limited to 100 values here");
        items.push(this.literal());
      }
      this.expectPunct(")");
      return `${column} ${negated ? "NOT " : ""}IN (${items.join(", ")})`;
    }
    if (this.eatKeyword("like")) {
      return `${column} ${negated ? "NOT " : ""}LIKE ${this.literal()}`;
    }
    if (negated) fail("NOT is only available before IN, LIKE or NULL here");
    const op = this.next();
    if (op?.kind !== "op") fail("Expected a comparison operator in SQL query");
    return `${column} ${op.value} ${this.literal()}`;
  }

  havingCondition(): string {
    let left = this.havingTerm();
    for (;;) {
      if (this.eatKeyword("and")) left = `(${left} AND ${this.havingTerm()})`;
      else if (this.eatKeyword("or")) left = `(${left} OR ${this.havingTerm()})`;
      else return left;
    }
  }

  private havingTerm(): string {
    const agg = this.aggregate();
    const op = this.next();
    if (op?.kind !== "op") fail("Expected a comparison operator after the aggregate in HAVING");
    const token = this.next();
    if (token?.kind !== "number") fail("HAVING compares an aggregate with a number here");
    return `${agg} ${op.value} ${this.param(token.value)}`;
  }
}

export type SandboxSql = { text: string; values: unknown[]; table: string };

export function buildSandboxSql(rawInput: string): SandboxSql {
  const raw = String(rawInput || "").trim().replace(/;+\s*$/, "");
  if (!raw || raw.length > 2000) {
    fail("Only a single read-only SELECT over pageviews, events or sessions runs here");
  }
  const tokens = tokenize(raw);
  // Find the table first so column checks know the allowlist. The FROM
  // must be the single top-level FROM and name an allowlisted table.
  const fromIndexes = tokens
    .map((token, index) => (token.kind === "ident" && token.value === "from" ? index : -1))
    .filter((index) => index >= 0);
  if (fromIndexes.length !== 1) {
    fail("Query exactly one of pageviews, events or sessions");
  }
  const tableToken = tokens[fromIndexes[0] + 1];
  if (tableToken?.kind !== "ident" || !(tableToken.value in SQL_TABLE_COLUMNS)) {
    fail("Query pageviews, events or sessions");
  }
  const table = tableToken.value;
  const columns = new Set(SQL_TABLE_COLUMNS[table]);
  const parser = new Parser(tokens, columns);

  parser.expectKeyword("select");
  const distinct = parser.eatKeyword("distinct");
  const selectItems: string[] = [];
  const aliases = new Set<string>();
  for (;;) {
    const token = parser.peek();
    let item: string;
    if (token?.kind === "punct" && token.value === "*") {
      parser.next();
      item = [...columns].join(", ");
    } else if (token?.kind === "ident" && AGGREGATES.has(token.value)
      && tokens[tokens.indexOf(token) + 1]?.kind === "punct") {
      item = parser.aggregate();
    } else {
      item = parser.column();
    }
    if (parser.eatKeyword("as")) {
      const alias = parser.ident("an alias");
      if (RESERVED.has(alias) || columns.has(alias)) fail(`Alias "${alias}" is not available here`);
      aliases.add(alias);
      item = `${item} AS ${alias}`;
    }
    selectItems.push(item);
    if (selectItems.length > 20) fail("Select at most 20 columns here");
    if (!parser.eatPunct(",")) break;
  }
  parser.expectKeyword("from");
  parser.ident("a table name"); // the allowlisted table, checked above
  // Optional table alias, never used for qualified names (dots are banned).
  if (parser.eatKeyword("as")) {
    const alias = parser.ident("a table alias");
    if (RESERVED.has(alias)) fail("That table alias is not available here");
  } else {
    const token = parser.peek();
    if (token?.kind === "ident" && !RESERVED.has(token.value)) parser.next();
  }

  let where = "";
  if (parser.eatKeyword("where")) where = ` WHERE ${parser.condition()}`;

  let groupBy = "";
  if (parser.eatKeyword("group")) {
    parser.expectKeyword("by");
    const cols = [parser.column()];
    while (parser.eatPunct(",")) {
      if (cols.length >= 10) fail("Group by at most 10 columns here");
      cols.push(parser.column());
    }
    groupBy = ` GROUP BY ${cols.join(", ")}`;
  }

  let having = "";
  if (parser.eatKeyword("having")) having = ` HAVING ${parser.havingCondition()}`;

  let orderBy = "";
  if (parser.eatKeyword("order")) {
    parser.expectKeyword("by");
    const items: string[] = [];
    for (;;) {
      const name = parser.ident("a column or alias to order by");
      if (!columns.has(name) && !aliases.has(name)) {
        fail(`Cannot order by "${name}" here`);
      }
      const direction = parser.eatKeyword("desc") ? " DESC"
        : parser.eatKeyword("asc") ? " ASC" : "";
      items.push(`${name}${direction}`);
      if (items.length > 10) fail("Order by at most 10 columns here");
      if (!parser.eatPunct(",")) break;
    }
    orderBy = ` ORDER BY ${items.join(", ")}`;
  }

  let limit = 500;
  if (parser.eatKeyword("limit")) {
    const token = parser.next();
    if (token?.kind !== "number" || !Number.isInteger(token.value) || token.value < 0) {
      fail("LIMIT takes a whole number here");
    }
    limit = Math.min(token.value, 500);
  }
  let offset = 0;
  if (parser.eatKeyword("offset")) {
    const token = parser.next();
    if (token?.kind !== "number" || !Number.isInteger(token.value) || token.value < 0) {
      fail("OFFSET takes a whole number here");
    }
    offset = Math.min(token.value, 100000);
  }
  if (!parser.atEnd()) {
    fail("Only a single read-only SELECT over pageviews, events or sessions runs here");
  }

  const source = table === "sessions"
    ? `(SELECT ${SQL_TABLE_COLUMNS.sessions.join(", ")} FROM session WHERE website_id = $1::uuid) sessions`
    : `(SELECT url_path AS path, event_name, referrer_domain, hostname, created_at FROM website_event WHERE website_id = $1::uuid AND event_type = ${table === "pageviews" ? 1 : 2}) ${table}`;
  const text = `SELECT ${distinct ? "DISTINCT " : ""}${selectItems.join(", ")} FROM ${source}`
    + `${where}${groupBy}${having}${orderBy} LIMIT ${limit} OFFSET ${offset}`;
  return { text, values: parser.values, table };
}
