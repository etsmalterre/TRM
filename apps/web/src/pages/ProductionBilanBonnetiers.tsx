// Production › Bilan bonnetiers (Vincent 2026-12-08): measures, not reproaches.
// First every bonnetier side by side, to see where each one stands before
// objectives are set; then one bonnetier against the objectives, printed for
// the individual interview.
//
// Layout: the Console's « Charge opérationnelle » dashboard (admin-malterre,
// the model Vincent asked for): ONE sticky bar scopes everything (the view, the
// period, the objectives, the print), then soft cards on the page's muted
// ground, in rows. A click goes down: a bonnetier's bar, slice or row opens
// his view, a month of a curve becomes the period. The charts are the
// Console's own (components/bilan-bonnetiers/graphiques.tsx, a mirror).
//
// No red, no amber (the Malterre colour rule): nothing here is an action due
// now. A bar is blue, the objective a dark tick, 100 % a grey one.
//
// Figures: MPS API /api/bilan-bonnetiers-trm (ETM apps/api
// lib/bilan-bonnetiers-trm.ts), behind `view_bilan_bonnetiers`.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarRange, Loader2, Lock, Printer, Target, User, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PopoverSelect } from '@/components/ui/popover-select'
import { useHasPermission } from '@/contexts/PermissionsContext'
import { API_URL } from '@/lib/api'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  AIDES, COURTS, INDICATEURS, LIBELLES, LIBELLES_TACHE, PREREGLAGES, TACHES,
  aujourdhuiParis, avecJournee, avecObjectif, choixDe, estCompte, fmtPieces, dateFr, detailDe, estJour, fmtMin, heures, moisCourt, solde, moisLong, moyenne, nomsCourts, useBilan,
  type BilanBonnetier, type Indicateur, type Plage, type Prereglage, type ReponseBilan,
} from '@/components/bilan-bonnetiers/donnees'
import {
  BarresClassees, CarteGraphique, Courbes, GRIS, HAUTEUR_MIN, HauteurGraphiques, PALETTE, PALETTE_CATEGORIES, Widget,
  type Axe, type Serie,
} from '@/components/bilan-bonnetiers/graphiques'
import { ReglagesDialog } from '@/components/bilan-bonnetiers/ReglagesDialog'

// The team view fits one screen (Vincent 2026-12-08): bar, section line,
// the ranking row and the curves card around the chart take ~660 px.
const HORS_GRAPHIQUE = 660
const HAUTEUR_MAX = 520

function useHauteurGraphiques(): number {
  const pour = () => Math.min(HAUTEUR_MAX, Math.max(HAUTEUR_MIN, window.innerHeight - HORS_GRAPHIQUE))
  const [h, setH] = useState(pour)
  useEffect(() => {
    const suivre = () => setH(pour())
    window.addEventListener('resize', suivre)
    return () => window.removeEventListener('resize', suivre)
  }, [])
  return h
}

/** The task indicators are a share of the work: 100 = his part, and above. */
const estPart = (i: Indicateur) => i === 'travail' || (TACHES as readonly string[]).includes(i)
const fmtPct = (v: number | null) => (v === null ? '—' : `${fmtNum(v)} %`)
/** A percentage, or the pieces left per poste. */
const fmtVal = (i: Indicateur, v: number | null) => (estCompte(i) ? fmtPieces(v) : fmtPct(v))
/** The pieces-left bar's scale: at least 5 pieces, else the highest. */
const maxCompte = (v: (number | null)[]) => Math.max(5, ...v.filter((x): x is number => x !== null).map(Math.ceil))

