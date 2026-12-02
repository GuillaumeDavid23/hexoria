/**
 * POST /api/standard/rendez-vous — outil « poser le rendez-vous » de l'agent vocal.
 * Corps : { debut: ISO (renvoyé par /creneaux), nom, telephone, commune?, besoin }
 * Revérifie que le créneau est encore libre avant de l'inscrire dans l'agenda.
 */
import { refuserSiNonAutorise } from "@/lib/standard/auth";
import { HORAIRES_HEXORIA, dansLesHoraires, libelle } from "@/lib/standard/creneaux";
import { agendaConfigure, creerEvenement, plagesOccupees } from "@/lib/standard/google";

const texte = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function POST(request: Request) {
  const refus = refuserSiNonAutorise(request);
  if (refus) return refus;
  if (!agendaConfigure()) return Response.json({ erreur: "Agenda non configuré" }, { status: 503 });

  const corps = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const debut = new Date(texte(corps.debut, 40));
  const nom = texte(corps.nom, 100);
  const telephone = texte(corps.telephone, 30);
  const commune = texte(corps.commune, 100);
  const besoin = texte(corps.besoin, 500);

  if (Number.isNaN(debut.getTime()) || !nom || !telephone || !besoin) {
    return Response.json({ erreur: "Il manque le créneau, le nom, le téléphone ou le besoin" }, { status: 400 });
  }
  if (debut.getTime() < Date.now() || !dansLesHoraires(debut)) {
    return Response.json({ erreur: "Ce créneau n'est pas proposé, en choisir un de la liste" }, { status: 409 });
  }

  const fin = new Date(debut.getTime() + HORAIRES_HEXORIA.dureeMin * 60000);
  try {
    const occupe = await plagesOccupees(debut, fin);
    if (occupe.length) return Response.json({ erreur: "Ce créneau vient d'être pris, en proposer un autre" }, { status: 409 });

    await creerEvenement({
      debut,
      fin,
      titre: `RDV ${nom}${commune ? ` (${commune})` : ""} : ${besoin.slice(0, 60)}`,
      description: [
        "Rendez-vous pris par le standard IA, à confirmer au client.",
        `Nom : ${nom}`,
        `Téléphone : ${telephone}`,
        commune && `Commune : ${commune}`,
        `Besoin : ${besoin}`,
      ]
        .filter(Boolean)
        .join("\n"),
    });
    return Response.json({ ok: true, libelle: libelle(debut) });
  } catch (e) {
    console.error("[standard] rendez-vous", e);
    return Response.json({ erreur: "Agenda indisponible, prendre la demande sans créneau" }, { status: 502 });
  }
}
