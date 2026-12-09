// Tricobot « Faire le planning » on Atelier › Planning (LIVA #1296).
//
// The agent « Planning atelier » (MPS API lib/agents/planning-atelier/) never
// runs on its own: Isa asks for an empty week here, with her instructions of
// the moment, Tricobot writes the week into the grid, she corrects in place and
// closes it with « Valider le planning ». What she changed (computed by the
// API) and her why is Tricobot's retour; a week never validated counts as a
// réussite.
//
// Three pieces: the toolbar button, the dialog asking for instructions, and the
// band above the grid (Tricobot's explanation until validated, then a one-line
// verdict).
//
// « Ajuster le planning » (LIVA #1444): on a week that already has créneaux,
// Tricobot starts from the week as it stands and PROPOSES the changes Isa's why,
// an arrêt de travail recorded in RH or a desiderata require, from tomorrow on.
// Nothing is written until she answers: Accepter, Modifier (accept, then
// retouch by hand: « Valider le planning » asks why), Demander autre chose or
// Refuser (both with her why). The proposal shows in the grid meanwhile.
// When the code itself sees the week is wrong (someone planned on an arrêt or
// a whole desiderata absence), a red line says so and offers the proposal.

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, AlertTriangle, Check, CheckCircle2, Loader2, MessageSquare, Pencil, Stethoscope, X } from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { TricobotMascot } from '@/components/icons/TricobotMascot'

// ── Types (mirror ETM/apps/api/src/routes/planning-atelier.ts « Tricobot ») ──

type EquipeCode = 'M' | 'A' | 'N'

export interface TricobotRun {
  id: string
  createdAt: string
  lancePar: string | null
  instructions: string
  explication: string
  attention: string[]
  nbCreneaux: number
  equipes: Array<{ equipe: EquipeCode; prenoms: string[] }>
  evaluation: { note: 'reussite' | 'echec'; commentaire: string; par: string; le: string } | null
  /** What changed since Tricobot wrote the week (empty = kept as is). */
  ecarts: string[]
  /** The arrêts de travail Tricobot read from RH for this week. */
  arrets: ArretVu[]
  /** Set when this run adjusted a planned week: what it changed, from which day. */
  ajustement: { premier: string; changements: string[] } | null
}

/** An arrêt de travail of a bonnetier linked to his RH fiche (dates only). */
export interface ArretVu {
  /** Absent on runs stored before 2026-12-09. */
  IDbonnetier?: number
  prenom: string
  du: string // YYYY-MM-DD
  au: string
}

export interface TricobotSemaine {
  mode: 'off' | 'essai' | 'actif'
  derniereInstruction: string
  /** The week's arrêts de travail read from RH (what Tricobot will see). */
  arrets: ArretVu[]
  run: TricobotRun | null
  /** An adjustment waiting for Isa's answer (nothing written yet). */
  proposition: PropositionVue | null
  /** What makes the planned week wrong now, seen by the code: red, to adjust. */
  conflits: string[]
}

/** A cell the proposal changes: the créneau before (null = none) and after (null = removed). */
export interface CelluleProposee {
  IDbonnetier: number
  date: string
  avant: { debut: string; fin: string } | null
  apres: { debut: string; fin: string } | null
}

export type PropositionVue = TricobotRun & { cellules: CelluleProposee[] }

const EQUIPE_LABEL: Record<EquipeCode, string> = { M: 'Matin', A: 'Après-midi', N: 'Nuit' }

export const tricobotKey = (semaine: string) => ['atelier-tricobot', semaine]

export function useTricobotSemaine(semaine: string) {
  return useQuery<TricobotSemaine>({
    queryKey: tricobotKey(semaine),
    queryFn: () => apiFetch(`/planning-atelier/tricobot?semaine=${semaine}`),
  })
}

function messageDe(e: unknown): string {
  const body = (e as { body?: { message?: string } })?.body
  return body?.message ?? (e instanceof Error ? e.message : 'Erreur')
}

