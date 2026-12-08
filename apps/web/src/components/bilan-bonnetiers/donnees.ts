// Production › Bilan bonnetiers: the API's shapes, the reads, the periods.
// The rules of every figure live in the MPS API (ETM apps/api
// lib/bilan-bonnetiers-trm.ts); this file only fetches and lays out.
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { apiFetch } from '@/lib/api'

// ── The API's answer (mirror of ETM apps/api lib/bilan-bonnetiers-trm*.ts) ──

export const TACHES = ['fins', 'nettoyages', 'defauts', 'visitages'] as const
export type Tache = (typeof TACHES)[number]

export const INDICATEURS = ['travail', 'fins', 'nettoyages', 'defauts', 'visitages', 'pauses', 'ponctualite', 'pieces_laissees'] as const
export type Indicateur = (typeof INDICATEURS)[number]
export type Indicateurs = Record<Indicateur, number | null>

export const LIBELLES: Record<Indicateur, string> = {
  travail: 'Part du travail',
  fins: 'Fins de pièce',
  nettoyages: 'Nettoyages',
  defauts: 'Défauts notés',
  visitages: 'Pièces visitées',
  pauses: 'Pauses de 20 min',
  ponctualite: 'Jours à l’heure',
  pieces_laissees: 'Postes à 5 pièces laissées ou plus',
}

/** The words of the indicator switch. */
export const COURTS: Record<Indicateur, string> = {
  travail: 'Travail',
  fins: 'Fins',
  nettoyages: 'Nettoyages',
  defauts: 'Défauts',
  visitages: 'Visites',
  pauses: 'Pauses',
  ponctualite: 'À l’heure',
  pieces_laissees: 'Pièces laissées',
}

/** The indicators that take an objective (the API's AVEC_OBJECTIF, Vincent
 *  2026-12-08). The others are read against 100 %: a task share's is his part,
 *  punctuality's is every day on time. */
export const AVEC_OBJECTIF = ['pauses'] as const satisfies readonly Indicateur[]
export const avecObjectif = (i: Indicateur) => (AVEC_OBJECTIF as readonly Indicateur[]).includes(i)

/** The indicators read the other way: lower is better (the API's plusBasMieux). */
export const plusBasMieux = (i: Indicateur) => i === 'pieces_laissees'
/** A team view, not his alone (two who leave together share a poste): out of
 *  a bonnetier's own view and his PDF (Vincent 2026-12-08). */
export const horsBilanIndividuel = (i: Indicateur) => i === 'pieces_laissees'

/** What each indicator measures, for the « i » and the rows. */
export const AIDES: Record<Indicateur, string> = {
  travail:
    'La part des tâches de l’atelier qu’il a prise. 100 % = sa part, au prorata des bonnetiers pointés au moment de chaque tâche (pauses déduites). Les tâches n’ont pas le même poids : une fin de pièce ou une visite pèse 5, un nettoyage 3, un défaut noté 1.',
  fins: 'Fins de pièce faites, sur celles qui lui revenaient au prorata des bonnetiers pointés. 100 % = sa part.',
  nettoyages: 'Nettoyages faits, sur ceux qui lui revenaient au prorata des bonnetiers pointés. 100 % = sa part.',
  defauts: 'Défauts notés au métier, sur ceux qui lui revenaient au prorata des bonnetiers pointés. 100 % = sa part.',
  visitages:
    'Pièces visitées ou pesées, sur celles qui lui revenaient au prorata des bonnetiers pointés. Olivier et les régleurs font la plupart des visites : elles ne comptent pour personne.',
  pauses:
    'Les jours où sa pause est restée à 20 min ou moins. Seules comptent les pauses pointées au bouton Pause : une sortie entre deux pointages (un arrangement) n’est pas une pause, et un jour sans pause pointée sort des chiffres.',
  ponctualite: 'Pas plus de 5 min de retard à l’arrivée, pas de départ plus de 5 min avant la fin du poste.',
  pieces_laissees:
    'Une tendance, à prendre avec des pincettes : un recoupement de la pointeuse et des pièces, pas une mesure exacte. La part de ses postes qui ont laissé 5 pièces ou plus à visiter : pièces finies pendant le poste, hors ses 30 dernières minutes, pas encore visitées quand il pointe sa sortie (un poste en laisse 3 en temps normal). Moins, c’est mieux. Deux bonnetiers qui partent ensemble ont le même poste, il compte pour les deux ; celui qui part avant son binôme peut se voir compter une pièce que l’autre a visitée ensuite. À lire avec l’onglet Visites : qui visite plus laisse moins.',
}

export const LIBELLES_TACHE: Record<Tache, string> = {
  fins: 'Fins de pièce',
  nettoyages: 'Nettoyages',
  defauts: 'Défauts notés',
  visitages: 'Pièces visitées',
}

