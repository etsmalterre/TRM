// ⚠️ VERBATIM MIRROR of admin-malterre apps/web/src/components/charge-ops/graphiques.tsx
// (the Console's « Charge opérationnelle » charts, the model Vincent asked for on
// 2026-12-08). Improve it there and re-copy; never fork. Only this header differs.
//
// Console › Charge opérationnelle: the charts, hand-drawn in SVG like ETM's
// dashboard widgets (no chart library in the design system), following the
// `dataviz` skill.
//
// ── Form ──
// Mails received / sent over time = change over time, two or three series →
// lines. Who handled, categories, the team's gestes by account = how a whole
// splits over time → stacked columns on one shared axis. Screens and
// categories over the period = magnitude across many classes → ranked
// horizontal bars, one hue. Who wrote the received mails over the period =
// one whole in three parts → a donut, asked for by Vincent (2026-12-05); its
// legend lists every part with its count and share, so nothing is read from
// an angle alone.
//
// ── Colour ──
// Categorical, by entity and in a fixed order (palette below), never by rank.
// Validated, not eyeballed:
//   node scripts/validate_palette.js "#3B7DC9,#C2410C,#17915B,#B8860B,#D6478F,#7C3AED" --mode light
//   → all checks pass; one WARN, #B8860B↔#17915B ΔE 6.5 (protan), the pair
//     ETM's « Évolution du CA » already carries. It is answered the same way:
//     identity is never colour alone (a legend on every chart of two series
//     or more, every series named in the tooltip, a table view of every
//     chart, a surface gap between stacked segments).
//   node scripts/validate_palette.js "#3B7DC9,#D6478F,#7C3AED" --mode light
//   → all pass (the three bands of « qui a traité »).
//   node scripts/validate_palette.js "#3B7DC9,#17915B,#B8860B" --mode light
//   → the donut's three parts: same result, the same green↔gold WARN, answered
//     by the legend beside it (name, count and share of each part) and the gap.
//   node scripts/validate_palette.js "#3B7DC9,#B8860B,#7C3AED" --mode light
//   → all pass (who sent: a person, the application, Tricobot).
//   node scripts/validate_palette.js "#3B7DC9,#C2410C,#17915B,#B8860B,#D6478F,#912061,#2343AD" --mode light --pairs all
//   → all pass on EVERY pair (the donut puts any two categories side by side),
//     the same green↔gold WARN: the Triage's categories, seven of them named
//     (Vincent 2026-12-05: the donut was all grey past the fifth). Seven is
//     where it stops: a search over the whole band found no eighth hue that
//     keeps the normal-vision floor against these, outside Tricobot's violet.
// Tricobot is violet on every chart. What is folded (« Autres ») or unknown
// (« Non trié ») is grey: it is context, not a series. No red and no amber:
// these are measures, never alerts.
//
// ── The running bucket ──
// The period ends today, so the last bucket is still filling: it is drawn
// faded and the tooltip says « en cours », or the curve would end on a drop
// that is only the calendar.

