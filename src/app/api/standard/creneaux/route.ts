/**
 * POST /api/standard/creneaux — outil « voir les créneaux libres » de l'agent vocal.
 * Corps (facultatif) : { "jours": 7 }  → nombre de jours à regarder (1 à 21).
 * Réponse : { creneaux: [{ debut: ISO, libelle: "jeudi 4 décembre à 10 h" }] }
 */
import { refuserSiNonAutorise } from "@/lib/standard/auth";
import { creneauxLibres, libelle } from "@/lib/standard/creneaux";
import { agendaConfigure, plagesOccupees } from "@/lib/standard/google";

export async function POST(request: Request) {
  const refus = refuserSiNonAutorise(request);
  if (refus) return refus;
  if (!agendaConfigure()) return Response.json({ erreur: "Agenda non configuré" }, { status: 503 });

  const corps = (await request.json().catch(() => ({}))) as { jours?: unknown };
  const jours = Math.min(21, Math.max(1, Number(corps.jours) || 7));

  const maintenant = new Date();
  try {
    const occupe = await plagesOccupees(maintenant, new Date(maintenant.getTime() + (jours + 1) * 86400000));
    const creneaux = creneauxLibres(maintenant, occupe, jours).map((c) => ({ debut: c.debut.toISOString(), libelle: libelle(c.debut) }));
    return Response.json({ creneaux });
  } catch (e) {
    console.error("[standard] créneaux", e);
    return Response.json({ erreur: "Agenda indisponible, prendre la demande sans créneau" }, { status: 502 });
  }
}
