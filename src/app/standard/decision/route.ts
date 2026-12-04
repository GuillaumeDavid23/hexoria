/**
 * /standard/decision?e=<id>&a=valider|refuser&s=<signature> — liens du mail envoyé à Guillaume.
 * GET affiche le rendez-vous et un bouton (les messageries ouvrent parfois les liens toutes seules :
 * rien ne change tant que le bouton n'est pas cliqué). POST applique la décision.
 */
import { libelle } from "@/lib/standard/creneaux";
import { lireRendezVous, majRendezVous, supprimerRendezVous, type RendezVous } from "@/lib/standard/google";
import { mailConfirme, mailRefuse } from "@/lib/standard/messages";
import { signatureValide, type Decision } from "@/lib/standard/outils";

export const dynamic = "force-dynamic";

const echapper = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(titre: string, corps: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${echapper(titre)} · Hexoria</title>
<style>body{font-family:system-ui,Arial,sans-serif;background:#f6f4fb;color:#1f1d2b;margin:0;padding:24px 16px}main{max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:24px;box-shadow:0 2px 12px rgba(0,0,0,.06)}h1{font-size:1.3rem;margin:0 0 16px}p{line-height:1.5}dl{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:16px 0}dt{color:#6b6880}dd{margin:0}button{font:inherit;font-weight:600;color:#fff;border:0;border-radius:10px;padding:12px 20px;cursor:pointer}.ok{background:#15803d}.non{background:#b91c1c}</style></head>
<body><main><h1>${echapper(titre)}</h1>${corps}</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex", "Cache-Control": "no-store" } },
  );
}

const fiche = (r: RendezVous) =>
  `<dl><dt>Quand</dt><dd>${echapper(libelle(r.debut))}</dd><dt>Client</dt><dd>${echapper(r.nom)}</dd><dt>Téléphone</dt><dd>${echapper(r.telephone)}</dd>${
    r.email ? `<dt>E-mail</dt><dd>${echapper(r.email)}</dd>` : ""
  }${r.commune ? `<dt>Commune</dt><dd>${echapper(r.commune)}</dd>` : ""}<dt>Besoin</dt><dd>${echapper(r.besoin)}</dd></dl>`;

async function preparer(e: string, a: string, s: string) {
  const action: Decision | null = a === "valider" || a === "refuser" ? a : null;
  if (!e || !action || !signatureValide(e, action, s)) return { erreur: page("Lien invalide", "<p>Ce lien n'est pas valable.</p>", 403) };
  const rdv = await lireRendezVous(e);
  if (!rdv) return { erreur: page("Rendez-vous introuvable", "<p>Ce rendez-vous a été annulé ou supprimé de l'agenda.</p>", 404) };
  return { action, rdv };
}

export async function GET(request: Request) {
  const u = new URL(request.url).searchParams;
  const [e, a, s] = [u.get("e") ?? "", u.get("a") ?? "", u.get("s") ?? ""];
  try {
    const p = await preparer(e, a, s);
    if (p.erreur) return p.erreur;
    const { action, rdv } = p;
    if (action === "valider" && rdv.statut === "confirme") return page("Déjà confirmé", `<p>Ce rendez-vous est déjà confirmé.</p>${fiche(rdv)}`);
    const champs = `<input type="hidden" name="e" value="${echapper(e)}"><input type="hidden" name="a" value="${action}"><input type="hidden" name="s" value="${echapper(s)}">`;
    const bouton =
      action === "valider"
        ? `<button class="ok" type="submit">Confirmer ce rendez-vous</button>`
        : `<button class="non" type="submit">Refuser et retirer de l'agenda</button>`;
    const note =
      action === "valider"
        ? rdv.email
          ? "<p>Le client recevra un mail de confirmation.</p>"
          : "<p>Le client n'a pas d'e-mail : pense à le rappeler.</p>"
        : rdv.email
          ? "<p>Le client recevra un mail lui disant que tu le rappelles pour un autre créneau.</p>"
          : "<p>Le client n'a pas d'e-mail : pense à le rappeler.</p>";
    return page(action === "valider" ? "Valider le rendez-vous" : "Refuser le rendez-vous", `${fiche(rdv)}${note}<form method="post">${champs}${bouton}</form>`);
  } catch (err) {
    console.error("[standard] décision (affichage)", err);
    return page("Agenda indisponible", "<p>Réessaie dans un instant.</p>", 502);
  }
}

export async function POST(request: Request) {
  const f = await request.formData().catch(() => null);
  const [e, a, s] = ["e", "a", "s"].map((k) => String(f?.get(k) ?? ""));
  try {
    const p = await preparer(e, a, s);
    if (p.erreur) return p.erreur;
    const { action, rdv } = p;

    if (action === "valider") {
      if (rdv.statut !== "confirme") {
        await majRendezVous({ ...rdv, statut: "confirme" });
        if (rdv.email) await mailConfirme(rdv);
      }
      return page("Rendez-vous confirmé", `${fiche(rdv)}<p>C'est noté dans ton agenda${rdv.email ? ", et le client a reçu sa confirmation" : ""}.</p>`);
    }

    await supprimerRendezVous(rdv.id);
    if (rdv.email) await mailRefuse(rdv);
    return page("Rendez-vous refusé", `${fiche(rdv)}<p>Retiré de ton agenda. Pense à rappeler ${echapper(rdv.nom)} au ${echapper(rdv.telephone)}.</p>`);
  } catch (err) {
    console.error("[standard] décision", err);
    return page("Agenda indisponible", "<p>Rien n'a changé. Réessaie dans un instant.</p>", 502);
  }
}
