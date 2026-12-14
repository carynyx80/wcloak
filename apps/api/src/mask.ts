/** Masking for alert targets returned by unauthenticated reads. Targets are never logged. */

export function maskEmail(e: string): string {
  const [local = "", domain = ""] = e.split("@");
  const dot = domain.lastIndexOf(".");
  const name = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local.slice(0, 1)}***@${name.slice(0, 1)}***${tld}`;
}

export function maskUrl(u: string): string {
  try {
    const url = new URL(u);
    const host = url.hostname;
    const parts = host.split(".");
    const shown = parts.length > 2 ? `*.${parts.slice(-2).join(".")}` : host;
    return `https://${shown}/***`;
  } catch {
    return "https://***";
  }
}

export function maskChat(chatId: string): string {
  return `chat ***${chatId.slice(-3)}`;
}

export function maskAddress(a: string): string {
  return a.length <= 12 ? `${a.slice(0, 3)}***` : `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function maskTarget(kind: string, target: string, status: string): string {
  if (status === "pending") return "waiting for /start in Telegram";
  if (kind === "email") return maskEmail(target);
  if (kind === "webhook") return maskUrl(target);
  if (kind === "telegram") return maskChat(target);
  return "***";
}
