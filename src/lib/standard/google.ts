/**
 * Accès minimal à Google Agenda par compte de service (sans dépendance externe).
 * L'agenda de Guillaume doit être partagé avec l'e-mail du compte de service,
 * avec le droit « Apporter des modifications aux événements ».
 *
 * Variables d'environnement (exécution, pas build) :
 *   GOOGLE_SA_EMAIL        e-mail du compte de service
 *   GOOGLE_SA_PRIVATE_KEY  clé privée PEM (les retours à la ligne peuvent être écrits \n)
 *   GOOGLE_CALENDAR_ID     agenda où sont créés les rendez-vous (souvent l'adresse Gmail)
 *   GOOGLE_BUSY_CALENDAR_IDS  (facultatif) autres agendas à éviter, séparés par des virgules
 *                          (ex. agenda partagé du couple). GOOGLE_CALENDAR_ID est toujours inclus.
 */
import { createSign } from "node:crypto";
import type { Intervalle } from "./creneaux";

const SCOPE = "https://www.googleapis.com/auth/calendar";
const API = "https://www.googleapis.com/calendar/v3";

let jeton: { valeur: string; expire: number } | null = null;

function config() {
  const email = process.env.GOOGLE_SA_EMAIL;
  const cle = process.env.GOOGLE_SA_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const agenda = process.env.GOOGLE_CALENDAR_ID;
  if (!email || !cle || !agenda) throw new Error("Configuration Google Agenda manquante");
  return { email, cle, agenda };
}

export const agendaConfigure = () => Boolean(process.env.GOOGLE_SA_EMAIL && process.env.GOOGLE_SA_PRIVATE_KEY && process.env.GOOGLE_CALENDAR_ID);

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

async function accessToken(): Promise<string> {
  if (jeton && jeton.expire > Date.now() + 60000) return jeton.valeur;
  const { email, cle } = config();
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const corps = b64url(
    JSON.stringify({ iss: email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: maintenant, exp: maintenant + 3600 }),
  );
  const signature = createSign("RSA-SHA256").update(`${entete}.${corps}`).sign(cle).toString("base64url");

  const rep = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${entete}.${corps}.${signature}`,
    }),
  });
  if (!rep.ok) throw new Error(`Jeton Google refusé (${rep.status})`);
  const data = (await rep.json()) as { access_token: string; expires_in: number };
  jeton = { valeur: data.access_token, expire: Date.now() + data.expires_in * 1000 };
  return jeton.valeur;
}

async function appel<T>(chemin: string, corps: unknown): Promise<T> {
  const rep = await fetch(`${API}${chemin}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(corps),
  });
  if (!rep.ok) throw new Error(`Google Agenda a répondu ${rep.status}`);
  return (await rep.json()) as T;
}

/** Agendas dont les événements rendent un créneau indisponible. */
function agendasOccupes(): string[] {
  const { agenda } = config();
  const autres = (process.env.GOOGLE_BUSY_CALENDAR_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set([agenda, ...autres])];
}

/** Plages occupées (tous agendas surveillés confondus) entre deux instants. */
export async function plagesOccupees(debut: Date, fin: Date): Promise<Intervalle[]> {
  const ids = agendasOccupes();
  const data = await appel<{ calendars: Record<string, { busy: { start: string; end: string }[]; errors?: unknown[] }> }>(
    "/freeBusy",
    { timeMin: debut.toISOString(), timeMax: fin.toISOString(), items: ids.map((id) => ({ id })) },
  );
  return ids.flatMap((id) => {
    const cal = data.calendars[id];
    // Un agenda illisible ne doit jamais laisser croire qu'il est libre
    if (!cal || cal.errors?.length) throw new Error(`Agenda ${id} inaccessible (partage avec le compte de service ?)`);
    return cal.busy.map((b) => ({ debut: new Date(b.start), fin: new Date(b.end) }));
  });
}

/** Crée l'événement de rendez-vous. */
export async function creerEvenement(e: { debut: Date; fin: Date; titre: string; description: string }): Promise<string> {
  const { agenda } = config();
  const data = await appel<{ htmlLink: string }>(`/calendars/${encodeURIComponent(agenda)}/events`, {
    summary: e.titre,
    description: e.description,
    start: { dateTime: e.debut.toISOString(), timeZone: "Europe/Paris" },
    end: { dateTime: e.fin.toISOString(), timeZone: "Europe/Paris" },
    reminders: { useDefault: true },
  });
  return data.htmlLink;
}