import { createContext, useContext, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { BarChart3, ChevronLeft, ChevronRight, Info, Table2 } from 'lucide-react'
import { useElementSize } from '@/hooks/useElementSize'
import { niceScale } from '@/lib/chart-scale'
import { fmtNum } from '@/lib/format'
import { cn } from '@/lib/utils'

/** The categorical slots, in their validated order. */
export const PALETTE = ['#3B7DC9', '#C2410C', '#17915B', '#B8860B', '#D6478F'] as const
/** The Triage's categories: the same slots, then two more validated against
 *  them on every pair (wine, deep blue). */
export const PALETTE_CATEGORIES = [...PALETTE, '#912061', '#2343AD'] as const
export const COULEUR_TRICOBOT = '#7C3AED'
export const COULEUR_PREPARE = '#D6478F'
/** What the ERP does by itself, without a person nor an agent. */
export const COULEUR_APPLICATION = '#B8860B'
/** Folded or unknown: context, not a series. */
export const GRIS = '#A1A1AA'
export const GRIS_CLAIR = '#D4D4D8'

export interface Serie {
  cle: string
  nom: string
  couleur: string
  /** One value per bucket; null = not measured there (never drawn as zero). */
  valeurs: (number | null)[]
  /** A context line: thinner, behind the others. */
  discret?: boolean
}

export interface Axe {
  /** Short label of each bucket, for the X axis. */
  courts: string[]
  /** Full label of each bucket, for the tooltip and the table. */
  longs: string[]
  /** The last bucket is still running. */
  enCours: boolean
  /** A note per bucket, or null: a noted bucket is shaded grey on the line
   *  chart and its note joins the tooltip (« mois court : 6 jours travaillés »).
   *  For a bucket whose figures stand but read with care. */
  notes?: (string | null)[]
}

// right: room for half of the last bucket's label, centred under the last point.
const PAD = { top: 10, right: 24, bottom: 24, left: 44 }
/** A chart's height: the least, and what a page gives when it has more room
 *  (`HauteurGraphiques`: the dashboard hands its charts the height the window
 *  leaves, Vincent 2026-12-05). */
export const HAUTEUR_MIN = 300
const HauteurContext = createContext(HAUTEUR_MIN)
export const HauteurGraphiques = HauteurContext.Provider
const useHauteur = () => Math.max(HAUTEUR_MIN, useContext(HauteurContext))
const ENCRE_GRILLE = '#E4E4E7'

// ── The card ──────────────────────────────────────────────

/** A chart in its card: title, what is counted, the legend, and the table
 *  view of the same figures (every value is reachable without hovering). */
/** A card of the dashboard: a soft white card on the page's muted ground, one
 *  quiet title line, the room for the figure. What the figure counts and
 *  leaves out is one hover away, on the « i ». Two looks were refused before
 *  this one (Vincent 2026-12-05): navy widget bands on every chart (« une série
 *  de petits widgets », no unity), then every chart in one white panel parted
 *  by hairlines (« un énorme bloc blanc », indigestible). `largeur` = its
 *  share of the row where the page is wide enough: a third for what sums the
 *  period up (a split, a ranking), two thirds for a chart over time beside
 *  its summary, a half for two charts over time side by side. */
export type Largeur = 'tiers' | 'moitie' | 'deux-tiers' | 'toute'
const LARGEURS: Record<Largeur, string> = { tiers: 'xl:col-span-2', moitie: 'xl:col-span-3', 'deux-tiers': 'xl:col-span-4', toute: 'xl:col-span-6' }

export function Widget({ titre, detail, resume, resumeDessous, actions, largeur = 'tiers', children }: {
  titre: string
  detail?: string
  /** The period in a figure or two (« 19,3 reçus par jour ouvré »), quiet, at
   *  the right of the title: what the chart cannot say at a glance. The
   *  dashboard has no row of key figures (Vincent 2026-12-05: tiles on top
   *  only repeated the charts under them). */
  resume?: string
  /** The summary on a line of its own, under the title: for a title line whose
   *  controls leave it no room. */
  resumeDessous?: boolean
  /** Controls at the right of the title line. */
  actions?: ReactNode
  largeur?: Largeur
  children: ReactNode
}) {
  return (
    <div className={cn('min-w-0 rounded-2xl border border-border/50 bg-card p-4 lg:p-5 shadow-sm', LARGEURS[largeur])}>
      <div className="flex items-center gap-1.5 mb-3">
        <h3 className="min-w-0 truncate text-sm font-semibold">{titre}</h3>
        {detail && (
          <span title={detail} aria-label={detail} role="img" className="flex-shrink-0 cursor-pointer text-muted-foreground/60 hover:text-accent transition-colors">
            <Info className="h-3.5 w-3.5" />
          </span>
        )}
        <div className="flex-1" />
        {resume && !resumeDessous && <p className="hidden md:block min-w-0 truncate text-xs text-muted-foreground tabular-nums" title={resume}>{resume}</p>}
        {actions}
      </div>
      {/* Too narrow for the title line: the same words on a line of their own. */}
      {resume && <p className={cn('-mt-2 mb-3 text-xs text-muted-foreground tabular-nums', !resumeDessous && 'md:hidden')}>{resume}</p>}
      {children}
    </div>
  )
}

/** A legend whose entries are picked: one click looks at an entry alone (or
 *  goes down into it), the spec says what a click does. It lists every entry
 *  of the level, drawn or not, so another one is a click away. */
export interface LegendeChoix {
  series: Serie[]
  /** The entries picked: the others are dimmed. */
  choisies: readonly string[]
  onChoisir: (cle: string) => void
  /** One step back, named after where it leads. */
  retour?: { libelle: string; onClick: () => void }
  /** What a click on an entry does, in its tooltip. */
  astuce?: (s: Serie, choisie: boolean) => string
}

export function CarteGraphique({ titre, detail, resume, resumeDessous, actions, legende, sansTableau, series, axe, unite, total, largeur = 'deux-tiers', children }: {
  titre: string
  detail?: string
  resume?: string
  resumeDessous?: boolean
  /** The card's own controls, before the table switch. */
  actions?: ReactNode
  /** A legend to pick from, in place of the series' own. */
  legende?: LegendeChoix
  /** No switch to the table view (Vincent 2026-12-05, on the mails' chart:
   *  its figures are a click away, in the list of the mails). */
  sansTableau?: boolean
  largeur?: Largeur
  series: Serie[]
  axe: Axe
  /** What a value counts, for the table's header (« mails », « gestes »). */
  unite: string
  /** The series add up (stacked): the table shows their total. */
  total?: boolean
  children: ReactNode
}) {
  const [table, setTable] = useState(false)
  return (
    <Widget
      titre={titre} detail={detail} resume={resume} resumeDessous={resumeDessous} largeur={largeur}
      actions={<>
        {actions}
        {!sansTableau && <button
          type="button"
          onClick={() => setTable((v) => !v)}
          aria-pressed={table}
          title={table ? 'Voir le graphique' : 'Voir les chiffres en tableau'}
          className="flex h-6 w-6 flex-shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-accent/10 hover:text-accent"
        >
          {table ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
        </button>}
      </>}
    >
      {legende ? <LegendeCliquable {...legende} /> : series.length > 1 && <Legende series={series} />}
      <div className={cn((legende || series.length > 1) && 'mt-2')}>
        {table ? <Tableau series={series} axe={axe} unite={unite} total={total} /> : children}
      </div>
    </Widget>
  )
}

function Legende({ series }: { series: Serie[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {series.map((s) => (
        <li key={s.cle} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ backgroundColor: s.couleur }} />
          {s.nom}
        </li>
      ))}
    </ul>
  )
}

function LegendeCliquable({ series, choisies, onChoisir, retour, astuce }: LegendeChoix) {
  return (
    <ul className="-mx-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5">
      {retour && (
        <li>
          <button
            type="button"
            onClick={retour.onClick}
            className="flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-accent/10"
          >
            <ChevronLeft className="h-3 w-3" />{retour.libelle}
          </button>
        </li>
      )}
      {series.map((s) => {
        const choisie = choisies.includes(s.cle)
        return (
        <li key={s.cle}>
          <button
            type="button"
            aria-pressed={choisie}
            title={astuce ? astuce(s, choisie) : choisie ? 'Cliquer pour tout afficher' : `Cliquer pour voir seulement « ${s.nom} »`}
            onClick={() => onChoisir(s.cle)}
            className={cn(
              'flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-0.5 text-xs transition-colors hover:bg-accent/10 hover:text-foreground hover:opacity-100',
              choisie ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground',
              choisies.length > 0 && !choisie && 'opacity-50',
            )}
          >
            <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ backgroundColor: s.couleur }} />
            {s.nom}
          </button>
        </li>
        )
      })}
    </ul>
  )
}

