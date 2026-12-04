/**
 * Mails du standard IA : à Guillaume (demande à valider) et au client
 * (demande reçue, confirmation, refus, annulation, déplacement, rappel de la veille).
 */
import { libelle } from "./creneaux";
import type { RendezVous } from "./google";
import { adresseNotification, envoyerMail } from "./mail";
import { lienDecision } from "./outils";

const details = (r: RendezVous) =>
  [
    `Nom : ${r.nom}`,
    `Téléphone : ${r.telephone}`,
    r.email ? `E-mail : ${r.email}` : "E-mail : non donné",
    r.commune && `Commune : ${r.commune}`,
    `Besoin : ${r.besoin}`,
  ]
    .filter(Boolean)
    .join("\n");

/** À Guillaume : nouvelle demande (ou demande déplacée) à valider. */
export function mailAValider(r: RendezVous, contexte: "nouveau" | "deplace") {
  const quand = libelle(r.debut);
  return envoyerMail({
    a: adresseNotification(),
    sujet: `${contexte === "deplace" ? "RDV déplacé" : "Nouveau RDV"} à valider : ${r.nom}, ${quand}`,
    lignes: [
      contexte === "deplace"
        ? `${r.nom} a déplacé son rendez-vous par téléphone. Nouveau créneau : ${quand}.`
        : `Le standard a pris un rendez-vous pour ${quand}.`,
      details(r),
      r.email
        ? "Le client a reçu un mail « demande reçue ». Il recevra la confirmation dès que tu valides."
        : "Le client n'a pas donné d'e-mail : pense à le rappeler pour confirmer.",
    ],
    boutons: [
      { texte: "Valider le rendez-vous", url: lienDecision(r.id, "valider"), couleur: "#15803d" },
      { texte: "Refuser", url: lienDecision(r.id, "refuser"), couleur: "#b91c1c" },
    ],
  });
}

/** À Guillaume : un client a annulé par téléphone. */
export function mailAnnuleGuillaume(r: RendezVous) {
  return envoyerMail({
    a: adresseNotification(),
    sujet: `RDV annulé : ${r.nom}, ${libelle(r.debut)}`,
    lignes: [`${r.nom} a annulé par téléphone son rendez-vous du ${libelle(r.debut)}. Il a été retiré de ton agenda.`, details(r)],
  });
}

/** Au client : demande bien reçue, en attente de confirmation. */
export function mailDemandeRecue(r: RendezVous) {
  return envoyerMail({
    a: r.email,
    sujet: `Votre demande de rendez-vous avec Hexoria, ${libelle(r.debut)}`,
    lignes: [
      "Bonjour,",
      `Merci pour votre appel. Votre demande de rendez-vous pour le ${libelle(r.debut)} est bien enregistrée.`,
      `Votre demande : ${r.besoin}`,
      "Guillaume la confirme très vite, et vous recevrez un mail dès que c'est fait.",
      "Pour changer ou annuler, il suffit d'appeler le 03 22 29 00 38.",
      "À bientôt,\nGuillaume, Hexoria",
    ],
  });
}

/** Au client : rendez-vous confirmé par Guillaume. */
export function mailConfirme(r: RendezVous) {
  return envoyerMail({
    a: r.email,
    sujet: `Rendez-vous confirmé : ${libelle(r.debut)}`,
    lignes: [
      "Bonjour,",
      `C'est confirmé : rendez-vous le ${libelle(r.debut)}${r.commune ? `, à ${r.commune}` : ""}.`,
      `Objet : ${r.besoin}`,
      "Pour changer ou annuler, appelez le 03 22 29 00 38.",
      "À bientôt,\nGuillaume, Hexoria",
    ],
  });
}

/** Au client : Guillaume ne peut pas à ce créneau. */
export function mailRefuse(r: RendezVous) {
  return envoyerMail({
    a: r.email,
    sujet: "Votre demande de rendez-vous avec Hexoria",
    lignes: [
      "Bonjour,",
      `Malheureusement, Guillaume n'est pas disponible le ${libelle(r.debut)}.`,
      "Il vous rappelle très vite pour trouver un autre moment. Vous pouvez aussi rappeler le 03 22 29 00 38.",
      "Merci de votre compréhension,\nGuillaume, Hexoria",
    ],
  });
}

/** Au client : annulation bien prise en compte. */
export function mailAnnuleClient(r: RendezVous) {
  return envoyerMail({
    a: r.email,
    sujet: "Votre rendez-vous avec Hexoria est annulé",
    lignes: [
      "Bonjour,",
      `Votre rendez-vous du ${libelle(r.debut)} est bien annulé.`,
      "Si vous avez besoin d'aide plus tard, appelez simplement le 03 22 29 00 38.",
      "Bonne journée,\nGuillaume, Hexoria",
    ],
  });
}

/** Au client : rappel la veille. */
export function mailRappel(r: RendezVous) {
  const quand = libelle(r.debut);
  return envoyerMail({
    a: r.email,
    sujet: `Rappel : rendez-vous demain, ${quand}`,
    lignes: [
      "Bonjour,",
      `Petit rappel : votre rendez-vous avec Guillaume, c'est demain, ${quand}${r.commune ? `, à ${r.commune}` : ""}.`,
      `Objet : ${r.besoin}`,
      "Un empêchement ? Appelez le 03 22 29 00 38 pour déplacer ou annuler.",
      "À demain,\nGuillaume, Hexoria",
    ],
  });
}