export function ProductionBilanBonnetiers() {
  const peutVoir = useHasPermission('view_bilan_bonnetiers')
  const [params, setParams] = useSearchParams()
  const aujourdhui = useMemo(() => aujourdhuiParis(), [])
  const choix = choixDe((k) => params.get(k), aujourdhui)
  const { du, au } = choix.plage
  const { data, isLoading, isError, isPlaceholderData } = useBilan(du, au, peutVoir)
  const hauteur = useHauteurGraphiques()
  const [reglages, setReglages] = useState(false)

  const changer = (f: (p: URLSearchParams) => void) => setParams((avant) => {
    const p = new URLSearchParams(avant)
    f(p)
    return p
  }, { replace: true })
  const indicateur: Indicateur = INDICATEURS.find((i) => i === params.get('ind')) ?? 'travail'
  const idChoisi = Number(params.get('b')) || 0
  const choisi = data?.bonnetiers.find((b) => b.id === idChoisi) ?? null
  const voir = (id: number | null) => changer((p) => (id ? p.set('b', String(id)) : p.delete('b')))
  const periode = (plage: Plage) => changer((p) => { p.set('du', plage.du); p.set('au', plage.au); p.delete('p') })

  if (!peutVoir) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Lock className="h-12 w-12 opacity-30" />
        <p className="text-sm font-medium">Accès restreint</p>
        <p className="text-xs max-w-sm text-center">Ce tableau de bord nomme les bonnetiers et leurs chiffres. Il est réservé à la direction.</p>
      </div>
    )
  }

  const imprimer = () => window.open(`${API_URL}/bilan-bonnetiers-trm/pdf?du=${du}&au=${au}${choisi ? `&b=${choisi.id}` : ''}`, '_blank')

  return (
    <div className="animate-fade-in -m-4 lg:-m-6 flex-1 min-h-0 overflow-auto bg-muted/70 scrollbar-transparent">
      <Barre
        bonnetiers={data?.bonnetiers ?? []} choisi={choisi} onVoir={voir}
        prereglage={choix.prereglage} plage={choix.plage} aujourdhui={aujourdhui}
        onPrereglage={(cle) => changer((p) => { p.set('p', cle); p.delete('du'); p.delete('au') })}
        onDates={periode}
        onObjectifs={() => setReglages(true)}
        onImprimer={imprimer} peutImprimer={!!data?.bonnetiers.length}
      />
      <div className="p-4 lg:p-6">
        <HauteurGraphiques value={hauteur}>
          {isLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-accent" /></div>
          ) : isError || !data ? (
            <p className="text-sm text-muted-foreground px-1 py-6">Le bilan n’a pas pu être chargé. Vérifiez que l’API est accessible.</p>
          ) : !data.bonnetiers.length ? (
            <p className="text-sm text-muted-foreground px-1 py-6">Aucun bonnetier n’a pointé sur cette période.</p>
          ) : (
            <section className={cn('transition-opacity', isPlaceholderData && 'opacity-50')}>
              <LigneSection
                indicateur={indicateur} onIndicateur={(i) => changer((p) => (i === 'travail' ? p.delete('ind') : p.set('ind', i)))}
                data={data} choisi={choisi} onRetour={() => voir(null)}
              />
              {choisi
                ? <VueBonnetier data={data} b={choisi} indicateur={indicateur} onIndicateur={(i) => changer((p) => p.set('ind', i))} onPeriode={periode} />
                : <VueEquipe
                    data={indicateur === 'ponctualite' ? avecJournee(data) : data} indicateur={indicateur} onPeriode={periode}
                    // A day-hours salarié has no bilan of his own: his row opens nothing.
                    onVoir={(id) => { if (data.bonnetiers.some((b) => b.id === id)) voir(id) }}
                  />}
            </section>
          )}
        </HauteurGraphiques>
      </div>
      <ReglagesDialog open={reglages} onClose={() => setReglages(false)} />
    </div>
  )
}

// ── The bar ───────────────────────────────────────────────

const champDate = 'h-8 px-2 text-sm rounded-md border border-input bg-white cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring'

function Barre({ bonnetiers, choisi, onVoir, prereglage, plage, aujourdhui, onPrereglage, onDates, onObjectifs, onImprimer, peutImprimer }: {
  bonnetiers: BilanBonnetier[]
  choisi: BilanBonnetier | null
  onVoir: (id: number | null) => void
  prereglage: Prereglage | null
  plage: Plage
  aujourdhui: string
  onPrereglage: (p: Prereglage) => void
  onDates: (p: Plage) => void
  onObjectifs: () => void
  onImprimer: () => void
  peutImprimer: boolean
}) {
  const Icone = choisi ? User : Users
  const { du, au } = plage
  const dater = (cote: 'du' | 'au', v: string) => {
    if (!estJour(v) || v > aujourdhui) return
    onDates(cote === 'du' ? { du: v, au: v > au ? v : au } : { du: v < du ? v : du, au: v })
  }
  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-border/60 bg-card px-4 lg:px-6 py-2.5 shadow-sm">
      <Icone className="h-4 w-4 flex-shrink-0 text-accent" />
      <PopoverSelect
        size="sm" widthClass="w-[210px]" hideEmpty
        options={[{ id: -1, primary: 'Tous les bonnetiers' }, ...bonnetiers.map((b) => ({ id: b.id, primary: `${b.prenom} ${b.nom}`.trim() }))]}
        value={choisi?.id ?? -1}
        onChange={(id) => onVoir(id > 0 ? id : null)}
      />
      <span className="mx-1 h-5 w-px flex-shrink-0 bg-border" />
      <CalendarRange className="h-4 w-4 flex-shrink-0 text-accent" />
      <PopoverSelect
        size="sm" widthClass="w-[180px]" hideEmpty emptyLabel="Dates choisies"
        options={PREREGLAGES.map((p, k) => ({ id: k + 1, primary: p.libelle }))}
        value={prereglage ? PREREGLAGES.findIndex((p) => p.cle === prereglage) + 1 : 0}
        onChange={(id) => { const p = PREREGLAGES[id - 1]; if (p) onPrereglage(p.cle) }}
      />
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        du
        <input type="date" value={du} max={aujourdhui} onChange={(e) => dater('du', e.target.value)} className={champDate} />
      </label>
      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
        au
        <input type="date" value={au} max={aujourdhui} onChange={(e) => dater('au', e.target.value)} className={champDate} />
      </label>
      <div className="flex-1" />
      <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={onObjectifs}>
        <Target className="h-3.5 w-3.5" />Objectifs
      </Button>
      <Button
        variant="outline" size="sm" className="h-8 gap-1.5" onClick={onImprimer} disabled={!peutImprimer}
        title={choisi ? `Imprimer le bilan de ${choisi.prenom}` : 'Imprimer le bilan de chaque bonnetier, une page chacun'}
      >
        <Printer className="h-3.5 w-3.5" />{choisi ? 'Imprimer son bilan' : 'Imprimer les bilans'}
      </Button>
    </div>
  )
}