function Tableau({ series, axe, unite, total }: { series: Serie[]; axe: Axe; unite: string; total?: boolean }) {
  const n = axe.longs.length
  // Latest first: the recent buckets are what one comes to read.
  const lignes = Array.from({ length: n }, (_, k) => n - 1 - k)
  return (
    <div className="max-h-[220px] overflow-auto rounded-md border">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-zinc-100 text-muted-foreground">
          <tr>
            <th className="px-2 py-1.5 text-left font-medium">Période ({unite})</th>
            {series.map((s) => <th key={s.cle} className="px-2 py-1.5 text-right font-medium">{s.nom}</th>)}
            {total && <th className="px-2 py-1.5 text-right font-medium">Total</th>}
          </tr>
        </thead>
        <tbody>
          {lignes.map((i) => (
            <tr key={i} className="border-t">
              <td className="px-2 py-1 whitespace-nowrap">
                {axe.longs[i]}{axe.enCours && i === n - 1 && <span className="text-muted-foreground"> (en cours)</span>}
              </td>
              {series.map((s) => <td key={s.cle} className="px-2 py-1 text-right tabular-nums">{s.valeurs[i] == null ? '' : fmtNum(s.valeurs[i])}</td>)}
              {total && <td className="px-2 py-1 text-right tabular-nums font-medium">{series.every((s) => s.valeurs[i] == null) ? '' : fmtNum(series.reduce((t, s) => t + (s.valeurs[i] ?? 0), 0))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Shared plot mechanics ─────────────────────────────────

/** The hovered bucket, by pointer or by keyboard (← → on the focused plot). */
function useSurvol(n: number) {
  const [i, setI] = useState<number | null>(null)
  const clavier = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    setI((v) => Math.max(0, Math.min(n - 1, (v ?? n - 1) + (e.key === 'ArrowLeft' ? -1 : 1))))
  }
  return { i, setI, clavier }
}

/** Which buckets print their label under the axis: evenly spread, as many as fit. */
function graduations(n: number, largeur: number): number[] {
  const pas = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(largeur / 56))))
  const out: number[] = []
  for (let k = n - 1; k >= 0; k -= pas) out.unshift(k)
  return out
}

/** The value axis. A percentage writes its sign on every tick: a bare « 150 »
 *  read as a count (Bilan bonnetiers, Vincent 2026-12-08). */
/** Units short enough to write on every tick (a percentage, minutes). */
const AXE_SUFFIXE: Record<string, string> = { '%': ' %', min: ' min' }

function Grille({ ticks, y, largeur, unite }: { ticks: number[]; y: (v: number) => number; largeur: number; unite: string }) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={largeur - PAD.right} y1={y(t)} y2={y(t)} stroke={ENCRE_GRILLE} strokeWidth={1} />
          <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">{fmtNum(t)}{AXE_SUFFIXE[unite] ?? ''}</text>
        </g>
      ))}
    </g>
  )
}

