/**
 * Calcul des créneaux libres du standard IA (heure de Paris).
 * Fonctions pures : aucune dépendance à Google, testables seules.
 */

export const FUSEAU = "Europe/Paris";

export type Intervalle = { debut: Date; fin: Date };

export type Horaires = {
  /** Jours ouvrés, 1 = lundi … 7 = dimanche */
  jours: number[];
  /** Plages d'ouverture en heures décimales, ex. [[9, 12], [14, 18]] */
  plages: [number, number][];
  /** Durée d'un rendez-vous, en minutes */
  dureeMin: number;
  /** Délai minimal avant le premier créneau proposé, en minutes */
  delaiMin: number;
};

export const HORAIRES_HEXORIA: Horaires = {
  jours: [1, 2, 3, 4, 5],
  plages: [[9, 12], [14, 18]],
  dureeMin: 60,
  delaiMin: 120,
};

/** Décalage (minutes) entre l'heure de Paris et UTC à un instant donné. */
function decalageParis(instant: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: FUSEAU,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  const commeUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((commeUtc - instant.getTime()) / 60000);
}

/** Instant correspondant à une date + heure de Paris. */
export function heureParis(annee: number, mois: number, jour: number, heures: number): Date {
  const h = Math.floor(heures);
  const m = Math.round((heures - h) * 60);
  const approx = new Date(Date.UTC(annee, mois - 1, jour, h, m));
  const premier = new Date(approx.getTime() - decalageParis(approx) * 60000);
  // Second passage pour les jours de changement d'heure
  return new Date(approx.getTime() - decalageParis(premier) * 60000);
}

/** Date du jour à Paris (année, mois, jour, jour de semaine 1-7). */
export function jourParis(instant: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  const semaine = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1;
  return { annee: +p.year, mois: +p.month, jour: +p.day, semaine };
}

const chevauche = (a: Intervalle, b: Intervalle) => a.debut < b.fin && b.debut < a.fin;

/**
 * Liste les créneaux libres à partir de `maintenant`, sur `nbJours` jours calendaires.
 * `occupe` = plages déjà prises dans l'agenda.
 */
export function creneauxLibres(
  maintenant: Date,
  occupe: Intervalle[],
  nbJours: number,
  horaires: Horaires = HORAIRES_HEXORIA,
  max = 6,
): Intervalle[] {
  const resultat: Intervalle[] = [];
  const auPlusTot = maintenant.getTime() + horaires.delaiMin * 60000;
  const duree = horaires.dureeMin * 60000;

  for (let i = 0; i < nbJours && resultat.length < max; i++) {
    // Midi UTC + i jours : tombe toujours sur le bon jour à Paris
    const j = jourParis(new Date(maintenant.getTime() + i * 86400000));
    if (!horaires.jours.includes(j.semaine)) continue;

    for (const [ouverture, fermeture] of horaires.plages) {
      for (let h = ouverture; h + horaires.dureeMin / 60 <= fermeture; h += horaires.dureeMin / 60) {
        const debut = heureParis(j.annee, j.mois, j.jour, h);
        if (debut.getTime() < auPlusTot) continue;
        const creneau = { debut, fin: new Date(debut.getTime() + duree) };
        if (occupe.some((o) => chevauche(o, creneau))) continue;
        resultat.push(creneau);
        if (resultat.length >= max) return resultat;
      }
    }
  }
  return resultat;
}

/** Vrai si le créneau respecte les horaires d'ouverture. */
export function dansLesHoraires(debut: Date, horaires: Horaires = HORAIRES_HEXORIA): boolean {
  const j = jourParis(debut);
  if (!horaires.jours.includes(j.semaine)) return false;
  return horaires.plages.some(([o, f]) => {
    for (let h = o; h + horaires.dureeMin / 60 <= f; h += horaires.dureeMin / 60) {
      if (heureParis(j.annee, j.mois, j.jour, h).getTime() === debut.getTime()) return true;
    }
    return false;
  });
}

/** « jeudi 4 décembre à 10 h » ou « à 10 h 30 », pour que l'IA le lise tel quel. */
export function libelle(debut: Date): string {
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, weekday: "long", day: "numeric", month: "long" }).format(debut);
  const [h, m] = new Intl.DateTimeFormat("fr-FR", { timeZone: FUSEAU, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(debut)
    .split(":")
    .map(Number);
  return `${jour} à ${h} h${m ? ` ${m}` : ""}`;
}