const fmtJour = (ymd: string) => new Date(`${ymd}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' })

/** « Marie du lun. 07/12 au ven. 11/12 » */
export function arretTexte(a: ArretVu): string {
  return a.du === a.au ? `${a.prenom} le ${fmtJour(a.du)}` : `${a.prenom} du ${fmtJour(a.du)} au ${fmtJour(a.au)}`
}

function fmtDateHeure(iso: string): string {
  return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** Tricobot speaks for himself — mascot + bubble (same as SousTraitantsPoint's TricobotBulle). */
function TricobotBulle({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <div className="flex items-end gap-3">
      <TricobotMascot className="h-14 w-14 -mb-1 flex-shrink-0" />
      <div className="relative min-w-0 flex-1 rounded-xl rounded-bl-none border border-accent/30 bg-accent/10 px-3 py-2">
        <p className="text-sm font-semibold">{titre}</p>
        <div className="text-sm text-foreground/80">{children}</div>
      </div>
    </div>
  )
}

// ── Toolbar button ───────────────────────────────────────

export function FairePlanningBouton({ onClick, ajuster = false }: { onClick: () => void; ajuster?: boolean }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-9 pl-1.5"
      onClick={onClick}
      title={ajuster ? 'Demander à Tricobot d’ajuster cette semaine à ce qui a changé' : 'Demander à Tricobot de préparer cette semaine'}
    >
      <TricobotMascot className="h-6 w-6 mr-1" />
      {ajuster ? 'Ajuster le planning' : 'Faire le planning'}
    </Button>
  )
}

// ── « Faire le planning » dialog ─────────────────────────

export function FairePlanningDialog({
  open,
  semaine,
  numeroSemaine,
  derniereInstruction,
  nbDesiderata,
  arrets,
  ajuster = false,
  onClose,
  onDone,
}: {
  open: boolean
  /** The grid week's Sunday. */
  semaine: string
  numeroSemaine: number
  derniereInstruction: string
  nbDesiderata: number
  arrets: ArretVu[]
  /** « Ajuster le planning »: the week has créneaux, Tricobot adjusts it. */
  ajuster?: boolean
  onClose: () => void
  onDone: () => void
}) {
  const [instructions, setInstructions] = useState('')
  const [error, setError] = useState<string | null>(null)
  // « Faire »: prefilled with the last instructions, what stays true carries
  // over. « Ajuster »: empty, those are already in the week; Isa says what changed.
  useEffect(() => {
    if (open) {
      setInstructions(ajuster ? '' : derniereInstruction)
      setError(null)
    }
  }, [open, derniereInstruction, ajuster])

  const lancer = useMutation({
    mutationFn: () =>
      apiFetch<TricobotRun>('/planning-atelier/tricobot', {
        method: 'POST',
        body: JSON.stringify({ semaine, instructions: instructions.trim(), ...(ajuster ? { ajuster: true } : {}) }),
      }),
    onSuccess: onDone,
    onError: (e) => setError(messageDe(e)),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !lancer.isPending) onClose() }}>
      <DialogContent className="max-w-lg" onClose={() => { if (!lancer.isPending) onClose() }}>
        <DialogHeader>
          <DialogTitle>
            {ajuster ? 'Ajuster le planning' : 'Faire le planning'} — semaine {numeroSemaine}
          </DialogTitle>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          {ajuster ? (
            <TricobotBulle titre="Pourquoi ajuster la semaine ?">
              Je repars du planning tel qu’il est et je te propose seulement ce qui doit changer, à partir de demain.
              Rien n’est écrit avant que tu acceptes.
              {nbDesiderata > 0 && ` Je tiens compte des ${nbDesiderata} desiderata de la semaine.`}
            </TricobotBulle>
          ) : (
            <TricobotBulle titre="Je prépare la semaine ?">
              Je continue le roulement des dernières semaines
              {nbDesiderata > 0
                ? ` et je tiens compte des ${nbDesiderata} desiderata de la semaine`
                : ' (aucun desiderata cette semaine)'}
              . Dis-moi ce qui change : je ne devine pas une équipe de nuit ni un passage en 8 h.
            </TricobotBulle>
          )}
          {arrets.length > 0 && <ArretsLigne arrets={arrets} prefixe="Je vois dans RH, et je ne planifie pas :" />}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {ajuster ? 'Pourquoi ajuster' : 'Consignes pour cette semaine'}
            </label>
            <textarea
              rows={4}
              autoFocus
              maxLength={2000}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              disabled={lancer.isPending}
              placeholder={
                ajuster
                  ? 'Ex. : baisse d’activité, Anaïs de 13 h à 20 h toute la semaine au lieu de 14 h à 21 h.'
                  : 'Ex. : on remet une équipe de nuit, journées de 8 h ; Olivier en congés.'
              }
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-y"
            />
            <p className="text-[11px] text-muted-foreground">
              {ajuster
                ? 'Obligatoire : Tricobot ne change que ce que ta raison, les arrêts et les desiderata imposent.'
                : 'Vide : il continue comme les semaines précédentes.'}
            </p>
          </div>
          {error && (
            <p className="text-sm text-destructive flex items-start gap-1.5">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose} disabled={lancer.isPending}>
            Annuler
          </Button>
          <Button onClick={() => lancer.mutate()} disabled={lancer.isPending || (ajuster && !instructions.trim())}>
            {lancer.isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
            {lancer.isPending
              ? ajuster
                ? 'Tricobot prépare sa proposition…'
                : 'Tricobot prépare la semaine…'
              : ajuster
                ? 'Voir la proposition'
                : 'Faire le planning'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The week's arrêts de travail, in one neutral line: nothing for Malterre to
 *  do (RH recorded it, Tricobot takes it into account). */
function ArretsLigne({ arrets, prefixe }: { arrets: ArretVu[]; prefixe: string }) {
  return (
    <p className="text-xs text-muted-foreground flex items-start gap-1.5">
      <Stethoscope className="h-3.5 w-3.5 flex-shrink-0 mt-px" />
      <span>
        {prefixe} <span className="text-foreground">{arrets.map(arretTexte).join(' · ')}</span>
      </span>
    </p>
  )
}

// ── Red line: the planned week is wrong now ──────────────

/** Red (Vincent's rule): Malterre must act, someone absent is still planned.
 *  Each line says what to do; the button asks Tricobot for his proposal. */
export function ConflitsLigne({ semaine, conflits }: { semaine: string; conflits: string[] }) {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const proposer = useMutation({
    mutationFn: () =>
      apiFetch<PropositionVue>('/planning-atelier/tricobot', {
        method: 'POST',
        body: JSON.stringify({ semaine, instructions: '', ajuster: true }),
      }),
    onSuccess: () => {
      setError(null)
      queryClient.invalidateQueries({ queryKey: tricobotKey(semaine) })
    },
    onError: (e) => setError(messageDe(e)),
  })
  return (
    <div className="flex-shrink-0 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 flex items-center gap-3">
      <AlertCircle className="h-4 w-4 flex-shrink-0 text-destructive" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {conflits.map((c) => (
          <p key={c} className="text-sm text-destructive">{c}</p>
        ))}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
      <Button size="sm" variant="outline" className="h-8 pl-1 flex-shrink-0" disabled={proposer.isPending} onClick={() => proposer.mutate()}>
        {proposer.isPending ? <Loader2 className="h-3.5 w-3.5 mx-1.5 animate-spin" /> : <TricobotMascot className="h-6 w-6 mr-1" />}
        {proposer.isPending ? 'Tricobot prépare sa proposition…' : 'Voir la proposition de Tricobot'}
      </Button>
    </div>
  )
}

// ── Band of a proposal waiting for Isa ───────────────────

type Reponse = 'refuser' | 'redemander'

export function PropositionBandeau({ semaine, proposition }: { semaine: string; proposition: PropositionVue }) {
  const queryClient = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [reponse, setReponse] = useState<Reponse | null>(null)
  const done = () => {
    setError(null)
    setReponse(null)
    queryClient.invalidateQueries({ queryKey: ['atelier-planning'] })
    queryClient.invalidateQueries({ queryKey: ['atelier-tricobot'] })
  }
  const accepter = useMutation({
    mutationFn: (modifier: boolean) =>
      apiFetch(`/planning-atelier/tricobot/${proposition.id}/accepter`, { method: 'POST', body: JSON.stringify({ modifier }) }),
    onSuccess: done,
    onError: (e) => setError(messageDe(e)),
  })
  const repondre = useMutation({
    mutationFn: ({ r, pourquoi }: { r: Reponse; pourquoi: string }) =>
      apiFetch(`/planning-atelier/tricobot/${proposition.id}/${r}`, { method: 'POST', body: JSON.stringify({ pourquoi }) }),
    onSuccess: done,
    onError: (e) => setError(messageDe(e)),
  })
  const busy = accepter.isPending || repondre.isPending
  const changements = proposition.ajustement?.changements ?? []

  return (
    <div className="flex-shrink-0 rounded-lg border border-accent/40 bg-accent/[0.08] p-3 flex items-start gap-3">
      <TricobotMascot className="h-12 w-12 flex-shrink-0" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-baseline gap-2 flex-wrap">
          <p className="text-sm font-semibold">Tricobot propose un ajustement</p>
          <p className="text-[11px] text-muted-foreground">
            le {fmtDateHeure(proposition.createdAt)}
            {proposition.lancePar ? ` à la demande de ${proposition.lancePar}` : ''} · rien n’est encore écrit
          </p>
        </div>
        {proposition.instructions && (
          <p className="text-[11px] text-muted-foreground">Pourquoi : « {proposition.instructions} »</p>
        )}
        {proposition.explication && <p className="text-sm text-foreground/80">{proposition.explication}</p>}
        {changements.length === 0 ? (
          <p className="text-xs text-muted-foreground">Rien n’a besoin de changer.</p>
        ) : (
          <div className="text-xs space-y-0.5">
            {changements.map((c) => (
              <p key={c} className="tabular-nums">{c}</p>
            ))}
          </div>
        )}
        {proposition.arrets.length > 0 && <ArretsLigne arrets={proposition.arrets} prefixe="Arrêts de travail (RH) :" />}
        {proposition.attention.length > 0 && (
          <ul className="space-y-0.5">
            {proposition.attention.map((a) => (
              <li key={a} className="text-xs text-amber-800 flex items-start gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-px" />
                {a}
              </li>
            ))}
          </ul>
        )}
        {error && !reponse && <p className="text-xs text-destructive">{error}</p>}
      </div>
      <div className="flex-shrink-0 flex flex-col items-stretch gap-1 w-48">
        <Button size="sm" disabled={busy} onClick={() => accepter.mutate(false)}>
          {accepter.isPending && !accepter.variables ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1.5" />}
          Accepter
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          title="Accepter la proposition, puis la retoucher dans la grille : « Valider le planning » te demandera pourquoi"
          onClick={() => accepter.mutate(true)}
        >
          {accepter.isPending && accepter.variables ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Pencil className="h-3.5 w-3.5 mr-1.5" />}
          Modifier
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => { setError(null); setReponse('redemander') }}>
          <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
          Demander autre chose
        </Button>
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => { setError(null); setReponse('refuser') }}>
          <X className="h-3.5 w-3.5 mr-1.5" />
          Refuser
        </Button>
      </div>
      <PourquoiDialog
        reponse={reponse}
        isPending={repondre.isPending}
        error={error}
        onClose={() => { if (!repondre.isPending) setReponse(null) }}
        onConfirm={(pourquoi) => reponse && repondre.mutate({ r: reponse, pourquoi })}
      />
    </div>
  )
}

/** One question: why refuse, or what else to ask. */
function PourquoiDialog({
  reponse,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  reponse: Reponse | null
  isPending: boolean
  error: string | null
  onClose: () => void
  onConfirm: (pourquoi: string) => void
}) {
  const [pourquoi, setPourquoi] = useState('')
  useEffect(() => {
    if (reponse) setPourquoi('')
  }, [reponse])
  const redemander = reponse === 'redemander'
  return (
    <Dialog open={reponse !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg" onClose={onClose}>
        <DialogHeader>
          <DialogTitle>{redemander ? 'Demander autre chose à Tricobot' : 'Refuser la proposition'}</DialogTitle>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          <TricobotBulle titre={redemander ? 'Qu’est-ce que je dois changer ?' : 'Pourquoi tu la refuses ?'}>
            {redemander
              ? 'Je refais ma proposition en partant de ta remarque, et je m’en souviens pour la suite.'
              : 'Le planning reste tel qu’il est. Je m’en sers pour mieux proposer la prochaine fois.'}
          </TricobotBulle>
          <textarea
            rows={3}
            autoFocus
            maxLength={2000}
            value={pourquoi}
            onChange={(e) => setPourquoi(e.target.value)}
            disabled={isPending}
            placeholder={
              redemander
                ? 'Ex. : va plus loin, mets aussi Daunovan de 13 h à 20 h pour garder le binôme.'
                : 'Ex. : Marie revient finalement jeudi, on garde la semaine.'
            }
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-y"
          />
          {error && (
            <p className="text-sm text-destructive flex items-start gap-1.5">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose} disabled={isPending}>
            Annuler
          </Button>
          <Button
            variant={redemander ? 'default' : 'destructive'}
            disabled={isPending || !pourquoi.trim()}
            onClick={() => onConfirm(pourquoi.trim())}
          >
            {isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
            {redemander ? (isPending ? 'Tricobot refait sa proposition…' : 'Demander') : 'Refuser'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Band above the grid ──────────────────────────────────

export function TricobotBandeau({ semaine, run }: { semaine: string; run: TricobotRun }) {
  const queryClient = useQueryClient()
  const [validerOpen, setValiderOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const valider = useMutation({
    mutationFn: (commentaire: string) =>
      apiFetch<TricobotRun>(`/planning-atelier/tricobot/${run.id}/valider`, {
        method: 'POST',
        body: JSON.stringify({ commentaire }),
      }),
    onSuccess: () => {
      setValiderOpen(false)
      setError(null)
      queryClient.invalidateQueries({ queryKey: tricobotKey(semaine) })
    },
    onError: (e) => setError(messageDe(e)),
  })

  const auteur = `${run.ajustement ? 'Ajusté' : 'Préparé'} par Tricobot le ${fmtDateHeure(run.createdAt)}${run.lancePar ? ` à la demande de ${run.lancePar}` : ''}`

  // Validated: one line, the verdict.
  if (run.evaluation) {
    const corrige = run.evaluation.note === 'echec'
    return (
      <div
        className={cn(
          'flex-shrink-0 rounded-md border px-2.5 py-1.5 text-xs flex items-start gap-1.5',
          corrige ? 'border-destructive/30 bg-destructive/5' : 'border-emerald-500/30 bg-emerald-500/5',
        )}
      >
        <TricobotMascot className="h-4 w-4 mt-px" />
        <span className="min-w-0 flex-1">
          {corrige ? (
            <>
              <span className="font-semibold text-destructive">Tricobot corrigé</span>
              {run.evaluation.commentaire && <span className="text-foreground"> — {run.evaluation.commentaire}</span>}
            </>
          ) : (
            <span className="font-semibold text-emerald-700">
              {run.ajustement ? 'Ajustement de Tricobot accepté tel quel' : 'Planning de Tricobot validé tel quel'}
            </span>
          )}
          <span className="text-muted-foreground"> · {run.evaluation.par}, le {fmtDateHeure(run.evaluation.le)}</span>
        </span>
        {run.ecarts.length > 0 && !corrige && (
          // Changed after a « tel quel » validation: offer to validate again.
          <button type="button" className="flex-shrink-0 text-accent hover:underline" onClick={() => setValiderOpen(true)}>
            Modifié depuis — revalider
          </button>
        )}
        <ValiderPlanningDialog
          open={validerOpen}
          ecarts={run.ecarts}
          isPending={valider.isPending}
          error={error}
          onClose={() => setValiderOpen(false)}
          onConfirm={(c) => valider.mutate(c)}
        />
      </div>
    )
  }

  return (
    <div className="flex-shrink-0 rounded-lg border border-accent/30 bg-accent/[0.06] p-3 flex items-start gap-3">
      <TricobotMascot className="h-12 w-12 flex-shrink-0" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-baseline gap-2 flex-wrap">
          <p className="text-sm font-semibold">{run.ajustement ? 'Planning ajusté par Tricobot' : 'Planning préparé par Tricobot'}</p>
          <p className="text-[11px] text-muted-foreground">{auteur}</p>
        </div>
        {run.equipes.length > 0 && (
          <p className="text-xs">
            {run.equipes.map((g, i) => (
              <span key={g.equipe}>
                {i > 0 && <span className="text-muted-foreground"> · </span>}
                <span className="font-medium">{EQUIPE_LABEL[g.equipe]}</span> : {g.prenoms.join(', ')}
              </span>
            ))}
          </p>
        )}
        {run.explication && <p className="text-sm text-foreground/80">{run.explication}</p>}
        {run.ajustement && (
          <div className="text-xs">
            {run.ajustement.changements.length === 0 ? (
              <p className="text-muted-foreground">Rien n’avait besoin de changer.</p>
            ) : (
              <details>
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                  {run.ajustement.changements.length} créneau{run.ajustement.changements.length > 1 ? 'x' : ''} changé
                  {run.ajustement.changements.length > 1 ? 's' : ''}
                </summary>
                <div className="mt-1 space-y-0.5">
                  {run.ajustement.changements.map((c) => (
                    <p key={c} className="tabular-nums">{c}</p>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
        {run.arrets.length > 0 && <ArretsLigne arrets={run.arrets} prefixe="Arrêts de travail (RH) :" />}
        {run.attention.length > 0 && (
          <ul className="space-y-0.5">
            {run.attention.map((a) => (
              <li key={a} className="text-xs text-amber-800 flex items-start gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-px" />
                {a}
              </li>
            ))}
          </ul>
        )}
        {run.instructions && (
          <p className="text-[11px] text-muted-foreground">Consignes données : « {run.instructions} »</p>
        )}
      </div>
      <div className="flex-shrink-0 flex flex-col items-end gap-1">
        <Button
          size="sm"
          disabled={valider.isPending}
          onClick={() => {
            setError(null)
            // Kept as is: validate at once. Changed: ask why first.
            if (run.ecarts.length === 0) valider.mutate('')
            else setValiderOpen(true)
          }}
        >
          {valider.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
          Valider le planning
        </Button>
        <p className="text-[11px] text-muted-foreground">
          {run.ecarts.length === 0
            ? 'Aucune modification pour l’instant'
            : `${run.ecarts.length} créneau${run.ecarts.length > 1 ? 'x' : ''} modifié${run.ecarts.length > 1 ? 's' : ''}`}
        </p>
        {error && !validerOpen && <p className="text-[11px] text-destructive max-w-56 text-right">{error}</p>}
      </div>
      <ValiderPlanningDialog
        open={validerOpen}
        ecarts={run.ecarts}
        isPending={valider.isPending}
        error={error}
        onClose={() => setValiderOpen(false)}
        onConfirm={(c) => valider.mutate(c)}
      />
    </div>
  )
}

// ── « Valider le planning » after corrections ────────────

function ValiderPlanningDialog({
  open,
  ecarts,
  isPending,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean
  ecarts: string[]
  isPending: boolean
  error: string | null
  onClose: () => void
  onConfirm: (commentaire: string) => void
}) {
  const [commentaire, setCommentaire] = useState('')
  useEffect(() => {
    if (open) setCommentaire('')
  }, [open])
  const n = ecarts.length
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg" onClose={onClose}>
        <DialogHeader>
          <DialogTitle>Former Tricobot — valider le planning</DialogTitle>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          <TricobotBulle titre={n > 0 ? `Tu as changé ${n} créneau${n > 1 ? 'x' : ''}` : 'Rien n’a changé'}>
            {n > 0
              ? 'Dis-moi pourquoi : je m’en sers pour mieux faire le planning la prochaine fois.'
              : 'Je note que mon planning était bon.'}
          </TricobotBulle>
          {n > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-lg border bg-zinc-100/80 p-2 space-y-1 scrollbar-transparent">
              {ecarts.map((e) => (
                <p key={e} className="text-xs tabular-nums">{e}</p>
              ))}
            </div>
          )}
          {n > 0 && (
            <textarea
              rows={3}
              autoFocus
              maxLength={2000}
              value={commentaire}
              onChange={(e) => setCommentaire(e.target.value)}
              placeholder="Ex. : les binômes n’étaient ensemble que depuis 2 semaines ; Marie ne fait pas de nuit."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-y"
            />
          )}
          {error && (
            <p className="text-sm text-destructive flex items-start gap-1.5">
              <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={isPending || (n > 0 && !commentaire.trim())} onClick={() => onConfirm(commentaire.trim())}>
            {isPending && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
            {n > 0 ? 'Envoyer à Tricobot et valider' : 'Valider'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