function AxeX({ axe, x, largeur }: { axe: Axe; x: (i: number) => number; largeur: number }) {
  const HAUTEUR = useHauteur()
  return (
    <g>
      {graduations(axe.courts.length, largeur - PAD.left - PAD.right).map((i) => (
        <text key={i} x={x(i)} y={HAUTEUR - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">{axe.courts[i]}</text>
      ))}
    </g>
  )
}

/** One tooltip, every series: the value leads, the name follows. */
function Bulle({ series, axe, i, gauche, largeur, total, unite, astuce, vise }: {
  series: Serie[]; axe: Axe; i: number; gauche: number; largeur: number; total?: boolean; unite: string
  /** What a click does, when the chart answers one. */
  astuce?: string
  /** The series under the pointer, where a click is on one. */
  vise?: string | null
}) {
  const aDroite = gauche < largeur / 2
  const lignes = series.filter((s) => s.valeurs[i] != null)
  return (
    <div
      className="pointer-events-none absolute top-2 z-10 min-w-[150px] rounded-md border bg-white px-2.5 py-2 shadow-md"
      style={aDroite ? { left: gauche + 12 } : { right: largeur - gauche + 12 }}
    >
      <p className="text-[11px] font-medium text-foreground first-letter:uppercase">
        {axe.longs[i]}{axe.enCours && i === axe.longs.length - 1 && <span className="font-normal text-muted-foreground"> · en cours</span>}
      </p>
      {axe.notes?.[i] && <p className="text-[10px] text-muted-foreground">{axe.notes[i]}</p>}
      {lignes.length === 0 && <p className="mt-1 text-[11px] text-muted-foreground">Pas de mesure</p>}
      {/* Top of the stack first, as it is drawn. */}
      {(total ? [...lignes].reverse() : lignes).map((s) => (
        <p key={s.cle} className={cn('mt-1 flex items-center gap-1.5 text-[11px] transition-opacity', vise && vise !== s.cle && 'opacity-45')}>
          <span className="h-0.5 w-3 flex-shrink-0 rounded-full" style={{ backgroundColor: s.couleur }} />
          <span className="font-semibold tabular-nums text-foreground">{fmtNum(s.valeurs[i])}{AXE_SUFFIXE[unite] ?? ''}</span>
          <span className="text-muted-foreground">{s.nom}</span>
        </p>
      ))}
      {total && lignes.length > 1 && (
        <p className="mt-1.5 border-t pt-1 text-[11px]">
          <span className="font-semibold tabular-nums text-foreground">{fmtNum(lignes.reduce((t, s) => t + (s.valeurs[i] ?? 0), 0))}</span>
          <span className="text-muted-foreground"> {unite} au total</span>
        </p>
      )}
      {astuce && lignes.length > 0 && (vise === undefined || vise) && <p className="mt-1.5 text-[10px] text-muted-foreground/80">{astuce}</p>}
    </div>
  )
}

const description = (titre: string, series: Serie[], axe: Axe) =>
  `${titre} : ${series.map((s) => s.nom).join(', ')}, de ${axe.longs[0] ?? ''} à ${axe.longs[axe.longs.length - 1] ?? ''}. Flèches gauche et droite pour lire chaque période.`

// ── Lines ─────────────────────────────────────────────────

/** Change over time: one 2 px line per series, a crosshair that finds the bucket. */
export function Courbes({ titre, series, axe, unite, onSeau, astuce, ajuste }: {
  titre: string; series: Serie[]; axe: Axe; unite: string
  /** The value axis spans the values, not 0 → max: for figures that move
   *  in a narrow band far from zero (a share around 100 %), where a zero
   *  baseline flattens every line. Counts keep their zero. */
  ajuste?: boolean
  /** A click on a bucket (or Entrée on the one read with the arrows). */
  onSeau?: (i: number) => void
  astuce?: string
}) {
  const { w, ref } = useTaille()
  const HAUTEUR = useHauteur()
  const n = axe.courts.length
  const { i, setI, clavier } = useSurvol(n)
  const valeurs = series.flatMap((s) => s.valeurs.filter((v): v is number => v != null))
  const max = Math.max(1, ...valeurs)
  const min = ajuste && valeurs.length ? Math.min(...valeurs) : 0
  const echelle = useMemo(() => echelleEntre(min, max), [min, max])
  const plotW = Math.max(1, w - PAD.left - PAD.right)
  const plotH = HAUTEUR - PAD.top - PAD.bottom
  const x = (k: number) => PAD.left + (n <= 1 ? plotW / 2 : (k / (n - 1)) * plotW)
  const y = (v: number) => PAD.top + plotH - ((v - echelle.lo) / (echelle.hi - echelle.lo)) * plotH
  const seauA = (clientX: number, gauche: number) => Math.max(0, Math.min(n - 1, Math.round(((clientX - gauche - PAD.left) / plotW) * (n - 1))))
  // Context lines first, so the series of the story sit on top.
  const ordre = [...series].sort((a, b) => Number(!!b.discret) - Number(!!a.discret))

  return (
    <div
      ref={ref}
      className={cn('relative outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-md', onSeau && 'cursor-pointer')}
      style={{ height: HAUTEUR }}
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' && i !== null && onSeau) onSeau(i); else clavier(e) }}
      // Read where the click itself lands: a tap has no pointer move before it.
      onClick={(e) => { if (onSeau && n > 0) onSeau(seauA(e.clientX, e.currentTarget.getBoundingClientRect().left)) }}
      onBlur={() => setI(null)}
      onPointerMove={(e) => setI(seauA(e.clientX, e.currentTarget.getBoundingClientRect().left))}
      onPointerLeave={() => setI(null)}
    >
      {w > 0 && n > 0 && (
        <svg width={w} height={HAUTEUR} role="img" aria-label={description(titre, series, axe)}>
          {/* A noted bucket: a grey band half a step each side of its point. */}
          {axe.notes?.map((note, k) => {
            if (!note) return null
            const pas = n <= 1 ? plotW : plotW / (n - 1)
            const g = Math.max(PAD.left, x(k) - pas / 2), d = Math.min(PAD.left + plotW, x(k) + pas / 2)
            return <rect key={k} x={g} y={PAD.top} width={Math.max(0, d - g)} height={plotH} fill="#E4E4E7" opacity={0.55} />
          })}
          <Grille ticks={echelle.ticks} y={y} largeur={w} unite={unite} />
          <AxeX axe={axe} x={x} largeur={w} />
          {i !== null && <line x1={x(i)} x2={x(i)} y1={PAD.top} y2={PAD.top + plotH} stroke="#A1A1AA" strokeWidth={1} />}
          {ordre.map((s) => <Trace key={s.cle} serie={s} x={x} y={y} base={PAD.top + plotH} enCours={axe.enCours} />)}
          {i !== null && ordre.map((s) => s.valeurs[i] != null && (
            <circle key={s.cle} cx={x(i)} cy={y(s.valeurs[i]!)} r={4} fill={s.couleur} stroke="#fff" strokeWidth={2} />
          ))}
        </svg>
      )}
      {i !== null && w > 0 && <Bulle series={series} axe={axe} i={i} gauche={x(i)} largeur={w} unite={unite} astuce={onSeau && astuce} />}
    </div>
  )
}

/** A nice scale from min to max. From 0 it is niceScale's; above 0 the
 *  bounds are rounded to the step of the span, so a band of 60-120 reads
 *  60 → 130 and not 0 → 150. */
function echelleEntre(min: number, max: number): { lo: number; hi: number; ticks: number[] } {
  if (min <= 0) return niceScale(0, max)
  const base = niceScale(0, Math.max(max - min, 1))
  const pas = base.ticks.length > 1 ? base.ticks[1] - base.ticks[0] : 1
  const lo = Math.floor(min / pas) * pas
  const hi = Math.max(lo + pas, Math.ceil(max / pas) * pas)
  const ticks: number[] = []
  for (let v = lo; v <= hi + pas / 2; v += pas) ticks.push(Math.round(v * 1000) / 1000)
  return { lo, hi, ticks }
}

/** A series' line: broken where a value is missing, its last segment faded
 *  when the last bucket is still running. Under an unbroken line, a wash of
 *  its colour that fades to the baseline: it only softens the chart, the line
 *  carries the values. */
function Trace({ serie, x, y, base, enCours }: { serie: Serie; x: (i: number) => number; y: (v: number) => number; base: number; enCours: boolean }) {
  const id = useId()
  const v = serie.valeurs
  const dernier = v.length - 1
  const fin = enCours ? dernier - 1 : dernier
  let d = ''
  let leve = true
  for (let k = 0; k <= fin; k++) {
    if (v[k] == null) { leve = true; continue }
    d += `${leve ? 'M' : 'L'}${x(k).toFixed(1)},${y(v[k]!).toFixed(1)}`
    leve = false
  }
  const epaisseur = serie.discret ? 1.25 : 2
  const queue = enCours && dernier >= 1 && v[dernier] != null && v[dernier - 1] != null
  const plein = fin >= 1 && v.slice(0, fin + 1).every((val) => val != null)
  return (
    <g>
      {plein && !serie.discret && (
        <>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={serie.couleur} stopOpacity={0.14} />
              <stop offset="100%" stopColor={serie.couleur} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={`${d}L${x(fin).toFixed(1)},${base}L${x(0).toFixed(1)},${base}Z`} fill={`url(#${id})`} stroke="none" />
        </>
      )}
      <path d={d} fill="none" stroke={serie.couleur} strokeWidth={epaisseur} strokeLinejoin="round" strokeLinecap="round" />
      {queue && <line x1={x(dernier - 1)} y1={y(v[dernier - 1]!)} x2={x(dernier)} y2={y(v[dernier]!)} stroke={serie.couleur} strokeWidth={epaisseur} strokeLinecap="round" opacity={0.35} />}
      {/* A lone point (one bucket, or a value between two gaps) would draw nothing as a path. */}
      {v.map((val, k) => val != null && v[k - 1] == null && v[k + 1] == null && (
        <circle key={k} cx={x(k)} cy={y(val)} r={3} fill={serie.couleur} opacity={enCours && k === dernier ? 0.35 : 1} />
      ))}
    </g>
  )
}

// ── Stacked columns ───────────────────────────────────────

/** How a whole splits over time: one column per bucket, the series stacked
 *  from the baseline in their given order, a surface gap between segments. */
export function Colonnes({ titre, series, axe, unite, onSegment, astuce }: {
  titre: string; series: Serie[]; axe: Axe; unite: string
  /** A click on a segment: its bucket and its series. The whole slot answers
   *  at the segment's height, not the thin column alone. */
  onSegment?: (i: number, cle: string) => void
  astuce?: string
}) {
  const { w, ref } = useTaille()
  const HAUTEUR = useHauteur()
  const n = axe.courts.length
  const { i, setI, clavier } = useSurvol(n)
  const totaux = Array.from({ length: n }, (_, k) => series.reduce((t, s) => t + (s.valeurs[k] ?? 0), 0))
  const echelle = useMemo(() => niceScale(0, Math.max(1, ...totaux)), [totaux.join(',')])  // eslint-disable-line react-hooks/exhaustive-deps
  const plotW = Math.max(1, w - PAD.left - PAD.right)
  const plotH = HAUTEUR - PAD.top - PAD.bottom
  const bande = plotW / Math.max(1, n)
  const large = Math.max(1, Math.min(24, bande - 2))
  const x = (k: number) => PAD.left + bande * (k + 0.5)
  const y = (v: number) => PAD.top + plotH - (v / echelle.hi) * plotH
  const base = PAD.top + plotH
  // The series under the pointer, in the hovered bucket.
  const [vise, setVise] = useState<string | null>(null)
  const segmentA = (k: number, py: number): string | null => {
    const v = ((base - py) / plotH) * echelle.hi
    if (v < 0) return null
    let cumul = 0
    for (const s of series) {
      cumul += s.valeurs[k] ?? 0
      if (v <= cumul && (s.valeurs[k] ?? 0) > 0) return s.cle
    }
    return null
  }

  /** The bucket and the segment under a pointer event. */
  const sous = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const cadre = e.currentTarget.getBoundingClientRect()
    const k = Math.max(0, Math.min(n - 1, Math.floor((e.clientX - cadre.left - PAD.left) / bande)))
    return { k, cle: segmentA(k, e.clientY - cadre.top) }
  }

  return (
    <div
      ref={ref}
      className={cn('relative outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-md', onSegment && vise && 'cursor-pointer')}
      style={{ height: HAUTEUR }}
      tabIndex={0}
      onKeyDown={clavier}
      // Read where the click itself lands: a tap has no pointer move before it.
      onClick={(e) => {
        if (!onSegment) return
        const { k, cle } = sous(e)
        if (cle) onSegment(k, cle)
      }}
      onBlur={() => { setI(null); setVise(null) }}
      onPointerMove={(e) => {
        const { k, cle } = sous(e)
        setI(k)
        if (onSegment) setVise(cle)
      }}
      onPointerLeave={() => { setI(null); setVise(null) }}
    >
      {w > 0 && n > 0 && (
        <svg width={w} height={HAUTEUR} role="img" aria-label={description(titre, series, axe)}>
          <Grille ticks={echelle.ticks} y={y} largeur={w} unite={unite} />
          <AxeX axe={axe} x={x} largeur={w} />
          {/* The hovered bucket's band: the whole slot answers, not the thin column. */}
          {i !== null && <rect x={PAD.left + bande * i} y={PAD.top} width={bande} height={plotH} fill="#F4F4F5" />}
          {totaux.map((_, k) => {
            let cumul = 0
            const presentes = series.filter((s) => (s.valeurs[k] ?? 0) > 0)
            return (
              <g key={k} opacity={axe.enCours && k === n - 1 ? 0.45 : 1}>
                {presentes.map((s, rang) => {
                  const bas = y(cumul)
                  cumul += s.valeurs[k] ?? 0
                  const haut = y(cumul)
                  // The surface gap between two segments, where the segment is tall enough to spare it.
                  const h = Math.max(1, bas - haut - (rang > 0 && bas - haut > 3 ? 2 : 0))
                  const sommet = rang === presentes.length - 1
                  // The segment a click would open stands out of its column.
                  const estompe = k === i && vise !== null && vise !== s.cle
                  return <path key={s.cle} d={colonne(x(k) - large / 2, haut, large, h, sommet ? Math.min(4, large / 2, h) : 0)} fill={s.couleur} opacity={estompe ? 0.4 : 1} />
                })}
              </g>
            )
          })}
          <line x1={PAD.left} x2={w - PAD.right} y1={base} y2={base} stroke="#D4D4D8" strokeWidth={1} />
        </svg>
      )}
      {i !== null && w > 0 && <Bulle series={series} axe={axe} i={i} gauche={x(i)} largeur={w} total={series.length > 1} unite={unite} astuce={onSegment && astuce} vise={onSegment ? vise : undefined} />}
    </div>
  )
}

