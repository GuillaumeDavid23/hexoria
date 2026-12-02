import { timingSafeEqual } from "node:crypto";

/**
 * Les routes du standard ne sont appelées que par l'agent ElevenLabs,
 * qui envoie l'en-tête x-standard-secret (STANDARD_SECRET côté serveur).
 * Retourne une réponse d'erreur, ou null si l'appel est autorisé.
 */
export function refuserSiNonAutorise(request: Request): Response | null {
  const attendu = process.env.STANDARD_SECRET;
  if (!attendu) return Response.json({ erreur: "Standard non configuré" }, { status: 503 });
  const recu = request.headers.get("x-standard-secret") ?? "";
  const a = Buffer.from(attendu);
  const b = Buffer.from(recu);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ erreur: "Non autorisé" }, { status: 401 });
  return null;
}
