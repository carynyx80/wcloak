import { copy } from "@qcloak/config";
import type { IconName } from "./icons";

export type NavItem = { href: string; label: string; icon: IconName };

export const appNav: NavItem[] = [
  { href: "/vault", label: copy.nav.vault, icon: "vault" },
  { href: "/scan", label: copy.nav.scan, icon: "scan" },
  { href: "/proof", label: copy.nav.proof, icon: "proof" },
  { href: "/alerts", label: copy.nav.alerts, icon: "alerts" },
  { href: "/contracts", label: copy.nav.contracts, icon: "contracts" },
  { href: "/status", label: copy.nav.status, icon: "status" },
];

export const learnNav: NavItem[] = [
  { href: "/docs", label: copy.nav.docs, icon: "docs" },
  { href: "/guides", label: copy.nav.guides, icon: "guides" },
  { href: "/answers", label: copy.nav.answers, icon: "answers" },
  { href: "/token", label: copy.nav.token, icon: "token" },
  { href: "/offline", label: copy.nav.offline, icon: "offline" },
];

export const mobileTabs: NavItem[] = [
  { href: "/vault", label: copy.nav.vault, icon: "vault" },
  { href: "/scan", label: copy.nav.scan, icon: "scan" },
  { href: "/proof", label: copy.nav.proof, icon: "proof" },
];

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}
