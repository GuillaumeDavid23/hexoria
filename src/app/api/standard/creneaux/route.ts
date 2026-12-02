/**
 * POST /api/standard/creneaux — outil « voir les créneaux libres » de l'agent vocal.
 * Corps (tout facultatif) :
 *   a_partir_du : "AAAA-MM-JJ", premier jour souhaité par le client (défaut : aujourd'hui)
 *   jours       : nombre de jours à regarder à partir de cette date (1 à 21, défaut 7)
 *   moment      : "matin" | "apres-midi"
 * Réponse : { aujourdhui, creneaux: [{ debut: ISO, libelle: "jeudi 4 décembre à 10 h" }] }
 * Au plus 6 créneaux, 2 par jour, pour proposer plusieurs jours.
 */
import { refuserSiNonAutorise } from "@/lib/standard/auth";
import { HORAIRES_HEXORIA, creneauxLibres, dateDuJour, libelle } from "@/lib/standard/creneaux";
import { agendaConfigure, plagesOccupees } from "@/lib/standard/google";

export async function POST(request: Request) {
  const refus = refuserSiNonAutorise(request);
  if (refus) return refus;
  if (!agendaConfigure()) return Response.json({ erreur: "Agenda non configuré" }, { status: 503 });

  const corps = (await request.json().catch(() => ({}))) as { jours?: unknown; a_partir_du?: unknown; moment?: unknown };
  const jours = Math.min(21, Math.max(1, Number(corps.jours) || 7));
  const moment = corps.moment === "matin" || corps.moment === "apres-midi" ? corps.moment : undefined;

  const maintenant = new Date();
  const demande = typeof corps.a_partir_du === "string" ? dateDuJour(corps.a_partir_du) : null;
  // Pas plus de 3 mois à l'avance
  const depuis = demande && demande > maintenant && demande.getTime() - maintenant.getTime() < 92 * 86400000 ? demande : maintenant;

  try {
    const occupe = await plagesOccupees(depuis, new Date(depuis.getTime() + (jours + 1) * 86400000));
    const creneaux = creneauxLibres(maintenant, occupe, jours, HORAIRES_HEXORIA, { depuis, moment }).map((c) => ({
      debut: c.debut.toISOString(),
      libelle: libelle(c.debut),
    }));
    const aujourdhui = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
    return Response.json({ aujourdhui, creneaux });
  } catch (e) {
    console.error("[standard] créneaux", e);
    return Response.json({ erreur: "Agenda indisponible, prendre la demande sans créneau" }, { status: 502 });
  }
}
