/**
 * POST /api/standard/mes-rendez-vous — outil « retrouver les rendez-vous d'un client ».
 * Corps : { telephone }
 * Réponse : { rendez_vous: [{ id, libelle, statut: "a_confirmer" | "confirme", besoin }] } (rendez-vous à venir)
 */
import { refuserSiNonAutorise } from "@/lib/standard/auth";
import { libelle } from "@/lib/standard/creneaux";
import { agendaConfigure, listerRendezVous } from "@/lib/standard/google";
import { telephoneNormalise, texte } from "@/lib/standard/outils";

export async function POST(request: Request) {
  const refus = refuserSiNonAutorise(request);
  if (refus) return refus;
  if (!agendaConfigure()) return Response.json({ erreur: "Agenda non configuré" }, { status: 503 });

  const corps = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const telephone = telephoneNormalise(texte(corps.telephone, 30));
  if (telephone.length < 10) return Response.json({ erreur: "Numéro de téléphone incomplet" }, { status: 400 });

  try {
    const maintenant = new Date();
    const liste = await listerRendezVous(maintenant, new Date(maintenant.getTime() + 120 * 86400000), telephone);
    return Response.json({
      rendez_vous: liste.map((r) => ({ id: r.id, libelle: libelle(r.debut), statut: r.statut, besoin: r.besoin })),
    });
  } catch (e) {
    console.error("[standard] mes-rendez-vous", e);
    return Response.json({ erreur: "Agenda indisponible, noter la demande pour que Guillaume rappelle" }, { status: 502 });
  }
}
