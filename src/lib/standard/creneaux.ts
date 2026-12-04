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

/** Dimanche de Pâques (algorithme de Meeus), en [mois, jour]. */
function paques(annee: number): [number, number] {
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return [Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1];
}

/** Vrai si la date est un jour férié en France métropolitaine. */
export function estFerie(annee: number, mois: number, jour: number): boolean {
  const cle = `${mois}-${jour}`;
  if (["1-1", "5-1", "5-8", "7-14", "8-15", "11-1", "11-11", "12-25"].includes(cle)) return true;
  const [pm, pj] = paques(annee);
  const base = Date.UTC(annee, pm - 1, pj);
  // Lundi de Pâques (+1), Ascension (+39), lundi de Pentecôte (+50)
  return [1, 39, 50].some((n) => {
    const d = new Date(base + n * 86400000);
    return d.getUTCMonth() + 1 === mois && d.getUTCDate() === jour;
  });
}

const chevauche = (a: Intervalle, b: Intervalle) => a.debut < b.fin && b.debut < a.fin;

export type Moment = "matin" | "apres-midi";

export type OptionsRecherche = {
  /** Premier jour à regarder (instant quelconque de ce jour) ; par défaut maintenant */
  depuis?: Date;
  /** Ne garder que le matin (avant 12 h) ou l'après-midi */
  moment?: Moment;
  /** Nombre maximal de créneaux renvoyés */
  max?: number;
  /** Nombre maximal de créneaux par jour, pour proposer plusieurs jours */
  parJour?: number;
};

/**
 * Liste les créneaux libres sur `nbJours` jours calendaires à partir de `options.depuis`
 * (jamais avant `maintenant` + délai minimal). `occupe` = plages déjà prises dans l'agenda.
 */
export function creneauxLibres(
  maintenant: Date,
  occupe: Intervalle[],
  nbJours: number,
  horaires: Horaires = HORAIRES_HEXORIA,
  options: OptionsRecherche = {},
): Intervalle[] {
  const { max = 6, parJour = 2, moment } = options;
  const depuis = options.depuis && options.depuis > maintenant ? options.depuis : maintenant;
  const resultat: Intervalle[] = [];
  const auPlusTot = maintenant.getTime() + horaires.delaiMin * 60000;
  const duree = horaires.dureeMin * 60000;

  for (let i = 0; i < nbJours && resultat.length < max; i++) {
    const j = jourParis(new Date(depuis.getTime() + i * 86400000));
    if (!horaires.jours.includes(j.semaine) || estFerie(j.annee, j.mois, j.jour)) continue;
    let ceJour = 0;

    for (const [ouverture, fermeture] of horaires.plages) {
      for (let h = ouverture; h + horaires.dureeMin / 60 <= fermeture && ceJour < parJour; h += horaires.dureeMin / 60) {
        if (moment === "matin" && h >= 12) continue;
        if (moment === "apres-midi" && h < 12) continue;
        const debut = heureParis(j.annee, j.mois, j.jour, h);
        if (debut.getTime() < auPlusTot) continue;
        const creneau = { debut, fin: new Date(debut.getTime() + duree) };
        if (occupe.some((o) => chevauche(o, creneau))) continue;
        resultat.push(creneau);
        ceJour++;
        if (resultat.length >= max) return resultat;
      }
    }
  }
  return resultat;
}

/** « 2026-12-08 » → instant de 0 h ce jour-là à Paris ; null si invalide. */
export function dateDuJour(texte: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texte.trim());
  if (!m) return null;
  const d = heureParis(+m[1], +m[2], +m[3], 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Vrai si le créneau respecte les horaires d'ouverture. */
export function dansLesHoraires(debut: Date, horaires: Horaires = HORAIRES_HEXORIA): boolean {
  const j = jourParis(debut);
  if (!horaires.jours.includes(j.semaine) || estFerie(j.annee, j.mois, j.jour)) return false;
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
