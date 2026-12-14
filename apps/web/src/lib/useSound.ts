"use client";

import { useCallback, useEffect } from "react";
import { getEngine, type SoundName } from "./audio";
import { getPrefs, setPrefs, usePrefs } from "./prefs";

/** Returns a stable function that plays a synthesised sound (no-op until audio has started). */
export function useSound(name: SoundName): () => void {
  return useCallback(() => getEngine().play(name), [name]);
}

/** Starts the audio context; call only from a user gesture. */
export async function startAudio() {
  await getEngine().start(getPrefs().muted);
}

export async function toggleMute() {
  const muted = !getPrefs().muted;
  setPrefs({ muted });
  const e = getEngine();
  if (!e.started && !muted) await e.start(false);
  else e.setMuted(muted);
}

/** Mount once: keeps the engine in sync with the mute preference and tab visibility. */
export function useAudioLifecycle() {
  const { muted } = usePrefs();
  useEffect(() => {
    getEngine().setMuted(muted);
  }, [muted]);
  useEffect(() => {
    const onVis = () => getEngine().setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
}