/** A column segment: square at its base, rounded at the data end when `r` > 0. */
function colonne(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

// ── Ranked bars ───────────────────────────────────────────

/** Magnitude across many classes: one bar per class, largest first, one hue,
 *  the value at the tip. Plain HTML: every name and figure is text. */
export function BarresClassees({ lignes, unite, couleur = PALETTE[0], echelle, onLigne, astuce }: {
  lignes: { cle: string; nom: string; valeur: number; contexte?: boolean }[]
  unite: string
  couleur?: string
  /** A click on a row. */
  onLigne?: (cle: string) => void
  astuce?: string
  /** The value a full bar stands for, when several lists share one scale. */
  echelle?: number
}) {
  const max = Math.max(1, echelle ?? 0, ...lignes.map((l) => l.valeur))
  if (!lignes.length) return <p className="text-xs text-muted-foreground">Rien sur la période.</p>
  return (
    <ul className="space-y-1.5">
      {lignes.map((l) => (
        <li
          key={l.cle}
          title={`${l.nom} : ${fmtNum(l.valeur)} ${unite}${onLigne && astuce ? `. ${astuce}` : ''}`}
          {...(onLigne && {
            role: 'button', tabIndex: 0,
            onClick: () => onLigne(l.cle),
            onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onLigne(l.cle) } },
          })}
          className={cn(
            'grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-xs',
            onLigne && 'cursor-pointer rounded-sm outline-none transition-opacity hover:opacity-75 focus-visible:ring-2 focus-visible:ring-accent/50',
          )}
        >
          <span className={cn('truncate', l.contexte ? 'text-muted-foreground' : 'text-foreground')}>{l.nom}</span>
          <span className="h-2.5 rounded-full" style={{ width: `${Math.max(0.5, (l.valeur / max) * 100)}%`, backgroundColor: l.contexte ? GRIS : couleur }} />
          <span className="tabular-nums text-foreground">{fmtNum(l.valeur)}</span>
        </li>
      ))}
    </ul>
  )
}