/** The switch in two groups: what the bonnetier did on the métiers, then what
 *  the time clock says. Every indicator sits in exactly one. */
const GROUPES: readonly { libelle: string; indicateurs: readonly Indicateur[] }[] = [
  { libelle: 'Production', indicateurs: ['travail', ...TACHES, 'pieces_laissees'] },
  { libelle: 'Pointeuse', indicateurs: ['pauses', 'ponctualite'] },
]

/** The section's line: the indicator switch (every card follows it), then at
 *  the right what the view shows and the days it covers. */
function LigneSection({ indicateur, onIndicateur, data, choisi, onRetour }: {
  indicateur: Indicateur; onIndicateur: (i: Indicateur) => void; data: ReponseBilan; choisi: BilanBonnetier | null; onRetour: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1 mb-3 min-h-[1.5rem]">
      {choisi && (
        <button
          type="button" onClick={onRetour}
          className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent/10"
        >
          <ArrowLeft className="h-3.5 w-3.5" />Tous les bonnetiers
        </button>
      )}
      {GROUPES.map((g, k) => (
        <Fragment key={g.libelle}>
          {k > 0 && <span aria-hidden className="mx-1 h-5 w-px bg-border" />}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.libelle}</span>
            <div className="flex flex-wrap gap-0.5 rounded-md bg-white/70 p-0.5 border border-border/60" role="group" aria-label={g.libelle}>
              {g.indicateurs.map((i) => (
                <button
                  key={i} type="button" aria-pressed={indicateur === i} title={`${LIBELLES[i]} : ${AIDES[i]}`}
                  onClick={() => onIndicateur(i)}
                  className={cn(
                    'px-2.5 py-1 text-xs rounded transition-colors cursor-pointer',
                    indicateur === i ? 'bg-primary text-primary-foreground shadow-sm font-medium' : 'text-muted-foreground hover:bg-accent/10',
                  )}
                >
                  {COURTS[i]}
                </button>
              ))}
            </div>
          </div>
        </Fragment>
      ))}
      <span className="ml-auto text-xs text-muted-foreground">
        {choisi && <>{choisi.jours} jours pointés · {heures(choisi.presenceMin)} de présence · </>}
        Du {dateFr(data.du)} au {dateFr(data.au)}
      </span>
    </div>
  )
}

// ── Shared pieces ────────────────────────────────────────

/** One colour per bonnetier, by his place in the list (the API sorts by first name). */
function couleurs(b: readonly BilanBonnetier[]): Map<number, string> {
  return new Map(b.map((x, k) => [x.id, PALETTE_CATEGORIES[k % PALETTE_CATEGORIES.length]]))
}

/** A result against 0-150 % (a share) or 0-100 % (a rate): the bar, a grey
 *  tick at 100 % for a share, the objective as a dark tick, the team's
 *  average as a small ring. */
function Jauge({ valeur, objectif, equipe, part, couleur = PALETTE[0], compte }: {
  valeur: number | null; objectif: number | null; equipe?: number | null; part: boolean; couleur?: string
  /** A count (pieces per poste) on 0-`compte` instead of a percentage. */
  compte?: number
}) {
  const max = compte ?? (part ? 150 : 100)
  const fmt = compte ? fmtPieces : fmtPct
  const x = (v: number) => `${(Math.min(Math.max(v, 0), max) / max) * 100}%`
  return (
    <div className="relative h-2.5 rounded-full bg-muted">
      {valeur !== null && <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: x(valeur), backgroundColor: couleur }} />}
      {part && <div className="absolute -inset-y-0.5 w-px bg-zinc-400" style={{ left: x(100) }} title="100 % : sa part" />}
      {equipe != null && (
        <div className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-zinc-500 shadow-sm" style={{ left: x(equipe) }} title={`Moyenne des bonnetiers : ${fmt(equipe)}`} />
      )}
      {objectif !== null && (
        <div className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded bg-foreground" style={{ left: x(objectif) }} title={`Objectif : ${fmtPct(objectif)}`} />
      )}
    </div>
  )
}