/** Minutes of a task in the overall part (the API's POIDS_MIN). */
export const POIDS_MIN: Record<Tache, number> = { fins: 5, nettoyages: 3, defauts: 1, visitages: 5 }

export interface PartTache { fait: number; du: number; part: number | null }

export interface BilanBonnetier {
  id: number
  prenom: string
  nom: string
  jours: number
  presenceMin: number
  taches: Record<Tache, PartTache>
  travail: { faitMin: number; duMin: number; part: number | null }
  /** Pause button only; `tranches` = under 18, 18-20, 21-22, over 22 min. */
  pauses: { jours: number; auDela: number; moyenneMin: number | null; soldeMin: number; sansPause: number; tranches: [number, number, number, number] }
  ponctualite: { joursJuges: number; aLHeure: number; retards: number; retardMin: number; avances: number; departsAnticipes: number; horsPlanning: number }
  /** `charges`: postes that left 5 pieces or more; `pieces`: left in all. */
  piecesLaissees: { postes: number; charges: number; pieces: number }
  indicateurs: Indicateurs
  /** Web only: set on a day-hours salarié shown in the « À l'heure » tab (« 9 h – 18 h »). */
  horaire?: string
}

/** A day-hours salarié (Nicolas, Mickaël, Olivier), on punctuality only. */
export interface JourneeBilan {
  id: number
  prenom: string
  nom: string
  horaire: string
  ponctualite: BilanBonnetier['ponctualite']
  aLHeure: number | null
}

export interface MoisBilan {
  mois: string; du: string; au: string
  bonnetiers: { id: number; indicateurs: Indicateurs; pauseMin: number | null }[]
  journee: { id: number; ponctualite: number | null }[]
}

export interface ReponseBilan {
  du: string
  au: string
  bonnetiers: BilanBonnetier[]
  horsBilan: Record<Tache, number>
  total: Record<Tache, number>
  mois: MoisBilan[]
  journee: JourneeBilan[]
  objectifs: Indicateurs
}

const SANS_INDICATEUR = Object.fromEntries(INDICATEURS.map((i) => [i, null])) as Indicateurs

/**
 * The « À l'heure » tab's people: the bonnetiers, then the day-hours staff
 * shaped as bilan lines (punctuality only, every other figure empty), in the
 * team and in each month (Vincent 2026-12-08). Every other tab reads `data`.
 */
export function avecJournee(data: ReponseBilan): ReponseBilan {
  const vide = { fait: 0, du: 0, part: null }
  const lignes: BilanBonnetier[] = data.journee.map((j) => ({
    id: j.id, prenom: j.prenom, nom: j.nom, horaire: j.horaire,
    jours: 0, presenceMin: 0,
    taches: { fins: vide, nettoyages: vide, defauts: vide, visitages: vide },
    travail: { faitMin: 0, duMin: 0, part: null },
    pauses: { jours: 0, auDela: 0, moyenneMin: null, soldeMin: 0, sansPause: 0, tranches: [0, 0, 0, 0] },
    ponctualite: j.ponctualite,
    piecesLaissees: { postes: 0, charges: 0, pieces: 0 },
    indicateurs: { ...SANS_INDICATEUR, ponctualite: j.aLHeure },
  }))
  return {
    ...data,
    bonnetiers: [...data.bonnetiers, ...lignes],
    mois: data.mois.map((m) => ({
      ...m,
      bonnetiers: [...m.bonnetiers, ...m.journee.map((x) => ({ id: x.id, indicateurs: { ...SANS_INDICATEUR, ponctualite: x.ponctualite }, pauseMin: null }))],
    })),
  }
}

export interface Reglages {
  objectifs: Indicateurs
  historique: { indicateur: Indicateur; valeur: number | null; depuis: string }[]
  bonnetiers: { id: number; prenom: string; nom: string; suivi: boolean }[]
}

export const BASE = '/bilan-bonnetiers-trm'

export function useBilan(du: string, au: string, actif: boolean) {
  return useQuery({
    queryKey: ['bilan-bonnetiers-trm', du, au],
    queryFn: () => apiFetch<ReponseBilan>(`${BASE}?du=${du}&au=${au}`),
    enabled: actif,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  })
}

export function useReglages(actif: boolean) {
  return useQuery({
    queryKey: ['bilan-bonnetiers-trm', 'reglages'],
    queryFn: () => apiFetch<Reglages>(`${BASE}/reglages`),
    enabled: actif,
  })
}

// ── Periods ──────────────────────────────────────────────

export interface Plage { du: string; au: string }

export const PREREGLAGES = [
  { cle: 'semestre', libelle: 'Semestre en cours' },
  { cle: 'semestre-precedent', libelle: 'Semestre précédent' },
  { cle: '3-mois', libelle: '3 derniers mois' },
  { cle: 'mois', libelle: 'Ce mois-ci' },
  { cle: 'mois-precedent', libelle: 'Le mois dernier' },
  { cle: '12-mois', libelle: '12 derniers mois' },
] as const
export type Prereglage = (typeof PREREGLAGES)[number]['cle']

