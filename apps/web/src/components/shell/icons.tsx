/** Small line icons drawn for this app (1.5px stroke, 20px grid). */
const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const Icon = {
  vault: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <rect x="2.5" y="3.5" width="15" height="13" rx="3" />
      <circle cx="10" cy="10" r="3" />
      <path d="M10 7v-.5M10 13.5V13M5.5 16.5v1M14.5 16.5v1" />
    </svg>
  ),
  scan: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M3 7V5a2 2 0 0 1 2-2h2M13 3h2a2 2 0 0 1 2 2v2M17 13v2a2 2 0 0 1-2 2h-2M7 17H5a2 2 0 0 1-2-2v-2" />
      <path d="M3 10h14" />
    </svg>
  ),
  proof: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M10 2.5l6 2.5v4.5c0 4-2.6 6.8-6 8-3.4-1.2-6-4-6-8V5l6-2.5z" />
      <path d="M7.2 10.2l2 2 3.8-4" />
    </svg>
  ),
  contracts: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M5 2.5h7l3.5 3.5v11.5H5z" />
      <path d="M12 2.5V6h3.5M7.5 10h5M7.5 13h5" />
    </svg>
  ),
  status: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M2.5 10.5h3l2-5 3 9 2-6 1.5 2h3.5" />
    </svg>
  ),
  docs: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M3 4.5c2.5-1 4.8-1 7 .5 2.2-1.5 4.5-1.5 7-.5v11c-2.5-1-4.8-1-7 .5-2.2-1.5-4.5-1.5-7-.5z" />
      <path d="M10 5v11" />
    </svg>
  ),
  guides: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M12.8 7.2l-1.7 4-4 1.6 1.7-4z" />
    </svg>
  ),
  answers: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M3.5 4.5h13v9h-7l-3.5 3v-3H3.5z" />
      <path d="M8.3 7.6a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.5-.7 1M10 11.6v.1" />
    </svg>
  ),
  offline: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M10 3v9M6.5 8.5L10 12l3.5-3.5M3.5 13.5v2a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-2" />
    </svg>
  ),
  more: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <circle cx="4.5" cy="10" r="1" />
      <circle cx="10" cy="10" r="1" />
      <circle cx="15.5" cy="10" r="1" />
    </svg>
  ),
  sound: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M3 8v4h3l4 3.5v-11L6 8z" />
      <path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.2 5.3a6.5 6.5 0 0 1 0 9.4" />
    </svg>
  ),
  mute: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M3 8v4h3l4 3.5v-11L6 8z" />
      <path d="M13 8l4 4M17 8l-4 4" />
    </svg>
  ),
  moon: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M16 12.5A6.5 6.5 0 0 1 7.5 4a6.5 6.5 0 1 0 8.5 8.5z" />
    </svg>
  ),
  sun: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <circle cx="10" cy="10" r="3.2" />
      <path d="M10 2.5v1.5M10 16v1.5M2.5 10H4M16 10h1.5M4.7 4.7l1 1M14.3 14.3l1 1M4.7 15.3l1-1M14.3 5.7l1-1" />
    </svg>
  ),
  replay: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M4 10a6 6 0 1 0 1.8-4.3M4 3.5v3h3" />
    </svg>
  ),
  panel: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
      <path d="M7.5 3.5v13" />
    </svg>
  ),
  x: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M4 4l12 12M16 4L4 16" />
    </svg>
  ),
  github: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden fill="currentColor">
      <path d="M10 1.8a8.2 8.2 0 0 0-2.6 16c.4.1.6-.2.6-.4v-1.5c-2.3.5-2.8-1-2.8-1-.4-1-.9-1.2-.9-1.2-.7-.5.1-.5.1-.5.8.1 1.3.9 1.3.9.7 1.3 2 .9 2.5.7.1-.5.3-.9.5-1.1-1.8-.2-3.7-.9-3.7-4.1 0-.9.3-1.6.9-2.2-.1-.2-.4-1 .1-2.2 0 0 .7-.2 2.2.9a7.6 7.6 0 0 1 4 0c1.5-1 2.2-.9 2.2-.9.4 1.1.2 1.9.1 2.2.5.6.9 1.3.9 2.2 0 3.2-1.9 3.9-3.7 4.1.3.3.6.8.6 1.5v2.3c0 .2.1.5.6.4A8.2 8.2 0 0 0 10 1.8z" />
    </svg>
  ),
  arrow: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M4 10h12M11 5l5 5-5 5" />
    </svg>
  ),
  external: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M8 4H5a1.5 1.5 0 0 0-1.5 1.5v9.5A1.5 1.5 0 0 0 5 16.5h9.5A1.5 1.5 0 0 0 16 15v-3M11 3.5h5.5V9M16.5 3.5L9 11" />
    </svg>
  ),
  alerts: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 1.5h-13z" />
      <path d="M8.2 17a2 2 0 0 0 3.6 0" />
    </svg>
  ),
  token: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <circle cx="10" cy="10" r="7.5" />
      <circle cx="10" cy="10" r="4" />
      <path d="M10 6v8" />
    </svg>
  ),
  priority: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M4 15.5h12M6 11.5l4-4 4 4M6 7.5l4-4 4 4" />
    </svg>
  ),
  watch: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M1.8 10S4.8 4.5 10 4.5 18.2 10 18.2 10 15.2 15.5 10 15.5 1.8 10 1.8 10z" />
      <circle cx="10" cy="10" r="2.5" />
    </svg>
  ),
  flame: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <path d="M10 17.5c-3 0-5-2-5-4.8 0-3.2 3-4.5 3.4-8.2 2.3 1.4 3.4 3.4 3.1 5.6.9-.5 1.5-1.4 1.7-2.4 1.4 1.3 2.8 3 2.8 5 0 2.8-2 4.8-6 4.8z" />
    </svg>
  ),
  key: (c?: string) => (
    <svg viewBox="0 0 20 20" className={c} aria-hidden {...P}>
      <circle cx="6.5" cy="13.5" r="3.5" />
      <path d="M9 11l7.5-7.5M14 6l2 2M12 8l1.5 1.5" />
    </svg>
  ),
};

export type IconName = keyof typeof Icon;
