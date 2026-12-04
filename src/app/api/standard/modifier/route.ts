/**
 * POST /api/standard/modifier — outil « déplacer ou annuler un rendez-vous ».
 * Corps : { id (renvoyé par /mes-rendez-vous), telephone, action: "annuler" | "deplacer", nouveau_debut? (ISO de /creneaux) }
 * Le téléphone doit correspondre à celui du rendez-vous. Un rendez-vous déplacé repasse « à confirmer ».
 */
import { refuserSiNonAutorise } from "@/lib/standard/auth";
import { HORAIRES_HEXORIA, dansLesHoraires, libelle } from "@/lib/standard/creneaux";
import { agendaConfigure, lireRendezVous, majRendezVous, plagesOccupees, supprimerRendezVous } from "@/lib/standard/google";
import { mailAValider, mailAnnuleClient, mailAnnuleGuillaume, mailDemandeRecue } from "@/lib/standard/messages";
import { telephoneNormalise, texte } from "@/lib/standard/outils";

export async function POST(request: Request) {
  const refus = refuserSiNonAutorise(request);
  if (refus) return refus;
  if (!agendaConfigure()) return Response.json({ erreur: "Agenda non configuré" }, { status: 503 });

  const corps = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = texte(corps.id, 200);
  const telephone = telephoneNormalise(texte(corps.telephone, 30));
  const action = corps.action;
  if (!id || !telephone || (action !== "annuler" && action !== "deplacer")) {
    return Response.json({ erreur: "Il manque l'identifiant, le téléphone ou l'action (annuler ou deplacer)" }, { status: 400 });
  }

  try {
    const rdv = await lireRendezVous(id);
    if (!rdv || rdv.telephone !== telephone || rdv.debut.getTime() < Date.now()) {
      return Response.json({ erreur: "Rendez-vous introuvable pour ce numéro" }, { status: 404 });
    }

    if (action === "annuler") {
      await supprimerRendezVous(rdv.id);
      await Promise.all([mailAnnuleGuillaume(rdv), rdv.email ? mailAnnuleClient(rdv) : false]);
      return Response.json({ ok: true, annule: libelle(rdv.debut) });
    }

    const debut = new Date(texte(corps.nouveau_debut, 40));
    if (Number.isNaN(debut.getTime()) || debut.getTime() < Date.now() || !dansLesHoraires(debut)) {
      return Response.json({ erreur: "Nouveau créneau non proposé, en choisir un renvoyé par voir_creneaux" }, { status: 409 });
    }
    const fin = new Date(debut.getTime() + HORAIRES_HEXORIA.dureeMin * 60000);
    // Le rendez-vous lui-même ne doit pas bloquer son nouveau créneau
    const occupe = (await plagesOccupees(debut, fin)).filter(
      (o) => !(o.debut.getTime() === rdv.debut.getTime() && o.fin.getTime() === rdv.fin.getTime()),
    );
    if (occupe.length) return Response.json({ erreur: "Ce créneau vient d'être pris, en proposer un autre" }, { status: 409 });

    const ancien = libelle(rdv.debut);
    const deplace = { ...rdv, debut, fin, statut: "a_confirmer" as const, rappel: false };
    await majRendezVous(deplace);
    await Promise.all([mailAValider(deplace, "deplace"), deplace.email ? mailDemandeRecue(deplace) : false]);
    return Response.json({ ok: true, ancien, nouveau: libelle(debut), a_confirmer: true });
  } catch (e) {
    console.error("[standard] modifier", e);
    return Response.json({ erreur: "Agenda indisponible, noter la demande pour que Guillaume rappelle" }, { status: 502 });
  }
}