/** `aide`: an objective can be set here, so say how when none is. */
function LegendeJauge({ part, objectif, aide, equipe }: { part: boolean; objectif: boolean; aide: boolean; equipe?: boolean }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      {part && <span className="flex items-center gap-1.5"><span className="h-3 w-px bg-zinc-400" />100 % = sa part</span>}
      {objectif ? <span className="flex items-center gap-1.5"><span className="h-3 w-0.5 rounded bg-foreground" />objectif</span>
        : aide && <span>Pas encore d’objectif : bouton « Objectifs ».</span>}
      {equipe && <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-zinc-500" />moyenne des bonnetiers</span>}
    </div>
  )
}

/** The months of the period, as the curves' axis. */
function axeMois(data: ReponseBilan, aujourdhui = aujourdhuiParis()): Axe {
  const dernier = data.mois[data.mois.length - 1]
  return {
    courts: data.mois.map((m) => moisCourt(m.mois)),
    longs: data.mois.map((m) => moisLong(m.mois)),
    enCours: !!dernier && dernier.mois === aujourdhui.slice(0, 7),
  }
}

const valeurMois = (data: ReponseBilan, id: number, i: Indicateur) =>
  data.mois.map((m) => m.bonnetiers.find((x) => x.id === id)?.indicateurs[i] ?? null)

// ── Pauses: read in minutes (Vincent 2026-12-08) ─────────
// Everyone sits around 19-21 min, so a percentage of days « in the target »
// showed 99 % for all. The tab ranks the average pause, to the tenth of a
// minute, and draws it month by month against 20 min. The percentage (days at
// 20 min or less) stays the indicator an objective is set on.

const PAUSE_CIBLE = 20
const pauseMois = (data: ReponseBilan, id: number) => data.mois.map((m) => m.bonnetiers.find((x) => x.id === id)?.pauseMin ?? null)
const un = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10)
const pctAuDela = (b: BilanBonnetier) => (b.pauses.jours ? Math.round((b.pauses.auDela / b.pauses.jours) * 100) : null)

/** An average pause on a 15-25 min scale, a grey tick at 20: a minute is a
 *  quarter of the bar's width apart, where a 0-25 scale would flatten it. */
function JaugeMinutes({ valeur, couleur }: { valeur: number | null; couleur?: string }) {
  const lo = 15, hi = 25
  const x = (v: number) => `${((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100}%`
  return (
    <div className="relative h-2.5 rounded-full bg-muted">
      {valeur !== null && <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: x(valeur), backgroundColor: couleur }} />}
      <div className="absolute -inset-y-0.5 w-px bg-zinc-400" style={{ left: x(PAUSE_CIBLE) }} title="20 min" />
    </div>
  )
}

/** Each bonnetier's days by pause length, light to dark as it grows: who
 *  sits at 21 min day after day shows as a dark end, not as an average. */
const TRANCHES = [
  { libelle: 'moins de 18 min', classe: 'bg-zinc-300' },
  { libelle: '18 à 20 min', classe: 'bg-blue-200' },
  { libelle: '21 à 22 min', classe: 'bg-blue-400' },
  { libelle: 'plus de 22 min', classe: 'bg-primary' },
] as const

