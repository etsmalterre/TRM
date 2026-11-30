import { describe, expect, it } from 'vitest'
import { clotureBlockerLabels, etatErrorMessage, goneMessage, isCommandeGone, readEtatError } from './commande-etat-error'

/** The shape `apiFetch` throws. */
function apiError(status: number, body?: unknown) {
  return Object.assign(new Error(`API ${status}`), { status, body })
}

describe('readEtatError', () => {
  it('a 404 is a deleted order, never the OF / rouleaux rule (LIVA #1399)', () => {
    const e = readEtatError(apiError(404, { error: 'Commande not found' }))
    expect(e).toEqual({ kind: 'gone' })
    expect(isCommandeGone(apiError(404))).toBe(true)
  })

  it('a 409 commande_non_terminee carries what still blocks', () => {
    const e = readEtatError(apiError(409, { error: 'commande_non_terminee', of_ouverts: 1, rouleaux_non_expedies: 30 }))
    expect(e).toEqual({ kind: 'not_finished', blockers: ['1 OF non terminé', '30 rouleaux non expédiés'] })
  })

  it('anything else is neither', () => {
    expect(readEtatError(apiError(500))).toEqual({ kind: 'other' })
    expect(readEtatError(apiError(409, { error: 'commande_miroir_etm' }))).toEqual({ kind: 'other' })
    expect(readEtatError(new TypeError('Failed to fetch'))).toEqual({ kind: 'other' })
    expect(readEtatError(undefined)).toEqual({ kind: 'other' })
    expect(isCommandeGone(apiError(409))).toBe(false)
  })
})

describe('messages', () => {
  it('names who deleted a mirror, and says there is nothing left to solder', () => {
    expect(goneMessage(2942, true)).toBe("La commande n° 2942 n'existe plus : Ets Malterre l'a supprimée de son côté. Il n'y a rien à solder.")
    expect(goneMessage(2926, false)).toBe("La commande n° 2926 n'existe plus : elle a été supprimée.")
    expect(goneMessage(null, false)).toBe("Cette commande n'existe plus : elle a été supprimée.")
  })

  it('a refusal on the mirror rule prints its counters', () => {
    expect(etatErrorMessage({ kind: 'not_finished', blockers: ['2 OF non terminés'] })).toBe('Solder impossible : 2 OF non terminés.')
    expect(etatErrorMessage({ kind: 'not_finished', blockers: [] })).toMatch(/^Solder impossible : tous les OF/)
  })

  it('an unknown failure never blames OF or rouleaux', () => {
    expect(etatErrorMessage({ kind: 'other' })).not.toMatch(/OF|rouleau/)
  })
})

describe('clotureBlockerLabels', () => {
  it('pluralises and skips what does not block', () => {
    expect(clotureBlockerLabels(0, 0)).toEqual([])
    expect(clotureBlockerLabels(2, 1)).toEqual(['2 OF non terminés', '1 rouleau non expédié'])
    expect(clotureBlockerLabels(0, 3)).toEqual(['3 rouleaux non expédiés'])
  })
})
