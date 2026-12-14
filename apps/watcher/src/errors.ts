/** A delivery error that retrying cannot fix (refused target, 4xx, channel without secret). */
export class PermanentError extends Error {
  readonly permanent = true;
}

export const isPermanent = (e: unknown): boolean => !!e && typeof e === "object" && (e as { permanent?: boolean }).permanent === true;

export const errText = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : String(e).slice(0, 200));