// ── A whole in a few parts ────────────────────────────────

export interface Part {
  cle: string; nom: string; detail?: string; valeur: number; couleur: string
  /** Opens nothing, even when the others do. */
  fige?: boolean
}

const DONUT = { taille: 168, dehors: 80, dedans: 52 }

/** A point of the ring: `a` is a share of the turn, from the top, clockwise. */
const sur = (rayon: number, a: number) => {
  const c = DONUT.taille / 2
  return `${(c + rayon * Math.sin(2 * Math.PI * a)).toFixed(2)} ${(c - rayon * Math.cos(2 * Math.PI * a)).toFixed(2)}`
}

/** A donut and, beside it, the legend that carries the figures: each part's
 *  name, count and share. The parts keep the order they are given in (colour
 *  and place follow the part, never its rank). Hovering a part or its legend
 *  row brings it forward. With `onPart`, a part opens: its ring sector and its
 *  legend row are buttons, the row says so with a chevron.
 *
 *  `lignes`: the legend's own rows when it says more than the ring draws (a
 *  ring part that folds several of them: each such row names it in `dans`, and
 *  is lit with it). A row opens with its own key. */
export function Camembert({ parts, lignes, unite, onPart, astuce }: {
  parts: Part[]; lignes?: (Part & { dans?: string })[]; unite: string; onPart?: (cle: string) => void; astuce?: string
}) {
  const [survol, setSurvol] = useState<string | null>(null)
  const hauteur = useHauteur()
  const total = parts.reduce((t, p) => t + p.valeur, 0)
  if (!total) return <p className="text-xs text-muted-foreground">Rien sur la période.</p>
  const { taille, dehors, dedans } = DONUT
  const rangs: (Part & { dans?: string })[] = lignes ?? parts
  // Rows of one line are packed: a long legend has to fit beside the charts.
  const dense = !rangs.some((p) => p.detail)
  // The ring takes the height its legend leaves beside the charts; its drawing keeps its own units.
  const cote = Math.round(Math.min(300, Math.max(taille, hauteur - rangs.length * (dense ? 29 : 53) - 10)))
  const part = (v: number) => `${fmtNum((v / total) * 100)} %`
  let cumul = 0
  const secteurs = parts.filter((p) => p.valeur > 0).map((p) => {
    const a0 = cumul / total
    cumul += p.valeur
    return { ...p, a0, a1: cumul / total }
  })
  return (
    <div className="flex flex-col items-center gap-4">
      <svg
        width={cote} height={cote} viewBox={`0 0 ${taille} ${taille}`} className="flex-shrink-0" role="img"
        aria-label={`${fmtNum(total)} ${unite} : ${parts.map((p) => `${p.nom} ${part(p.valeur)}`).join(', ')}`}
      >
        {secteurs.map((s) => {
          const estompe = survol !== null && survol !== s.cle
          const commun = {
            opacity: estompe ? 0.35 : 1,
            className: cn('transition-opacity', onPart && !s.fige && 'cursor-pointer'),
            onMouseEnter: () => setSurvol(s.cle),
            onMouseLeave: () => setSurvol(null),
            onClick: onPart && !s.fige ? () => onPart(s.cle) : undefined,
          }
          const bulle = <title>{`${s.nom} : ${fmtNum(s.valeur)} ${unite} (${part(s.valeur)})`}</title>
          // One part holds everything: an arc from a point to itself draws nothing.
          if (s.a1 - s.a0 > 0.9999) {
            return (
              <circle key={s.cle} cx={taille / 2} cy={taille / 2} r={(dehors + dedans) / 2} fill="none" stroke={s.couleur} strokeWidth={dehors - dedans} {...commun}>
                {bulle}
              </circle>
            )
          }
          const grand = s.a1 - s.a0 > 0.5 ? 1 : 0
          return (
            <path
              key={s.cle}
              d={`M ${sur(dehors, s.a0)} A ${dehors} ${dehors} 0 ${grand} 1 ${sur(dehors, s.a1)} L ${sur(dedans, s.a1)} A ${dedans} ${dedans} 0 ${grand} 0 ${sur(dedans, s.a0)} Z`}
              fill={s.couleur}
              // The 2 px surface gap between two parts.
              stroke="white" strokeWidth={2} strokeLinejoin="round"
              {...commun}
            >
              {bulle}
            </path>
          )
        })}
        <text x={taille / 2} y={taille / 2 - 2} textAnchor="middle" className="fill-foreground font-heading font-bold" fontSize={22}>{fmtNum(total)}</text>
        <text x={taille / 2} y={taille / 2 + 16} textAnchor="middle" className="fill-muted-foreground" fontSize={11}>{unite}</text>
      </svg>
      <ul className="w-full divide-y divide-border/60">
        {rangs.map((p) => (
          <li
            key={p.cle}
            onMouseEnter={() => setSurvol(p.dans ?? p.cle)}
            onMouseLeave={() => setSurvol(null)}
            {...(onPart && p.valeur > 0 && !p.fige && {
              role: 'button', tabIndex: 0, title: astuce,
              onClick: () => onPart(p.cle),
              onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPart(p.cle) } },
            })}
            className={cn(
              'grid items-center gap-3 transition-opacity', dense ? 'py-1' : 'py-2',
              onPart ? 'grid-cols-[auto_minmax(0,1fr)_auto_3.5rem_auto]' : 'grid-cols-[auto_minmax(0,1fr)_auto_3.5rem]',
              onPart && p.valeur > 0 && !p.fige && 'group cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-sm',
              survol !== null && survol !== (p.dans ?? p.cle) && 'opacity-50',
            )}
          >
            <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: p.couleur }} />
            <div className="min-w-0">
              <p className="text-sm text-foreground truncate">{p.nom}</p>
              {p.detail && <p className="text-xs text-muted-foreground truncate">{p.detail}</p>}
            </div>
            <span className="text-sm font-semibold tabular-nums text-foreground">{fmtNum(p.valeur)}</span>
            <span className="text-right text-xs tabular-nums text-muted-foreground">{part(p.valeur)}</span>
            {onPart && <ChevronRight className={cn('h-3.5 w-3.5 text-muted-foreground/50 transition-colors group-hover:text-accent', (!p.valeur || p.fige) && 'invisible')} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

function useTaille() {
  const [ref, taille] = useElementSize<HTMLDivElement>()
  return { w: taille.w, ref }
}
