/** Email via the Resend HTTP API. */
import { PermanentError } from "./errors.js";

export async function sendEmail(
  opts: { apiKey: string; from: string; fetchImpl?: typeof fetch },
  to: string,
  subject: string,
  text: string,
): Promise<void> {
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: opts.from, to: [to], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    throw new Error(`email request failed (${(err as { name?: string })?.name ?? "error"})`);
  }
  if (res.ok) return;
  if (res.status === 429 || res.status >= 500) throw new Error(`email provider answered ${res.status}`);
  throw new PermanentError(`email provider answered ${res.status}`);
}
