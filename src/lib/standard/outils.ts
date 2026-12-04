import { createHmac, timingSafeEqual } from "node:crypto";

/** Texte nettoyé et tronqué, ou "" si ce n'est pas une chaîne. */
export const texte = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** « +33 6 12 34 56 78 », « 06.12.34.56.78 »… → « 0612345678 » (pour retrouver un client). */
export function telephoneNormalise(v: string): string {
  let d = v.replace(/\D/g, "");
  if (d.startsWith("0033")) d = d.slice(4);
  else if (d.startsWith("33") && d.length === 11) d = d.slice(2);
  if (d.length === 9) d = `0${d}`;
  return d;
}

/** Adresse e-mail plausible, en minuscules ; "" sinon. */
export function emailValide(v: unknown): string {
  const e = texte(v, 120).toLowerCase().replace(/\s+/g, "");
  return /^[^@]+@[^@]+\.[a-z]{2,}$/.test(e) ? e : "";
}

export type Decision = "valider" | "refuser";

function signature(id: string, action: Decision) {
  const secret = process.env.STANDARD_SECRET;
  if (!secret) throw new Error("STANDARD_SECRET manquant");
  return createHmac("sha256", secret).update(`decision:${id}:${action}`).digest("base64url").slice(0, 32);
}

export function signatureValide(id: string, action: Decision, s: string): boolean {
  if (!process.env.STANDARD_SECRET) return false;
  const a = Buffer.from(signature(id, action));
  const b = Buffer.from(s);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Lien du mail de Guillaume pour valider ou refuser un rendez-vous. */
export function lienDecision(id: string, action: Decision): string {
  const p = new URLSearchParams({ e: id, a: action, s: signature(id, action) });
  // Lu à l'exécution : les routes du standard ne sont pas figées au build
  const base = (process.env.SITE_URL || "https://hexoria.fr").replace(/\/$/, "");
  return `${base}/standard/decision?${p}`;
}
