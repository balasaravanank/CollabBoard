/**
 * Talking to the inference box.
 *
 * The box runs llama.cpp's server, which speaks the OpenAI chat-completions API. The model is
 * pinned to Mermaid by the prompt and by a stop sequence, so the answer arrives as short
 * statements the board can parse line by line while they are still being written.
 */

export const DEFAULT_ENDPOINT = "http://localhost:8080";

/** How long a diagram request may take before the panel gives up on it. */
export const REQUEST_TIMEOUT_MS = 60_000;

export const SYSTEM_PROMPT = [
  "You draw flowcharts. Answer with Mermaid flowchart source only.",
  "",
  "Rules:",
  "- First line: flowchart LR",
  "- Then one statement per line. No prose, no code fences, no blank lines, no comments.",
  "- Node ids are single letters: a, b, c. Labels are 2 to 4 plain words.",
  "- a[Step] for a step, b{Question?} for a decision, c[(Store)] for storage.",
  "- Edges: --> normal, -.-> optional, ==> the main path. Add |yes| or |no| to a branch.",
  "- Use 3 to 10 nodes. Never more than 12. Stop when the idea is clear.",
].join("\n");

export interface StreamOptions {
  idea: string;
  endpoint?: string;
  signal?: AbortSignal;
  /** Cap on the answer length, in tokens. */
  maxTokens?: number;
  /** Called with the raw text of each delta, for a token counter or a log. */
  onToken?: (text: string) => void;
}

export interface InferenceFailure extends Error {
  kind: "network" | "http" | "empty" | "aborted";
}

function failure(kind: InferenceFailure["kind"], message: string): InferenceFailure {
  const error = new Error(message) as InferenceFailure;
  error.kind = kind;
  return error;
}

/** llama.cpp answers at /v1/chat/completions; a bare host:port is enough to configure. */
export function chatUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  if (!trimmed) return `${DEFAULT_ENDPOINT}/v1/chat/completions`;
  if (/\/v1\/chat\/completions$/.test(trimmed)) return trimmed;
  if (/\/v1$/.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

interface DeltaChoice {
  choices?: { delta?: { content?: string }; finish_reason?: string | null }[];
}

/**
 * Ask the model for a diagram and yield its text as it arrives. Yields nothing if the model
 * answers with an empty body; throws an InferenceFailure with a readable message otherwise.
 */
export async function* streamDiagram(options: StreamOptions): AsyncGenerator<string, void, void> {
  const url = chatUrl(options.endpoint ?? DEFAULT_ENDPOINT);
  // A box that stops answering must not leave the panel saying "thinking" forever.
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal,
      body: JSON.stringify({
        model: "local",
        stream: true,
        temperature: 0.15,
        top_p: 0.9,
        max_tokens: options.maxTokens ?? 320,
        stop: ["```", "\n\n\n"],
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: options.idea.trim() },
        ],
      }),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw timeout.aborted
        ? failure("aborted", `The inference box did not answer within ${Math.round(REQUEST_TIMEOUT_MS / 1000)}s.`)
        : failure("aborted", "Stopped.");
    }
    throw failure(
      "network",
      `No answer from the inference box at ${url}. Is llama.cpp running there, and is the address right?`,
    );
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw failure("http", `The inference box answered ${response.status}. ${body.slice(0, 200)}`.trim());
  }
  if (!response.body) throw failure("empty", "The inference box sent no body.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let produced = 0;

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let parsed: DeltaChoice;
        try {
          parsed = JSON.parse(payload) as DeltaChoice;
        } catch {
          continue;
        }
        const text = parsed.choices?.[0]?.delta?.content;
        if (!text) continue;
        produced += text.length;
        options.onToken?.(text);
        yield text;
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (produced === 0) throw failure("empty", "The model answered with nothing. Try a longer idea.");
}
