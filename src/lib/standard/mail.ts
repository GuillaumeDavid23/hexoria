/**
 * Envoi des mails du standard IA via l'API transactionnelle Brevo (sans dépendance).
 *
 * Variables d'environnement (exécution) :
 *   BREVO_API_KEY         clé API Brevo (Paramètres > Clés API)
 *   MAIL_FROM             expéditeur vérifié dans Brevo (ex. contact@hexoria.fr)
 *   MAIL_FROM_NAME        (facultatif) nom affiché, « Hexoria » par défaut
 *   STANDARD_MAIL_NOTIF   adresse de Guillaume qui reçoit les demandes à valider
 *
 * Un mail qui ne part pas ne doit jamais faire échouer la prise de rendez-vous :
 * les erreurs sont journalisées et avalées.
 */

export const mailConfigure = () => Boolean(process.env.BREVO_API_KEY && process.env.MAIL_FROM);

export const adresseNotification = () => process.env.STANDARD_MAIL_NOTIF?.trim() || process.env.MAIL_FROM?.trim() || "";

const echapper = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type Mail = {
  a: string;
  sujet: string;
  /** Paragraphes de texte simple (échappés) */
  lignes: string[];
  /** Boutons facultatifs */
  boutons?: { texte: string; url: string; couleur?: string }[];
};

function html(m: Mail) {
  const paragraphes = m.lignes.map((l) => `<p style="margin:0 0 12px">${echapper(l).replace(/\n/g, "<br>")}</p>`).join("");
  const boutons = (m.boutons ?? [])
    .map(
      (b) =>
        `<a href="${echapper(b.url)}" style="display:inline-block;margin:8px 8px 0 0;padding:12px 20px;border-radius:8px;background:${b.couleur ?? "#5b21b6"};color:#fff;text-decoration:none;font-weight:600">${echapper(b.texte)}</a>`,
    )
    .join("");
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f1d2b;max-width:560px;margin:0 auto;padding:16px">${paragraphes}${boutons ? `<p>${boutons}</p>` : ""}<p style="margin-top:24px;color:#6b6880;font-size:13px">Hexoria · Boufflers · 03 22 29 00 38 · hexoria.fr</p></body></html>`;
}

function texte(m: Mail) {
  return [...m.lignes, ...(m.boutons ?? []).map((b) => `${b.texte} : ${b.url}`), "", "Hexoria · Boufflers · 03 22 29 00 38 · hexoria.fr"].join("\n\n");
}

/** Envoie un mail ; renvoie false (sans lever d'erreur) s'il n'a pas pu partir. */
export async function envoyerMail(m: Mail): Promise<boolean> {
  if (!m.a) return false;
  if (!mailConfigure()) {
    console.warn("[standard] mail non configuré (BREVO_API_KEY / MAIL_FROM), mail ignoré :", m.sujet);
    return false;
  }
  try {
    const rep = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": process.env.BREVO_API_KEY!, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { email: process.env.MAIL_FROM, name: process.env.MAIL_FROM_NAME || "Hexoria" },
        to: [{ email: m.a }],
        replyTo: { email: process.env.MAIL_FROM },
        subject: m.sujet,
        htmlContent: html(m),
        textContent: texte(m),
      }),
    });
    if (!rep.ok) {
      console.error("[standard] Brevo a refusé le mail", rep.status, await rep.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (e) {
    console.error("[standard] envoi du mail impossible", e);
    return false;
  }
}
