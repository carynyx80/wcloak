/** Telegram Bot API: sendMessage + long polling (getUpdates) for /start <code> linking. */
import { PermanentError } from "./errors.js";

export interface TgUpdate {
  update_id: number;
  message?: { chat: { id: number | string }; text?: string };
}

export class TelegramApi {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  constructor(token: string, fetchImpl?: typeof fetch, base = "https://api.telegram.org") {
    this.base = `${base}/bot${token}`;
    this.fetchImpl = fetchImpl ?? fetch;
  }

  private async call<T>(method: string, body: unknown, timeoutMs: number): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.base}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      throw new Error(`telegram ${method} request failed (${(err as { name?: string })?.name ?? "error"})`);
    }
    const json = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
    if (res.ok && json?.ok) return json.result as T;
    // never include the URL (it carries the token) in errors
    if (res.status === 429 || res.status >= 500) throw new Error(`telegram ${method} answered ${res.status}`);
    throw new PermanentError(`telegram ${method} answered ${res.status}`);
  }

  getMe() {
    return this.call<{ username?: string }>("getMe", {}, 10_000);
  }

  getUpdates(offset: number, timeoutSec = 25) {
    return this.call<TgUpdate[]>("getUpdates", { offset, timeout: timeoutSec, allowed_updates: ["message"] }, (timeoutSec + 10) * 1000);
  }

  async sendMessage(chatId: string, text: string): Promise<void> {
    await this.call("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true }, 10_000);
  }
}

export type Command = { kind: "start"; code: string } | { kind: "start_bare" } | { kind: "stop" } | null;

export function parseCommand(text: string | undefined): Command {
  if (!text) return null;
  const t = text.trim();
  const m = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/i.exec(t);
  if (m) {
    if (!m[1]) return { kind: "start_bare" };
    return /^[A-Za-z0-9]{6,32}$/.test(m[1]) ? { kind: "start", code: m[1].toUpperCase() } : { kind: "start_bare" };
  }
  if (/^\/stop(?:@\w+)?\s*$/i.test(t)) return { kind: "stop" };
  return null;
}
