/**
 * Model providers.
 *
 * A person connects Claude, ChatGPT or Gemini with their own key. The key is sent once to this
 * service, encrypted at rest, and never leaves it again: the browser only ever sees whether a
 * provider is connected and the last four characters. Every model request is proxied here, so a
 * key never lives in a page, never enters the room document, and never appears in a log line.
 *
 * Local (llama.cpp) needs no key: it is a machine on the network, not an account.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import path from "node:path";
import { SYSTEM_PROMPT, REQUEST_TIMEOUT_MS } from "../../../packages/diagram/src/inference.ts";

export type ProviderId = "local" | "anthropic" | "openai" | "google";

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  model: string;
  needsKey: boolean;
  connected: boolean;
  /** The last four characters, so a person can tell which key is in there. */
  hint?: string;
  updatedAt?: number;
}

export interface ProviderConfig {
  id: ProviderId;
  label: string;
  defaultModel: string;
  needsKey: boolean;
}

/**
 * The model each provider uses unless a job names one. Model names get retired, so each can be
 * changed without touching code: LOCAL_MODEL, ANTHROPIC_MODEL, OPENAI_MODEL, GEMINI_MODEL.
 */
export const PROVIDERS: ProviderConfig[] = [
  { id: "local", label: "Local", defaultModel: process.env.LOCAL_MODEL ?? "Qwen3 4B", needsKey: false },
  { id: "anthropic", label: "Claude", defaultModel: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5", needsKey: true },
  { id: "openai", label: "ChatGPT", defaultModel: process.env.OPENAI_MODEL ?? "gpt-4.1-mini", needsKey: true },
  { id: "google", label: "Gemini", defaultModel: process.env.GEMINI_MODEL ?? "gemini-2.5-flash", needsKey: true },
];

interface StoredKey {
  cipher: string;
  iv: string;
  tag: string;
  hint: string;
  updatedAt: number;
}

type OwnerKeys = Partial<Record<ProviderId, StoredKey>>;

/**
 * Keys belong to a person, not to a room. Each browser has an owner id, and a key saved under one
 * owner is invisible to every other owner, including the last-four hint. The file keeps a version so
 * the old room-wide shape can never be read back as somebody's key.
 */
type Store = { version: 2; owners: Record<string, OwnerKeys> };

const KEYS_PATH = process.env.KEYS_PATH ?? path.join(process.env.DATA_DIR ?? "./data", "provider-keys.json");
const SECRET_PATH = process.env.KEYS_SECRET_PATH ?? path.join(process.env.DATA_DIR ?? "./data", "provider-keys.secret");

let secret: Buffer | null = null;

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** The encryption key lives beside the data, outside the repo, and is created once. */
async function encryptionKey(): Promise<Buffer> {
  if (secret) return secret;
  await mkdir(path.dirname(SECRET_PATH), { recursive: true });
  const saved = await readIfPresent(SECRET_PATH);
  // Only a missing file gets a new secret: replacing an unreadable one would orphan every saved key.
  const bytes = saved === null ? randomBytes(32) : Buffer.from(saved.trim(), "base64");
  if (bytes.length !== 32) throw new Error("the key file is not 32 bytes");
  if (saved === null) await writeFile(SECRET_PATH, bytes.toString("base64"), { mode: 0o600, flag: "wx" });
  secret = bytes;
  return secret;
}

async function readStore(): Promise<Store> {
  const saved = await readIfPresent(KEYS_PATH);
  if (saved === null) return { version: 2, owners: {} };
  const parsed = JSON.parse(saved) as Partial<Store> & Record<string, unknown>;
  if (parsed.version === 2 && parsed.owners && typeof parsed.owners === "object") return parsed as Store;
  // Anything written before keys were per person is unreadable now: it is dropped, not attributed
  // to whoever happens to open the room next.
  return { version: 2, owners: {} };
}

async function writeStore(store: Store): Promise<void> {
  await mkdir(path.dirname(KEYS_PATH), { recursive: true });
  const temp = `${KEYS_PATH}.tmp`;
  await writeFile(temp, JSON.stringify(store, null, 2), { mode: 0o600 });
  await rename(temp, KEYS_PATH);
}

export async function listProviders(owner: string): Promise<ProviderInfo[]> {
  const store = await readStore();
  const mine = store.owners[owner] ?? {};
  return PROVIDERS.map((config) => {
    const stored = mine[config.id];
    return {
      id: config.id,
      label: config.label,
      model: config.defaultModel,
      needsKey: config.needsKey,
      connected: config.needsKey ? Boolean(stored) : true,
      ...(stored ? { hint: stored.hint, updatedAt: stored.updatedAt } : {}),
    };
  });
}

export async function setProviderKey(owner: string, id: ProviderId, key: string): Promise<ProviderInfo> {
  const config = PROVIDERS.find((provider) => provider.id === id);
  if (!config) throw new ProviderError("unknown_provider", "There is no such provider.");
  const clean = key.trim();
  if (!clean) throw new ProviderError("invalid_key", "That key is empty.");
  const secretBytes = await encryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretBytes, iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const store = await readStore();
  store.owners[owner] = { ...(store.owners[owner] ?? {}), [id]: {
    cipher: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    hint: clean.slice(-4),
    updatedAt: Date.now(),
  } };
  await writeStore(store);
  const info = (await listProviders(owner)).find((provider) => provider.id === id);
  if (!info) throw new ProviderError("unknown_provider", "There is no such provider.");
  return info;
}

export async function deleteProviderKey(owner: string, id: ProviderId): Promise<void> {
  const store = await readStore();
  const mine = store.owners[owner];
  if (!mine) return;
  delete mine[id];
  if (Object.keys(mine).length === 0) delete store.owners[owner];
  await writeStore(store);
}

/** The key, decrypted, only inside this process, only for the length of one request. */
async function getKey(owner: string, id: ProviderId): Promise<string> {
  const store = await readStore();
  const stored = store.owners[owner]?.[id];
  if (!stored) throw new ProviderError("no_key", "No key is saved for that provider yet.");
  const secretBytes = await encryptionKey();
  try {
    const decipher = createDecipheriv("aes-256-gcm", secretBytes, Buffer.from(stored.iv, "base64"));
    decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(stored.cipher, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new ProviderError("bad_key_store", "The saved key could not be read. Remove it and add it again.");
  }
}

export class ProviderError extends Error {
  kind:
    | "invalid_key"
    | "rate_limit"
    | "model_missing"
    | "network"
    | "no_key"
    | "unknown_provider"
    | "bad_key_store"
    | "empty";

  constructor(kind: ProviderError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Turn an HTTP answer into copy a person can act on, without echoing their key back. */
async function failureFor(response: Response): Promise<ProviderError> {
  const body = await response.text().catch(() => "");
  // Providers wrap the reason in JSON; take the message out so the person reads a sentence.
  let detail = body.slice(0, 220);
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string }; message?: string };
    const message = parsed.error?.message ?? parsed.message;
    if (typeof message === "string") detail = message;
  } catch {
    // not JSON; keep the raw text
  }
  detail = detail.replace(/sk-[A-Za-z0-9_-]+/g, "sk-…");
  if (response.status === 401 || response.status === 403) {
    return new ProviderError("invalid_key", "That key was refused. Check it and save it again.");
  }
  if (response.status === 429) {
    const retry = response.headers.get("retry-after");
    return new ProviderError(
      "rate_limit",
      retry ? `Rate limited by the provider. Try again in ${retry}s.` : "Rate limited by the provider. Try again shortly.",
    );
  }
  // A retired or misspelled model comes back as 400 or 404 with the provider's own words; pass
  // those through rather than calling it a network problem.
  const looksLikeModel = /model/i.test(detail) && /(not\s*found|does not exist|unknown|invalid|no such|unsupported)/i.test(detail);
  if (response.status === 404 || (response.status === 400 && looksLikeModel)) {
    return new ProviderError("model_missing", detail || "The provider does not know that model.");
  }
  return new ProviderError("network", `The provider answered ${response.status}. ${detail}`.trim());
}

interface StreamRequest {
  owner: string;
  provider: ProviderId;
  model: string;
  prompt: string;
  maxTokens: number;
  signal?: AbortSignal;
}

async function* sse(response: Response): AsyncGenerator<string, void, void> {
  if (!response.body) throw new ProviderError("empty", "The provider sent no body.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n");
      while (index !== -1) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf("\n");
        if (line.startsWith("data:")) yield line.slice(5).trim();
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function jsonBody(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const TIMEOUT = REQUEST_TIMEOUT_MS;

function signalWithTimeout(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(TIMEOUT);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function post(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: signalWithTimeout(signal),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw new ProviderError("network", `The provider did not answer within ${Math.round(TIMEOUT / 1000)}s.`);
    }
    throw new ProviderError("network", "Could not reach the provider. Check the network on this machine.");
  }
  if (!response.ok) throw await failureFor(response);
  return response;
}

/** One stream of text, whichever provider produced it. */
export async function* streamFromProvider(request: StreamRequest): AsyncGenerator<string, void, void> {
  const { owner, provider, model, prompt, maxTokens, signal } = request;

  if (provider === "local") {
    const base = (process.env.INFERENCE_URL ?? "http://localhost:8080").replace(/\/+$/, "");
    const response = await post(
      `${base}/v1/chat/completions`,
      {},
      {
        model,
        stream: true,
        temperature: 0.15,
        top_p: 0.9,
        max_tokens: maxTokens,
        // Not on a code fence: many models open with one, and the answer would end before it began.
        stop: ["\n\n\n"],
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
      },
      signal,
    );
    for await (const data of sse(response)) {
      if (data === "[DONE]") continue;
      const parsed = jsonBody(data);
      const text = (parsed?.choices as { delta?: { content?: string } }[] | undefined)?.[0]?.delta?.content;
      if (text) yield text;
    }
    return;
  }

  if (provider === "anthropic") {
    const key = await getKey(owner, "anthropic");
    const base = (process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com").replace(/\/+$/, "");
    const response = await post(
      `${base}/v1/messages`,
      { "x-api-key": key, "anthropic-version": "2023-06-01" },
      {
        model,
        max_tokens: maxTokens,
        temperature: 0.2,
        stream: true,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: prompt }],
      },
      signal,
    );
    for await (const data of sse(response)) {
      const parsed = jsonBody(data);
      const type = parsed?.type;
      if (type === "content_block_delta") {
        const text = (parsed?.delta as { text?: string } | undefined)?.text;
        if (text) yield text;
      } else if (type === "error") {
        const message = (parsed?.error as { message?: string } | undefined)?.message ?? "The provider reported an error.";
        throw new ProviderError("network", message);
      }
    }
    return;
  }

  if (provider === "openai") {
    const key = await getKey(owner, "openai");
    const base = (process.env.OPENAI_BASE_URL ?? "https://api.openai.com").replace(/\/+$/, "");
    const response = await post(
      `${base}/v1/chat/completions`,
      { authorization: `Bearer ${key}` },
      {
        model,
        stream: true,
        temperature: 0.2,
        max_completion_tokens: maxTokens,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
      },
      signal,
    );
    for await (const data of sse(response)) {
      if (data === "[DONE]") continue;
      const parsed = jsonBody(data);
      const text = (parsed?.choices as { delta?: { content?: string } }[] | undefined)?.[0]?.delta?.content;
      if (text) yield text;
    }
    return;
  }

  if (provider === "google") {
    const key = await getKey(owner, "google");
    const base = (process.env.GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com").replace(/\/+$/, "");
    const url = `${base}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`;
    const response = await post(
      url,
      {},
      {
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: maxTokens },
      },
      signal,
    );
    for await (const data of sse(response)) {
      const parsed = jsonBody(data);
      const parts = (parsed?.candidates as { content?: { parts?: { text?: string }[] } }[] | undefined)?.[0]?.content?.parts;
      const text = parts?.map((part) => part.text ?? "").join("") ?? "";
      if (text) yield text;
    }
    return;
  }

  throw new ProviderError("unknown_provider", "There is no such provider.");
}

/** A real, tiny call, so testing a key means something. */
export async function testProvider(owner: string, id: ProviderId, model: string): Promise<{ ok: boolean; message: string }> {
  const controller = new AbortController();
  let text = "";
  try {
    for await (const chunk of streamFromProvider({
      owner,
      provider: id,
      model,
      prompt: "Reply with the single word: ready",
      maxTokens: 12,
      signal: controller.signal,
    })) {
      text += chunk;
      if (text.length > 40) break;
    }
  } catch (error) {
    if (error instanceof ProviderError) return { ok: false, message: error.message };
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    controller.abort();
  }
  const clean = text.trim();
  return clean
    ? { ok: true, message: `Answered: “${clean.slice(0, 60)}”` }
    : { ok: false, message: "The provider answered with nothing." };
}

export function providerLabel(id: ProviderId): string {
  return PROVIDERS.find((provider) => provider.id === id)?.label ?? id;
}
