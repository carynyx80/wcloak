"use client";

import { useSyncExternalStore } from "react";

export type Theme = "cloak" | "linen";
export type Prefs = { muted: boolean; theme: Theme; sidebarCollapsed: boolean };

const KEYS = { muted: "qc:muted", theme: "qc:theme", sidebar: "qc:sidebar" } as const;
const DEFAULTS: Prefs = { muted: false, theme: "cloak", sidebarCollapsed: false };

function read(): Prefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const ls = window.localStorage;
    return {
      muted: ls.getItem(KEYS.muted) === "1",
      theme: ls.getItem(KEYS.theme) === "linen" ? "linen" : "cloak",
      sidebarCollapsed: ls.getItem(KEYS.sidebar) === "1",
    };
  } catch {
    return DEFAULTS;
  }
}

let state: Prefs = DEFAULTS;
let loaded = false;
const listeners = new Set<() => void>();

function ensure() {
  if (!loaded && typeof window !== "undefined") {
    state = read();
    loaded = true;
  }
}

export function getPrefs(): Prefs {
  ensure();
  return state;
}

export function setPrefs(patch: Partial<Prefs>) {
  ensure();
  state = { ...state, ...patch };
  try {
    if (patch.muted !== undefined) localStorage.setItem(KEYS.muted, patch.muted ? "1" : "0");
    if (patch.theme !== undefined) localStorage.setItem(KEYS.theme, patch.theme);
    if (patch.sidebarCollapsed !== undefined) localStorage.setItem(KEYS.sidebar, patch.sidebarCollapsed ? "1" : "0");
  } catch {
    /* storage may be unavailable (private mode); preferences then last for the session */
  }
  if (patch.theme !== undefined) document.documentElement.dataset.theme = patch.theme;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, getPrefs, () => DEFAULTS);
}

/** Inline, render-blocking script that applies the saved theme before first paint. */
export const themeBootScript = `try{var t=localStorage.getItem("${KEYS.theme}");if(t==="linen")document.documentElement.dataset.theme="linen"}catch(e){}`;
