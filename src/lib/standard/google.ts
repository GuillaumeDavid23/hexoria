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
import { heureParis, type Intervalle } from "./creneaux";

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

export class ErreurGoogle extends Error {
  constructor(public status: number) {
    super(`Google Agenda a répondu ${status}`);
  }
}

async function requete<T>(methode: string, chemin: string, corps?: unknown): Promise<T> {
  const rep = await fetch(`${API}${chemin}`, {
    method: methode,
    headers: { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  if (!rep.ok) throw new ErreurGoogle(rep.status);
  const texte = await rep.text();
  return (texte ? JSON.parse(texte) : undefined) as T;
}

const appel = <T>(chemin: string, corps: unknown) => requete<T>("POST", chemin, corps);

/** Agendas dont les événements rendent un créneau indisponible. */
function agendasOccupes(): string[] {
  const { agenda } = config();
  const autres = (process.env.GOOGLE_BUSY_CALENDAR_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set([agenda, ...autres])];
}

/** Mots qui, dans le titre d'un événement « journée entière », ferment la journée (congés, fermeture…). */
const JOUR_FERME = /cong[ée]|f[ée]ri[ée]|vacances|fermé|fermeture|absent|repos|ferme\b/i;

type EvenementGoogle = {
  id: string;
  status?: string;
  summary?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: Record<string, string> };
};

const lendemain = (jour: string) => {
  const d = new Date(`${jour}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Journées entières marquées « Congés », « Férié », « Fermé »… dans les agendas surveillés. */
async function journeesFermees(debut: Date, fin: Date): Promise<Intervalle[]> {
  const params = new URLSearchParams({ timeMin: debut.toISOString(), timeMax: fin.toISOString(), singleEvents: "true", maxResults: "250" });
  const listes = await Promise.all(
    agendasOccupes().map((id) =>
      requete<{ items?: EvenementGoogle[] }>("GET", `/calendars/${encodeURIComponent(id)}/events?${params}`),
    ),
  );
  const resultat: Intervalle[] = [];
  for (const e of listes.flatMap((l) => l.items ?? [])) {
    if (e.status === "cancelled" || !e.start?.date || !e.end?.date || !JOUR_FERME.test(e.summary ?? "")) continue;
    // Une journée entière va de start.date (inclus) à end.date (exclu) ; on la ferme jour par jour, en heure de Paris
    for (let jour = e.start.date; jour < e.end.date; jour = lendemain(jour)) {
      const [a, m, j] = jour.split("-").map(Number);
      const [a2, m2, j2] = lendemain(jour).split("-").map(Number);
      resultat.push({ debut: heureParis(a, m, j, 0), fin: heureParis(a2, m2, j2, 0) });
    }
  }
  return resultat;
}

/**
 * Plages occupées entre deux instants : événements « Occupé » de tous les agendas surveillés,
 * plus les journées entières de congés ou de fermeture (même marquées « Disponible »).
 */
export async function plagesOccupees(debut: Date, fin: Date): Promise<Intervalle[]> {
  const ids = agendasOccupes();
  const [data, fermees] = await Promise.all([
    appel<{ calendars: Record<string, { busy: { start: string; end: string }[]; errors?: unknown[] }> }>("/freeBusy", {
      timeMin: debut.toISOString(),
      timeMax: fin.toISOString(),
      items: ids.map((id) => ({ id })),
    }),
    journeesFermees(debut, fin),
  ]);
  const occupe = ids.flatMap((id) => {
    const cal = data.calendars[id];
    // Un agenda illisible ne doit jamais laisser croire qu'il est libre
    if (!cal || cal.errors?.length) throw new Error(`Agenda ${id} inaccessible (partage avec le compte de service ?)`);
    return cal.busy.map((b) => ({ debut: new Date(b.start), fin: new Date(b.end) }));
  });
  return [...occupe, ...fermees];
}

// ---------------------------------------------------------------------------
// Rendez-vous pris par le standard : stockés dans l'agenda lui-même
// (propriétés privées de l'événement), sans base de données.
// ---------------------------------------------------------------------------

export type Statut = "a_confirmer" | "confirme";

export type RendezVous = {
  id: string;
  debut: Date;
  fin: Date;
  statut: Statut;
  nom: string;
  telephone: string;
  email: string;
  commune: string;
  besoin: string;
  /** Rappel de la veille déjà envoyé */
  rappel: boolean;
};

export type NouveauRendezVous = Omit<RendezVous, "id" | "statut" | "rappel">;

function titre(r: Pick<RendezVous, "statut" | "nom" | "commune" | "besoin">) {
  return `${r.statut === "a_confirmer" ? "[À confirmer] " : ""}RDV ${r.nom}${r.commune ? ` (${r.commune})` : ""} : ${r.besoin.slice(0, 60)}`;
}

function description(r: Omit<RendezVous, "id" | "debut" | "fin">) {
  return [
    r.statut === "a_confirmer"
      ? "Rendez-vous pris par le standard IA, à valider (lien dans le mail reçu)."
      : "Rendez-vous pris par le standard IA, confirmé.",
    `Nom : ${r.nom}`,
    `Téléphone : ${r.telephone}`,
    r.email && `E-mail : ${r.email}`,
    r.commune && `Commune : ${r.commune}`,
    `Besoin : ${r.besoin}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function corpsEvenement(r: Omit<RendezVous, "id">) {
  return {
    summary: titre(r),
    description: description(r),
    status: r.statut === "a_confirmer" ? "tentative" : "confirmed",
    start: { dateTime: r.debut.toISOString(), timeZone: "Europe/Paris" },
    end: { dateTime: r.fin.toISOString(), timeZone: "Europe/Paris" },
    extendedProperties: {
      private: {
        standard: "1",
        statut: r.statut,
        nom: r.nom,
        telephone: r.telephone,
        email: r.email,
        commune: r.commune,
        besoin: r.besoin,
        rappel: r.rappel ? "1" : "",
      },
    },
  };
}

function versRendezVous(e: EvenementGoogle): RendezVous | null {
  const p = e.extendedProperties?.private;
  if (e.status === "cancelled" || p?.standard !== "1" || !e.start?.dateTime || !e.end?.dateTime) return null;
  return {
    id: e.id,
    debut: new Date(e.start.dateTime),
    fin: new Date(e.end.dateTime),
    statut: p.statut === "confirme" ? "confirme" : "a_confirmer",
    nom: p.nom ?? "",
    telephone: p.telephone ?? "",
    email: p.email ?? "",
    commune: p.commune ?? "",
    besoin: p.besoin ?? "",
    rappel: p.rappel === "1",
  };
}

const cheminEvenements = () => `/calendars/${encodeURIComponent(config().agenda)}/events`;

/** Crée le rendez-vous « à confirmer » et renvoie son identifiant. */
export async function creerRendezVous(r: NouveauRendezVous): Promise<string> {
  const data = await appel<{ id: string }>(cheminEvenements(), {
    ...corpsEvenement({ ...r, statut: "a_confirmer", rappel: false }),
    reminders: { useDefault: true },
  });
  return data.id;
}

/** Lit un rendez-vous du standard ; null s'il n'existe plus. */
export async function lireRendezVous(id: string): Promise<RendezVous | null> {
  try {
    return versRendezVous(await requete<EvenementGoogle>("GET", `${cheminEvenements()}/${encodeURIComponent(id)}`));
  } catch (e) {
    if (e instanceof ErreurGoogle && (e.status === 404 || e.status === 410)) return null;
    throw e;
  }
}

/** Rendez-vous du standard entre deux instants, éventuellement filtrés par téléphone (normalisé). */
export async function listerRendezVous(debut: Date, fin: Date, telephone?: string): Promise<RendezVous[]> {
  const params = new URLSearchParams({
    timeMin: debut.toISOString(),
    timeMax: fin.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "250",
  });
  params.append("privateExtendedProperty", "standard=1");
  if (telephone) params.append("privateExtendedProperty", `telephone=${telephone}`);
  const data = await requete<{ items?: EvenementGoogle[] }>("GET", `${cheminEvenements()}?${params}`);
  return (data.items ?? []).map(versRendezVous).filter((r): r is RendezVous => r !== null);
}

/** Enregistre les changements d'un rendez-vous (horaire, statut, rappel). */
export async function majRendezVous(r: RendezVous): Promise<void> {
  await requete("PATCH", `${cheminEvenements()}/${encodeURIComponent(r.id)}`, corpsEvenement(r));
}

/** Supprime un rendez-vous (sans erreur s'il n'existe déjà plus). */
export async function supprimerRendezVous(id: string): Promise<void> {
  try {
    await requete("DELETE", `${cheminEvenements()}/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof ErreurGoogle && (e.status === 404 || e.status === 410)) return;
    throw e;
  }
}
