/**
 * POST /api/standard/rappels — envoie le mail de rappel aux clients dont le rendez-vous
 * confirmé a lieu demain. Appelé chaque soir par le service « rappels » (docker-compose.prod.yml),
 * avec l'en-tête x-standard-secret. Sans effet si le rappel est déjà parti.
 */
import { refuserSiNonAutorise } from "@/lib/standard/auth";
import { heureParis, jourParis } from "@/lib/standard/creneaux";
import { agendaConfigure, listerRendezVous, majRendezVous } from "@/lib/standard/google";
import { mailRappel } from "@/lib/standard/messages";

export async function POST(request: Request) {
  const refus = refuserSiNonAutorise(request);
  if (refus) return refus;
  if (!agendaConfigure()) return Response.json({ erreur: "Agenda non configuré" }, { status: 503 });

  const demain = jourParis(new Date(Date.now() + 86400000));
  const apres = jourParis(new Date(Date.now() + 2 * 86400000));
  const debut = heureParis(demain.annee, demain.mois, demain.jour, 0);
  const fin = heureParis(apres.annee, apres.mois, apres.jour, 0);

  try {
    const aRappeler = (await listerRendezVous(debut, fin)).filter((r) => r.statut === "confirme" && r.email && !r.rappel);
    let envoyes = 0;
    for (const r of aRappeler) {
      if (await mailRappel(r)) {
        await majRendezVous({ ...r, rappel: true });
        envoyes++;
      }
    }
    return Response.json({ ok: true, envoyes, a_rappeler: aRappeler.length });
  } catch (e) {
    console.error("[standard] rappels", e);
    return Response.json({ erreur: "Agenda indisponible" }, { status: 502 });
  }
}
