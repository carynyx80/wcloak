/**
 * Minimal structured stdout logger. Callers must never pass addresses, IPs or
 * signatures as fields (privacy rule: minimal server logs).
 */
export type Fields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  info(msg: string, f?: Fields): void;
  warn(msg: string, f?: Fields): void;
  error(msg: string, f?: Fields): void;
}

export function createLogger(service: string, silent = false): Logger {
  const out = (level: string, msg: string, f?: Fields) => {
    if (silent) return;
    const line = JSON.stringify({ t: new Date().toISOString(), level, service, msg, ...f });
    if (level === "error") process.stderr.write(line + "\n");
    else process.stdout.write(line + "\n");
  };
  return {
    info: (m, f) => out("info", m, f),
    warn: (m, f) => out("warn", m, f),
    error: (m, f) => out("error", m, f),
  };
}
