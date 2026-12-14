/**
 * Content model shared between the web app (renderer) and the content files
 * in this folder. Inline strings support [label](href), `code` and **bold**.
 */
export type Inline = string;

export type Block =
  | { type: "p"; text: Inline }
  | { type: "h2"; text: string }
  | { type: "list"; items: Inline[] }
  | { type: "steps"; items: { title: string; body: Inline; calls?: string }[] }
  | { type: "cite"; file: string; symbol: string; note?: Inline }
  | { type: "callout"; tone: "info" | "warn"; text: Inline }
  | { type: "code"; lang: string; code: string };

export type Page = {
  slug: string;
  title: string;
  description: string;
  blocks: Block[];
  notProtected: Inline[];
};

export type Faq = { q: string; a: Inline; href: string };
