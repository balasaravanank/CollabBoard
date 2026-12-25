/**
 * Turning a model's raw stream into Mermaid a parser can take.
 *
 * The model is asked for Mermaid only, one statement per line, but a small model will still
 * slip in a fence, a greeting, or half a line when the stream is read mid-token. This module
 * keeps the statements and throws the rest away, so every chunk can be parsed as it lands.
 */

export type FlowHeader = { keyword: "flowchart" | "graph"; direction: "TB" | "BT" | "LR" | "RL" };

const HEADER = /^\s*(flowchart|graph)\s+(TB|TD|BT|LR|RL)\b/i;

/** A line that declares or connects something in a flowchart. */
const STATEMENT = new RegExp(
  [
    // An edge: A --> B, A -.-> B, A ==> B, A --- B, A ~~~ B, A -- text --> B
    String.raw`\S\s*(?:-->|---|-\.->|==>|~~~|--[^\n]*?-->)`,
    // A node on its own: A[Label], A(Label), A{Label}, A((Label)), A>Label]
    String.raw`^\s*[A-Za-z0-9_.-]+\s*(?:\[|\(|\{|>)`,
    // Structure and styling lines the grammar accepts between statements.
    String.raw`^\s*(?:subgraph|end|direction|classDef|class|style|linkStyle|click)\b`,
  ].join("|"),
);

/** Lines longer than this are almost always prose the model added around the diagram. */
const MAX_STATEMENT_LENGTH = 400;

function stripFences(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !/^\s*```/.test(line))
    .join("\n");
}

/** The model sometimes wraps a label in backticks or smart quotes; the grammar wants plain text. */
function cleanStatement(line: string): string {
  let out = line.replace(/[`\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'");
  // A trailing comma or semicolon is harmless in Mermaid, but a trailing colon breaks a node line.
  out = out.replace(/[;,]\s*$/, "");
  return out.replace(/\s+$/, "");
}

/** Brackets that opened and did not close, which means the model is still writing the line. */
function balanced(line: string): boolean {
  let square = 0;
  let round = 0;
  let curly = 0;
  for (const char of line) {
    if (char === "[") square += 1;
    else if (char === "]") square -= 1;
    else if (char === "(") round += 1;
    else if (char === ")") round -= 1;
    else if (char === "{") curly += 1;
    else if (char === "}") curly -= 1;
    if (square < 0 || round < 0 || curly < 0) return false;
  }
  return square === 0 && round === 0 && curly === 0;
}

export interface ExtractedSource {
  /** Mermaid the parser can read, or an empty string when nothing usable has arrived yet. */
  source: string;
  header: FlowHeader | null;
  /** True when the last line may still be growing, so it is left out of `source`. */
  partialTail: string;
  statements: number;
}

/**
 * Pull Mermaid out of `buffer`. `final` says the stream has ended, so a last line without a
 * newline is complete and kept.
 */
export function extractMermaid(buffer: string, final = false): ExtractedSource {
  const lines = stripFences(buffer).split("\n");
  let header: FlowHeader | null = null;
  const kept: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const isLast = i === lines.length - 1;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const head = HEADER.exec(trimmed);
    if (head) {
      const keyword = head[1].toLowerCase() === "graph" ? "graph" : "flowchart";
      const rawDirection = head[2].toUpperCase();
      const direction = rawDirection === "TD" ? "TB" : (rawDirection as FlowHeader["direction"]);
      header = { keyword, direction };
      continue;
    }
    if (!STATEMENT.test(trimmed)) continue;
    if (trimmed.length > MAX_STATEMENT_LENGTH) continue;

    // A trailing edge with no target yet (A --> ) is dropped: it is half a statement.
    if (/(?:-->|==>|-\.->|---|~~~)\s*$/.test(trimmed)) continue;
    // A node whose brackets have not closed yet (A[Sign u) is dropped for the same reason.
    if (!isLast && !balanced(trimmed)) continue;
    if (isLast && !final && !balanced(trimmed)) continue;

    const partialTail = isLast && !final ? trimmed : "";
    if (partialTail) continue;

    kept.push(cleanStatement(trimmed));
  }

  const statements = kept.filter((l) => !/^(?:end|subgraph|direction)\b/.test(l) || l === "end").length;
  if (kept.length === 0) {
    return { source: "", header, partialTail: "", statements: 0 };
  }
  const first = header ?? { keyword: "flowchart" as const, direction: "TB" as const };
  const body = [`${first.keyword} ${first.direction}`, ...kept].join("\n");
  return { source: body, header: first, partialTail: "", statements };
}

/**
 * Repair the label forms a small model produces that the Mermaid grammar rejects:
 * unquoted parentheses or braces inside `[]`, and a stray `"` inside a quoted label.
 */
export function sanitizeLabels(source: string): string {
  return source
    .split("\n")
    .map((line) => {
      if (/^\s*(?:flowchart|graph)\b/.test(line)) return line;
      return line.replace(/([A-Za-z0-9_.-]+)(\[+|\{+)([^\]]*?)(\]+|\}+)/g, (whole, id: string, open: string, label: string, close: string) => {
        let text = label.trim();
        if (!text) return whole;
        // Multi-bracket shapes ([(db)], ([pill]), ((circle))) are the grammar's own forms: leave them.
        if (/^[([{]/.test(text)) return whole;
        const quoted = /^".*"$/.test(text);
        if (!quoted && /[(){}[\]|"<>]/.test(text)) {
          text = `"${text.replace(/"/g, "'")}"`;
          return `${id}${open}${text}${close}`;
        }
        if (quoted && text.slice(1, -1).includes('"')) {
          return `${id}${open}"${text.slice(1, -1).replace(/"/g, "'")}"${close}`;
        }
        return whole;
      });
    })
    .join("\n");
}
