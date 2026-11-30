// Why « Solder » / « Rouvrir » was refused on Clients › Commandes, in the
// user's words (LIVA #1399).
//
// The screen used to answer every failure of PUT /commandes-trm/:id/etat with
// one sentence — « une commande ETM ne se solde qu'une fois tous ses OF
// terminés et tous ses rouleaux expédiés ». On 2026-11-26 Ets Malterre deleted
// its sous-traitant order, the mirror went with it, and TRM clicked « Solder »
// 17 seconds later on a card that was still on screen: the API answered 404
// and the screen talked about OF and rouleaux. Three refusals, three messages.

export type EtatError =
  /** 404 — the order no longer exists (deleted, on a mirror by ETM). */
  | { kind: 'gone' }
  /** 409 commande_non_terminee — the mirror rule, with what still blocks. */
  | { kind: 'not_finished'; blockers: string[] }
  /** Anything else: network, 500, session lost. */
  | { kind: 'other' }

/** What still prevents a mirror from being soldée, as short French labels. */
export function clotureBlockerLabels(ofOuverts: number, rouleauxNonExpedies: number): string[] {
  const out: string[] = []
  const of = Number(ofOuverts) || 0
  const r = Number(rouleauxNonExpedies) || 0
  if (of > 0) out.push(`${of} OF non terminé${of > 1 ? 's' : ''}`)
  if (r > 0) out.push(`${r} rouleau${r > 1 ? 'x' : ''} non expédié${r > 1 ? 's' : ''}`)
  return out
}

/** True when an `apiFetch` failure says the commande does not exist. */
export function isCommandeGone(err: unknown): boolean {
  return (err as { status?: number } | null | undefined)?.status === 404
}

export function readEtatError(err: unknown): EtatError {
  const e = err as { status?: number; body?: { error?: string; of_ouverts?: number; rouleaux_non_expedies?: number } } | null | undefined
  if (isCommandeGone(e)) return { kind: 'gone' }
  if (e?.status === 409 && e.body?.error === 'commande_non_terminee') {
    return { kind: 'not_finished', blockers: clotureBlockerLabels(e.body.of_ouverts ?? 0, e.body.rouleaux_non_expedies ?? 0) }
  }
  return { kind: 'other' }
}

/** The sentence shown when an order the user was looking at has been deleted.
 *  A mirror can only be deleted from ETM (TRM's own delete refuses it), so
 *  the sentence names who did it. */
export function goneMessage(numero: number | null, isMirror: boolean): string {
  const quoi = numero !== null ? `La commande n° ${numero}` : 'Cette commande'
  return isMirror
    ? `${quoi} n'existe plus : Ets Malterre l'a supprimée de son côté. Il n'y a rien à solder.`
    : `${quoi} n'existe plus : elle a été supprimée.`
}

/** The sentence for a refusal that is not a deletion. */
export function etatErrorMessage(e: Exclude<EtatError, { kind: 'gone' }>): string {
  if (e.kind === 'not_finished') {
    return e.blockers.length > 0
      ? `Solder impossible : ${e.blockers.join(' · ')}.`
      : 'Solder impossible : tous les OF de la commande doivent être terminés et tous ses rouleaux expédiés.'
  }
  return "Le changement d'état n'a pas pu être enregistré. Réessayez dans un instant."
}
