/**
 * POST /api/standard/rendez-vous — outil « poser le rendez-vous » de l'agent vocal.
 * Corps : { debut: ISO (renvoyé par /creneaux), nom, telephone, commune?, besoin, email? }
 * Revérifie que le créneau est encore libre, l'inscrit « à confirmer » dans l'agenda,
 * envoie à Guillaume un mail avec les liens Valider / Refuser, et au client un mail « demande reçue ».
 */
import { refuserSiNonAutorise } from "@/lib/standard/auth";
import { HORAIRES_HEXORIA, dansLesHoraires, libelle } from "@/lib/standard/creneaux";
import { agendaConfigure, creerRendezVous, plagesOccupees, type RendezVous } from "@/lib/standard/google";
import { mailAValider, mailDemandeRecue } from "@/lib/standard/messages";
import { emailValide, telephoneNormalise, texte } from "@/lib/standard/outils";

export async function POST(request: Request) {
  const refus = refuserSiNonAutorise(request);
  if (refus) return refus;
  if (!agendaConfigure()) return Response.json({ erreur: "Agenda non configuré" }, { status: 503 });

  const corps = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const debut = new Date(texte(corps.debut, 40));
  const nom = texte(corps.nom, 100);
  const telephone = telephoneNormalise(texte(corps.telephone, 30));
  const commune = texte(corps.commune, 100);
  const besoin = texte(corps.besoin, 500);
  const email = emailValide(corps.email);

  if (Number.isNaN(debut.getTime()) || !nom || !telephone || !besoin) {
    return Response.json({ erreur: "Il manque le créneau, le nom, le téléphone ou le besoin" }, { status: 400 });
  }
  if (debut.getTime() < Date.now() || !dansLesHoraires(debut)) {
    return Response.json({ erreur: "Ce créneau n'est pas proposé, en choisir un de la liste" }, { status: 409 });
  }

  const fin = new Date(debut.getTime() + HORAIRES_HEXORIA.dureeMin * 60000);
  let rdv: RendezVous;
  try {
    const occupe = await plagesOccupees(debut, fin);
    if (occupe.length) return Response.json({ erreur: "Ce créneau vient d'être pris, en proposer un autre" }, { status: 409 });
    const donnees = { debut, fin, nom, telephone, email, commune, besoin };
    rdv = { ...donnees, id: await creerRendezVous(donnees), statut: "a_confirmer", rappel: false };
  } catch (e) {
    console.error("[standard] rendez-vous", e);
    return Response.json({ erreur: "Agenda indisponible, prendre la demande sans créneau" }, { status: 502 });
  }

  // Les mails ne doivent jamais faire échouer la réservation
  const [, mailClient] = await Promise.all([mailAValider(rdv, "nouveau"), email ? mailDemandeRecue(rdv) : false]);
  return Response.json({ ok: true, libelle: libelle(debut), a_confirmer: true, mail_client_envoye: mailClient });
}