function RepartitionPauses({ rang, noms, onVoir }: { rang: BilanBonnetier[]; noms: Map<number, string>; onVoir: (id: number) => void }) {
  return (
    <Widget titre="Ses pauses, jour par jour" detail="La part de ses jours dans chaque tranche de durée, pauses pointées au bouton seulement. Les jours sans pause pointée n’y sont pas.">
      <ul className="space-y-3">
        {rang.map((b) => {
          const n = b.pauses.jours
          return (
            <li key={b.id}>
              <button type="button" onClick={() => onVoir(b.id)} className="w-full cursor-pointer text-left" title="Cliquer pour voir son bilan">
                <span className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-foreground">{noms.get(b.id)}</span>
                  <span className="tabular-nums text-muted-foreground">{n} jours{b.pauses.sansPause > 0 && ` · ${b.pauses.sansPause} sans pause`}</span>
                </span>
                <span className="mt-1 flex h-3 overflow-hidden rounded-full bg-muted">
                  {n > 0 && b.pauses.tranches.map((k, t) => k > 0 && (
                    <span key={t} className={TRANCHES[t].classe} style={{ width: `${(k / n) * 100}%` }} title={`${TRANCHES[t].libelle} : ${k} jours (${Math.round((k / n) * 100)} %)`} />
                  ))}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {TRANCHES.map((t) => <span key={t.libelle} className="flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-sm', t.classe)} />{t.libelle}</span>)}
      </div>
    </Widget>
  )
}

// ── All the bonnetiers ───────────────────────────────────

function VueEquipe({ data, indicateur, onVoir, onPeriode }: {
  data: ReponseBilan; indicateur: Indicateur; onVoir: (id: number) => void; onPeriode: (p: Plage) => void
}) {
  const noms = nomsCourts(data.bonnetiers)
  const teintes = couleurs(data.bonnetiers)
  const objectif = data.objectifs[indicateur]
  const part = estPart(indicateur)
  const tache = part
  const pause = indicateur === 'pauses'
  const compte = estCompte(indicateur)
  const echelle = compte ? maxCompte(data.bonnetiers.map((b) => b.indicateurs[indicateur])) : undefined
  const equipe = moyenne(data.bonnetiers.map((b) => b.indicateurs[indicateur]))
  const equipeMin = un(moyenne(data.bonnetiers.map((b) => b.pauses.moyenneMin)))
  // Pauses and pieces left: the lowest first; everything else: the highest first.
  const rang = [...data.bonnetiers].sort(pause
    ? (a, b) => (a.pauses.moyenneMin ?? 999) - (b.pauses.moyenneMin ?? 999)
    : compte ? (a, b) => (a.indicateurs[indicateur] ?? 999) - (b.indicateurs[indicateur] ?? 999)
    : (a, b) => (b.indicateurs[indicateur] ?? -1) - (a.indicateurs[indicateur] ?? -1))

  // The curves: one per bonnetier, and the objective (pauses: 20 min) as a thin grey line.
  const axe = axeMois(data)
  const series: Serie[] = pause
    ? [
        ...data.bonnetiers.map((b) => ({ cle: String(b.id), nom: noms.get(b.id)!, couleur: teintes.get(b.id)!, valeurs: pauseMois(data, b.id) })),
        { cle: 'cible', nom: '20 min', couleur: GRIS, valeurs: data.mois.map(() => PAUSE_CIBLE), discret: true },
      ]
    : [
        ...data.bonnetiers.map((b) => ({ cle: String(b.id), nom: noms.get(b.id)!, couleur: teintes.get(b.id)!, valeurs: valeurMois(data, b.id, indicateur) })),
        ...(objectif !== null ? [{ cle: 'objectif', nom: 'Objectif', couleur: GRIS, valeurs: data.mois.map(() => objectif), discret: true }] : []),
      ]

  return (
    <div className="grid gap-4 xl:grid-cols-6">
      <Widget
        titre={pause ? 'Pause moyenne : chaque bonnetier' : indicateur === 'ponctualite' ? 'Jours à l’heure : bonnetiers, régleurs et visitage' : `${LIBELLES[indicateur]} : chaque bonnetier`} largeur="deux-tiers"
        detail={pause ? `Sa pause moyenne par jour, à la minute près, de la plus courte à la plus longue. ${AIDES.pauses}` : AIDES[indicateur]}
        resume={pause
          ? (equipeMin !== null ? `Moyenne ${fmtMin(equipeMin)}${objectif !== null ? ` · objectif ${fmtPct(objectif)} des jours à 20 min ou moins` : ''}` : undefined)
          : equipe !== null ? `Moyenne ${fmtVal(indicateur, compte ? un(equipe) : equipe)}${compte ? ' pièces par poste' : ''}${objectif !== null ? ` · objectif ${fmtPct(objectif)}` : ''}` : undefined}
      >
        <ul className="divide-y divide-border/50">
          {rang.map((b) => (
            <li
              key={b.id} role={b.horaire ? undefined : 'button'} tabIndex={b.horaire ? undefined : 0}
              onClick={() => onVoir(b.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onVoir(b.id) } }}
              title={`${b.prenom} ${b.nom} : ${detailDe(b, indicateur)}.${b.horaire ? ` Horaire de journée, ${b.horaire}.` : ' Cliquer pour voir son bilan.'}`}
              className={cn('group rounded-md px-2 py-1.5 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50', !b.horaire && 'cursor-pointer hover:bg-muted/60')}
            >
              <div className="grid grid-cols-[minmax(0,9rem)_1fr_4rem] items-center gap-3">
                <span className="flex min-w-0 items-center gap-2">
                  <Photo id={b.id} nom={b.prenom} />
                  <span className="truncate text-sm font-medium">{noms.get(b.id)}</span>
                </span>
                {pause
                  ? <JaugeMinutes valeur={b.pauses.moyenneMin} couleur={teintes.get(b.id)} />
                  : <Jauge valeur={b.indicateurs[indicateur]} objectif={objectif} part={part} couleur={teintes.get(b.id)} compte={echelle} />}
                <span className="text-right text-sm font-semibold tabular-nums">{pause ? fmtMin(b.pauses.moyenneMin) : fmtVal(indicateur, b.indicateurs[indicateur])}</span>
              </div>
              {/* Under the bar: the counts behind it, and for the overall part each task's own. */}
              <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 pl-[calc(min(9rem,30%)+0.75rem)] text-xs text-muted-foreground">
                {pause && (
                  <span>
                    {pctAuDela(b) === null ? 'Aucune pause mesurée' : `${pctAuDela(b)} % des jours au-delà de 20 min`}
                    {b.pauses.sansPause > 0 && ` · ${b.pauses.sansPause} ${b.pauses.sansPause > 1 ? 'jours' : 'jour'} sans pause pointée`}
                  </span>
                )}
                {!pause && indicateur !== 'travail' && <span>{detailDe(b, indicateur)}{b.horaire && ` · horaire de journée, ${b.horaire}`}</span>}
                {indicateur === 'travail' && TACHES.map((t) => (
                  <span key={t} className="tabular-nums">
                    {LIBELLES_TACHE[t]} <span className="font-medium text-foreground">{fmtPct(b.taches[t].part)}</span>
                  </span>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {pause ? (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="h-3 w-px bg-zinc-400" />20 min (barre de 15 à 25 min)</span>
          </div>
        ) : <LegendeJauge part={part} objectif={objectif !== null} aide={avecObjectif(indicateur)} />}
      </Widget>

      {/* A task tab has no third chart of its own: a count of who did what
          follows presence, not effort, and its « 27 % » of the total would
          read against the ranking's « 107 % » of his share (Vincent
          2026-12-08). The time clock takes its place. */}
      {tache ? <Pointeuse data={data} noms={noms} onVoir={onVoir} />
        : pause ? <RepartitionPauses rang={rang} noms={noms} onVoir={onVoir} />
        : <Repartition data={data} indicateur={indicateur} noms={noms} onVoir={onVoir} />}

      <CarteGraphique
        titre={pause ? 'Pause moyenne mois par mois' : `${LIBELLES[indicateur]} mois par mois`}
        detail={pause ? 'La pause moyenne de chaque mois, en minutes, pauses pointées au bouton seulement. Cliquer sur un mois pour en faire la période.' : 'Cliquer sur un mois pour en faire la période.'}
        series={series} axe={axe} unite={pause ? 'min' : compte ? 'pièces' : '%'} sansTableau largeur={tache || compte ? 'toute' : 'deux-tiers'}
      >
        <Courbes
          titre={pause ? 'Pause moyenne' : LIBELLES[indicateur]} series={series} axe={axe} unite={pause ? 'min' : compte ? 'pièces' : '%'} ajuste astuce="Cliquer pour voir ce mois"
          onSeau={(k) => onPeriode({ du: data.mois[k].du, au: data.mois[k].au })}
        />
      </CarteGraphique>

      {!tache && !compte && <Pointeuse data={data} noms={noms} onVoir={onVoir} />}
    </div>
  )
}

/** The third beside a rate's ranking: the raw figure behind it (late days,
 *  pieces left). Pauses have their days to check instead. */
function Repartition({ data, indicateur, noms, onVoir }: {
  data: ReponseBilan; indicateur: Indicateur; noms: Map<number, string>; onVoir: (id: number) => void
}) {
  const ouvrir = (cle: string) => { const id = Number(cle); if (id > 0) onVoir(id) }
  const [titre, unite, valeur, detail]: [string, string, (b: BilanBonnetier) => number, string] =
    indicateur === 'ponctualite'
        ? ['Retards de plus de 5 min', 'retards', (b) => b.ponctualite.retards, 'Les jours arrivé plus de 5 min après le début de son poste (son planning, ou son horaire de journée).']
        : ['Pièces laissées, au total', 'pièces', (b) => b.piecesLaissees.pieces, 'Le total sur la période, sa part quand ils partent à deux. Il suit le nombre de postes : le classement se lit par poste.']
  return (
    <Widget titre={titre} detail={detail}>
      <BarresClassees
        unite={unite} onLigne={ouvrir} astuce="Cliquer pour voir son bilan"
        lignes={[...data.bonnetiers].sort((a, b) => valeur(b) - valeur(a)).map((b) => ({ cle: String(b.id), nom: noms.get(b.id)!, valeur: valeur(b) }))}
      />
    </Widget>
  )
}

/** The time clock side by side: one row per bonnetier, the counts behind the two rates. */
function Pointeuse({ data, noms, onVoir }: { data: ReponseBilan; noms: Map<number, string>; onVoir: (id: number) => void }) {
  return (
    <Widget titre="Pointeuse" detail="Les mêmes règles que le rapport de pointage du matin. Pause : moyenne par jour, et solde = l’écart de chaque pause à 20 min, cumulé (+ = plus de pause que prévu), pauses pointées au bouton seulement. Retards de plus de 5 min, départs plus de 5 min avant la fin prévue.">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-muted-foreground">
            <th className="pb-2 text-left font-medium">Bonnetier</th>
            <th className="pb-2 text-right font-medium">Pause / jour</th>
            <th className="pb-2 text-right font-medium" title="Chaque pause comparée à 20 min, cumulé : une pause plus courte compense une plus longue. + = plus de pause que prévu">Solde</th>
            <th className="pb-2 text-right font-medium" title="Jours sans aucune pause pointée au bouton">Sans pause</th>
            <th className="pb-2 text-right font-medium">Retards</th>
            <th className="pb-2 text-right font-medium" title="Départs plus de 5 min avant la fin prévue">Partis tôt</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {data.bonnetiers.filter((b) => !b.horaire).map((b) => (
            <tr key={b.id} onClick={() => onVoir(b.id)} className="cursor-pointer transition-colors hover:bg-muted/60" title="Cliquer pour voir son bilan">
              <td className="py-1.5 text-sm font-medium">{noms.get(b.id)}</td>
              <td className="py-1.5 text-right tabular-nums">{fmtMin(b.pauses.moyenneMin)}</td>
              <td className="py-1.5 text-right tabular-nums">{solde(b.pauses.soldeMin)}</td>
              <td className="py-1.5 text-right tabular-nums">{b.pauses.sansPause}</td>
              <td className="py-1.5 text-right tabular-nums">{b.ponctualite.retards}</td>
              <td className="py-1.5 text-right tabular-nums">{b.ponctualite.departsAnticipes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Widget>
  )
}

// ── One bonnetier ────────────────────────────────────────

function VueBonnetier({ data, b, indicateur, onIndicateur, onPeriode }: {
  data: ReponseBilan; b: BilanBonnetier; indicateur: Indicateur; onIndicateur: (i: Indicateur) => void; onPeriode: (p: Plage) => void
}) {
  const teinte = couleurs(data.bonnetiers).get(b.id) ?? PALETTE[0]
  const axe = axeMois(data)
  const objectif = data.objectifs[indicateur]
  const pause = indicateur === 'pauses'
  const unite = pause ? 'min' : estCompte(indicateur) ? 'pièces' : '%'
  const series: Serie[] = pause
    ? [
        { cle: 'lui', nom: b.prenom, couleur: teinte, valeurs: pauseMois(data, b.id) },
        { cle: 'equipe', nom: 'Moyenne des bonnetiers', couleur: '#71717A', valeurs: data.mois.map((m) => un(moyenne(m.bonnetiers.map((x) => x.pauseMin)))), discret: true },
        { cle: 'cible', nom: '20 min', couleur: GRIS, valeurs: data.mois.map(() => PAUSE_CIBLE), discret: true },
      ]
    : [
        { cle: 'lui', nom: b.prenom, couleur: teinte, valeurs: valeurMois(data, b.id, indicateur) },
        { cle: 'equipe', nom: 'Moyenne des bonnetiers', couleur: '#71717A', valeurs: data.mois.map((m) => moyenne(m.bonnetiers.map((x) => x.indicateurs[indicateur]))), discret: true },
        ...(objectif !== null ? [{ cle: 'objectif', nom: 'Objectif', couleur: GRIS, valeurs: data.mois.map(() => objectif), discret: true }] : []),
      ]
  const atteints = INDICATEURS.filter((i) => data.objectifs[i] !== null && b.indicateurs[i] !== null)
  return (
    <div className="grid gap-4 xl:grid-cols-6">
      <Widget
        titre={`Le bilan de ${b.prenom}`} largeur="deux-tiers"
        detail="Chaque indicateur en pourcentage (les pièces laissées en pièces par poste), face à l’objectif et à la moyenne des bonnetiers. Cliquer sur une ligne pour suivre cet indicateur mois par mois."
        resume={atteints.length ? `${atteints.filter((i) => b.indicateurs[i]! >= data.objectifs[i]!).length} objectifs atteints sur ${atteints.length}` : undefined}
      >
        <div className="flex items-center gap-3 mb-3">
          <Photo id={b.id} nom={b.prenom} grande />
          <div className="min-w-0">
            <p className="text-base font-semibold truncate">{b.prenom} {b.nom}</p>
            <p className="text-xs text-muted-foreground">{b.jours} jours pointés · {heures(b.presenceMin)} de présence, pauses déduites</p>
          </div>
        </div>
        <ul className="space-y-0.5">
          {INDICATEURS.map((i) => {
            const o = data.objectifs[i]
            const v = b.indicateurs[i]
            const equipe = moyenne(data.bonnetiers.map((x) => x.indicateurs[i]))
            return (
              <li
                key={i} role="button" tabIndex={0} aria-pressed={indicateur === i}
                onClick={() => onIndicateur(i)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onIndicateur(i) } }}
                title={AIDES[i]}
                className={cn(
                  'grid cursor-pointer grid-cols-[minmax(0,11rem)_1fr_4rem_5.5rem_minmax(0,11rem)] items-center gap-3 rounded-md px-2 py-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50',
                  indicateur === i ? 'bg-accent/10' : 'hover:bg-muted/60',
                )}
              >
                <span className="truncate text-sm font-medium">{LIBELLES[i]}</span>
                <Jauge valeur={v} objectif={o} equipe={equipe} part={estPart(i)} couleur={teinte} compte={estCompte(i) ? maxCompte(data.bonnetiers.map((x) => x.indicateurs[i])) : undefined} />
                <span className="text-right text-sm font-semibold tabular-nums">{fmtVal(i, v)}</span>
                <span className="text-right text-xs tabular-nums text-muted-foreground">
                  {/* Pieces left: against the team. Read against 100 % (his part, every day on time) without an objective, else against it. */}
                  {estCompte(i) ? (equipe === null ? '' : `moy. ${fmtPieces(un(equipe))}`)
                    : !avecObjectif(i) ? (v === null ? '' : `${v - 100 >= 0 ? '+' : ''}${fmtNum(v - 100)} pts`)
                    : o === null ? 'sans objectif' : v === null ? `obj. ${fmtPct(o)}` : `${v - o >= 0 ? '+' : ''}${fmtNum(v - o)} pts`}
                </span>
                <span className="truncate text-xs text-muted-foreground">{detailDe(b, i)}</span>
              </li>
            )
          })}
        </ul>
        <LegendeJauge part objectif={INDICATEURS.some((i) => data.objectifs[i] !== null)} aide equipe />
      </Widget>

      <Widget titre="En chiffres" detail="Les comptes derrière les pourcentages, sur la période.">
        <dl className="divide-y divide-border/60 text-sm">
          {([
            ...TACHES.map((t) => [LIBELLES_TACHE[t], fmtNum(b.taches[t].fait)] as const),
            ['Pause moyenne', fmtMin(b.pauses.moyenneMin)],
            ['Jours au-delà de 20 min', `${b.pauses.auDela} sur ${b.pauses.jours}`],
            ['Solde des pauses (écart à 20 min, cumulé)', solde(b.pauses.soldeMin)],
            ['Jours sans pause pointée', fmtNum(b.pauses.sansPause)],
            ['Retards (plus de 5 min)', b.ponctualite.retards ? `${b.ponctualite.retards} · ${Math.round(b.ponctualite.retardMin / b.ponctualite.retards)} min en moyenne` : '0'],
            ['Départs anticipés (plus de 5 min)', fmtNum(b.ponctualite.departsAnticipes)],
            ['Arrivées en avance (plus de 10 min)', fmtNum(b.ponctualite.avances)],
            ['Jours hors planning (non jugés)', fmtNum(b.ponctualite.horsPlanning)],
            ['Pièces laissées à l’équipe suivante', `${fmtPieces(b.piecesLaissees.pieces)} en ${b.piecesLaissees.postes} postes`],
          ] as const).map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3 py-1.5">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="font-medium tabular-nums text-right">{v}</dd>
            </div>
          ))}
        </dl>
      </Widget>

      <CarteGraphique
        titre={pause ? 'Pause moyenne mois par mois' : `${LIBELLES[indicateur]} mois par mois`}
        detail={pause ? 'Sa pause moyenne de chaque mois, en minutes, pauses pointées au bouton seulement. Cliquer sur un mois pour en faire la période.' : `${AIDES[indicateur]} Cliquer sur un mois pour en faire la période.`}
        series={series} axe={axe} unite={unite} sansTableau largeur="toute"
      >
        <Courbes
          titre={pause ? 'Pause moyenne' : LIBELLES[indicateur]} series={series} axe={axe} unite={unite} ajuste astuce="Cliquer pour voir ce mois"
          onSeau={(k) => onPeriode({ du: data.mois[k].du, au: data.mois[k].au })}
        />
      </CarteGraphique>
    </div>
  )
}

// ── Faces ─────────────────────────────────────────────────

function Photo({ id, nom, grande }: { id: number; nom: string; grande?: boolean }) {
  const [echec, setEchec] = useState(false)
  const taille = grande ? 'h-11 w-11 text-sm' : 'h-7 w-7 text-[11px]'
  if (echec) {
    return <span className={cn('flex flex-shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary', taille)}>{nom.slice(0, 1)}</span>
  }
  return (
    <img
      src={`${API_URL}/of-trm/bonnetiers/${id}/photo?size=96`} alt="" onError={() => setEchec(true)}
      className={cn('flex-shrink-0 rounded-full object-cover bg-muted', taille)}
    />
  )
}