const iso = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.toISOString().slice(0, 10)
}
const plusJours = (j: string, n: number) => iso(+j.slice(0, 4), +j.slice(5, 7), +j.slice(8, 10) + n)

/** The Prime's semesters (prime-trm datesSemestre): 15 June → 14 December, 15 December → 14 June. */
export function semestreDe(jour: string): Plage {
  const y = +jour.slice(0, 4)
  const juin = iso(y, 6, 15), dec = iso(y, 12, 15)
  if (jour < juin) return { du: iso(y - 1, 12, 15), au: plusJours(juin, -1) }
  if (jour >= dec) return { du: dec, au: plusJours(iso(y + 1, 6, 15), -1) }
  return { du: juin, au: plusJours(dec, -1) }
}

/** A preset's days; the end never after today. */
export function plageDe(p: Prereglage, aujourdhui: string): Plage {
  const y = +aujourdhui.slice(0, 4), m = +aujourdhui.slice(5, 7)
  const borne = (x: Plage): Plage => ({ du: x.du, au: x.au > aujourdhui ? aujourdhui : x.au })
  switch (p) {
    case 'semestre':
      return borne(semestreDe(aujourdhui))
    case 'semestre-precedent':
      return semestreDe(plusJours(semestreDe(aujourdhui).du, -1))
    case '3-mois':
      return { du: iso(y, m - 3, +aujourdhui.slice(8, 10) + 1), au: aujourdhui }
    case 'mois':
      return { du: iso(y, m, 1), au: aujourdhui }
    case 'mois-precedent':
      return { du: iso(y, m - 1, 1), au: iso(y, m, 0) }
    case '12-mois':
      return { du: iso(y - 1, m, +aujourdhui.slice(8, 10) + 1), au: aujourdhui }
  }
}

export function aujourdhuiParis(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(now)
}

export const estJour = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** What the URL says: a preset (the semester by default) or two dates. */
export function choixDe(get: (cle: string) => string | null, aujourdhui: string): { prereglage: Prereglage | null; plage: Plage } {
  const du = get('du'), au = get('au')
  if (estJour(du) && estJour(au) && du <= au) return { prereglage: null, plage: { du, au: au > aujourdhui ? aujourdhui : au } }
  const p = PREREGLAGES.find((x) => x.cle === get('p'))?.cle ?? 'semestre'
  return { prereglage: p, plage: plageDe(p, aujourdhui) }
}

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
export const moisCourt = (m: string) => MOIS[+m.slice(5, 7) - 1]
export const moisLong = (m: string) => `${MOIS_LONGS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`
export const dateFr = (j: string) => `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}`

// ── Figures ──────────────────────────────────────────────

/** The team's average of an indicator, over the bonnetiers who have one. */
export function moyenne(valeurs: readonly (number | null)[]): number | null {
  const v = valeurs.filter((x): x is number => x !== null)
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
}

/** A pause in minutes, to one decimal: 20,3 min. */
export const fmtMin = (v: number | null) => (v === null ? '—' : `${String(v).replace('.', ',')} min`)

/** A signed balance of minutes: +0 h 56, −4 h 48, 0 h 00. */
export const solde = (min: number) => `${min > 0 ? '+' : min < 0 ? '−' : ''}${heures(Math.abs(min))}`

export const heures = (min: number) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`

/** The counts behind an indicator's percentage, in words. */
export function detailDe(b: BilanBonnetier, i: Indicateur): string {
  switch (i) {
    case 'travail':
      return TACHES.map((t) => `${COURTS[t]} ${b.taches[t].part === null ? '—' : Math.round(b.taches[t].part!)} %`).join(' · ')
    case 'pauses':
      return `moy. ${fmtMin(b.pauses.moyenneMin)} · ${b.pauses.jours - b.pauses.auDela} j. sur ${b.pauses.jours}`
    case 'ponctualite':
      return `${b.ponctualite.aLHeure} jours sur ${b.ponctualite.joursJuges} jugés`
    case 'pieces_laissees':
      return `${b.piecesLaissees.charges} postes sur ${b.piecesLaissees.postes}`
    default:
      return `${b.taches[i].fait} pour ${String(b.taches[i].du).replace('.', ',')} dues`
  }
}

/** A bonnetier's name as the charts write it: the first name, the initial of
 *  the family name when two share a first name. */
export function nomsCourts(b: readonly { id: number; prenom: string; nom: string }[]): Map<number, string> {
  const prenoms = new Map<string, number>()
  for (const x of b) prenoms.set(x.prenom, (prenoms.get(x.prenom) ?? 0) + 1)
  return new Map(b.map((x) => [x.id, (prenoms.get(x.prenom) ?? 0) > 1 && x.nom ? `${x.prenom} ${x.nom[0]}.` : x.prenom || x.nom]))
}
