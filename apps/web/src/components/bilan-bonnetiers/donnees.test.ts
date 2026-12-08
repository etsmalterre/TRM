import { describe, expect, it } from 'vitest'
import { choixDe, moyenne, nomsCourts, plageDe, semestreDe } from './donnees'

describe('semestreDe', () => {
  it('follows the Prime: 15 June → 14 December, 15 December → 14 June', () => {
    expect(semestreDe('2026-12-08')).toEqual({ du: '2026-06-15', au: '2026-12-14' })
    expect(semestreDe('2026-12-15')).toEqual({ du: '2026-12-15', au: '2027-06-14' })
    expect(semestreDe('2026-03-01')).toEqual({ du: '2025-12-15', au: '2026-06-14' })
  })
})

describe('plageDe', () => {
  const aujourdhui = '2026-12-08'
  it('never ends after today', () => {
    expect(plageDe('semestre', aujourdhui)).toEqual({ du: '2026-06-15', au: '2026-12-08' })
  })
  it('the previous semester, the months', () => {
    expect(plageDe('semestre-precedent', aujourdhui)).toEqual({ du: '2025-12-15', au: '2026-06-14' })
    expect(plageDe('mois', aujourdhui)).toEqual({ du: '2026-12-01', au: '2026-12-08' })
    expect(plageDe('mois-precedent', aujourdhui)).toEqual({ du: '2026-11-01', au: '2026-11-30' })
    expect(plageDe('3-mois', aujourdhui)).toEqual({ du: '2026-09-09', au: '2026-12-08' })
    expect(plageDe('mois-precedent', '2027-01-10')).toEqual({ du: '2026-12-01', au: '2026-12-31' })
  })
})

describe('choixDe', () => {
  it('two dates win over a preset; nothing = the semester', () => {
    const url = (o: Record<string, string>) => (k: string) => o[k] ?? null
    expect(choixDe(url({ du: '2026-10-01', au: '2026-10-31', p: 'mois' }), '2026-12-08')).toEqual({
      prereglage: null, plage: { du: '2026-10-01', au: '2026-10-31' },
    })
    expect(choixDe(url({}), '2026-12-08').prereglage).toBe('semestre')
  })
})

describe('figures', () => {
  it('moyenne skips the bonnetiers without a value', () => {
    expect(moyenne([100, null, 80])).toBe(90)
    expect(moyenne([null])).toBeNull()
  })
  it('nomsCourts adds the initial only when two share a first name', () => {
    const n = nomsCourts([{ id: 1, prenom: 'Marie', nom: 'Boursier' }, { id: 2, prenom: 'Marie', nom: 'Dupont' }, { id: 3, prenom: 'Anaïs', nom: 'Lagache' }])
    expect([n.get(1), n.get(2), n.get(3)]).toEqual(['Marie B.', 'Marie D.', 'Anaïs'])
  })
})
