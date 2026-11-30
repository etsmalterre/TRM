// Clients › Commandes (TRM) — port of the legacy WinDev "Tricotage Malterre >
// Commandes" window (FI_Commande_TRMV2).
//
// Layout is the "Fiche" 3-panel master-detail (mps_designer §4): order list on
// the left, the order's lines in the centre, header info on the right. Clicking
// a line opens the contained drawer (§31) that replaces the legacy "Progression"
// panel and carries its four tabs — Affectation, Stock de fil, Ordre de
// fabrication, Expédition.
//
// TRM sells what its own machines knit, so a line is followed through
// PRODUCTION rather than through stock reservation the way the ETM screen's
// lines are. "Produit" is the weight the OFs actually dropped; the gauge and
// the phase pill both read off it.
//
// A RECTILIGNE line (cols / bandes off the flat machine, in pieces) has no OF
// and no roll: it is followed by what was DELIVERED, a count typed at « Livrer »
// (LIVA #1381). Its drawer is the order's deliveries, its gauge reads « Livré ».
//
// ── Mirrored orders are read-only ──
// 93 % of TRM orders mirror an ETM sous-traitant order (`is_mirror`); ETM owns
// their header and lines and syncs them down, and there is no reverse sync. On
// those, the screen hides "Modifier" and shows a lock badge pointing at the ETM
// commande instead. Native TRM orders (created here) are fully editable. The
// API enforces the same rule — see commandes-trm.ts § refuseIfMirror.

import { useState, useMemo, useEffect, useCallback, useRef, type ReactNode, type ComponentType } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { UnsavedChangesDialog } from '@/components/shared/UnsavedChangesDialog'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription,
} from '@/components/ui/alert-dialog'
import { UrgenceIcon, type UrgenceLigne } from '@etm/components/sst/UrgenceIcon'
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard'
import { useAutoSelectFirst } from '@/hooks/useAutoSelectFirst'
import { clotureBlockerLabels, etatErrorMessage, goneMessage, isCommandeGone, readEtatError } from '@/lib/commande-etat-error'
import {
  ShoppingCart,
  Search,
  Loader2,
  AlertCircle,
  Info,
  MapPin,
  Pencil,
  Plus,
  X,
  Save,
  Trash2,
  MessageSquare,
  CheckCircle2,
  Clock,
  Package,
  Layers,
  Lock,
  Link2,
  Truck,
  ClipboardList,
  Factory,
  AlertTriangle,
  Printer,
  AtSign,
  CalendarClock,
  Hourglass,
  Spline,
} from 'lucide-react'
import { TmRollIcon } from '@/components/icons/TmRollIcon'
import { BobineIcon } from '@/components/icons/BobineIcon'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { PopoverSelect, SearchableCombobox } from '@/components/ui/popover-select'
import { MasterDetailLayout } from '@/components/layout/MasterDetailLayout'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/ui/tooltip'
import { formatHfsqlDate, hfsqlDateToInput, inputDateToHfsql } from '@/lib/dates'
import { fmtNum } from '@/lib/format'
import { apiFetch, API_URL } from '@/lib/api'
import { HorsRefBadge } from '@/components/of/HorsRefBadge'
import { SendEmailDialog } from '@/components/email/SendEmailDialog'
import { CreateOfDialog } from '@/components/of/CreateOfDialog'
import { Checkbox } from '@/components/ui/checkbox'
import { postEmail } from '@/lib/email'
import { useHasPermission } from '@/contexts/PermissionsContext'
import { LivrerDialog } from '@/components/commandes/LivrerDialog'

// ── Types ──────────────────────────────────────────────
/** One off-sheet yarn (MPS API lib/hors-ref-trm.ts). */
interface FilHorsRef {
  IDref_fil: number
  IDcolori_fil: number
  label: string
}


type TrmPhase = 'a_lancer' | 'en_prod' | 'terminee'
type StatusFilter = 'all' | 'open' | 'terminee'

interface CommandeListRow {
  IDcommande_client: number
  IDclient: number
  numero: number | null
  date_commande: string | null
  ref_client: string | null
  est_soldee: number
  is_mirror: boolean
  IDcommande_ETM: number
  client_nom: string
  phase: TrmPhase
  total_eur: number
  total_qte: number
  /** Ordered quantity split by unit: écru in Kgs, rectiligne (cols /
   *  bandes, LIVA #1185) in pieces. */
  total_kgs: number
  total_pieces: number
  /** Pieces of the rectiligne lines already delivered (LIVA #1381). */
  pieces_livrees?: number
  produit: number
  nb_lignes: number
  earliest_delivery: string | null
  /** Lines with no délai yet — any one of them makes the commande red (LIVA #1123). */
  lignes_sans_delai: number
  /** Mirror: ETS Malterre passed a line « en urgence » (MPS API lib/urgence-sst.ts), answered or not. */
  urgente?: boolean
  /** …and its answer is still owed: OURS to give — a délai, a shorter one, or « impossible ». */
  urgence_a_repondre?: boolean
}

/** Left-list urgency on the DÉLAI (mps_designer §30, decided 2026-09-07 on
 *  LIVA #1123). Red = something to do on our side: no délai given (any line),
 *  or the earliest one is today or past. Amber = act now or it turns red:
 *  within 3 days. Nothing on a soldée commande. The phase pill keeps the
 *  workflow state; the liseré carries the délai. */
function commandeUrgency(row: CommandeListRow): 'late' | 'soon' | null {
  if (row.est_soldee === 1) return null
  // An urgency ETS Malterre asked and we have not answered: to do now, whatever the délai.
  if (row.urgence_a_repondre) return 'late'
  if (row.nb_lignes === 0 || row.lignes_sans_delai > 0 || !row.earliest_delivery) return 'late'
  return deliveryUrgency(row.earliest_delivery, 0)
}

interface LigneCommande {
  IDligne_commande_client: number
  IDcommande_client: number
  /** 1 = écru (tombé métier), 4 = rectiligne (cols / bandes, LIVA #1185). */
  type: number
  kind?: 'ecru' | 'rectiligne'
  IDreference: number
  IDcolori: number
  quantite: number
  unite: number
  unite_label: string
  prix: number
  date_livraison: string | null
  commentaire: string | null
  ref_label: string | null
  ref_designation: string | null
  contexture: string | null
  colori_reference: string | null
  montant: number
  /** TRM's own cost of knitting this weight (PrixDeRevientTRM). */
  cout_revient: number | null
  /** Margin the legacy card prints next to the price, e.g. "37 %". */
  marge_pct: number | null
  /** Where the price came from (LIVA #1151). One rule for every line —
   *  max(cost / 0,7, base), the base retained flat when it wins; `regle` only
   *  says who priced it: 'etm' = mirrored line written by the ETM bridge,
   *  'trm' = native line, where the typed price may differ from `suggere`.
   *  `prix_calcule` = `cout` + 30 %. */
  tarif: {
    regle: 'etm' | 'trm'
    cout: number
    prix_calcule: number
    base: number
    suggere: number
    retenu: 'revient' | 'base'
  } | null
  nb_pieces: number
  produit: number
  /** Kgs of shipped rolls — or, on a rectiligne line, the pieces delivered. */
  expedie: number
  /** Rectiligne only (LIVA #1381): deliveries so far, what is left, and
   *  whether everything ordered has left. */
  nb_livraisons?: number
  reste_a_livrer?: number
  livree?: boolean
  IDligne_commande_ETM: number
  /** ETM is still waiting for TRM to announce a délai on the sst line behind
   *  this mirrored line (sstatut Attente_Delai). LIVA #1123. */
  attente_delai: boolean
  /** The original délai ETM froze on the first reschedule, when it differs
   *  from the current date. YYYYMMDD. */
  date_delai_initiale: string | null
  /** Mirror: the urgency ETS Malterre asked on this line (MPS API lib/urgence-sst.ts) — 'attente' /
   *  'a_relancer' = our answer is owed (a délai, a shorter one, or « impossible »), 'repondue' =
   *  answered, the line stays « urgente ». Null without one. */
  urgence?: UrgenceLigne | null
}

const jjmmIso = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
/** The urgency still waits for OUR answer. */
const urgenceARepondre = (u: UrgenceLigne | null | undefined): u is UrgenceLigne => !!u && u.etat !== 'repondue'

interface AdresseLite {
  IDadresse: number
  nom: string | null
  adresse1: string | null
  adresse2: string | null
  adresse3: string | null
  cp: string | null
  ville: string | null
  pays: string | null
}

interface AdresseLookup extends AdresseLite {
  est_defaut?: number
  est_defaut_facturation?: number
  est_defaut_livraison?: number
}

interface CommandeDetail {
  IDcommande_client: number
  IDclient: number
  client_nom: string
  client_fiche: string | null
  numero: number | null
  date_commande: string | null
  ref_client: string | null
  IDadresse_livraison: number
  IDadresse_facturation: number
  IDmode_paiement: number
  IDecheance: number
  commentaire: string | null
  commentaire_interne: string | null
  est_soldee: number
  remise: number
  IDcommande_ETM: number
  is_mirror: boolean
  adresse_livraison: AdresseLite | null
  adresse_facturation: AdresseLite | null
  lignes: LigneCommande[]
  phase: TrmPhase
  /** Set on a mirror only (null on a native order): whether TRM may solder
   *  it, and what still blocks — the API enforces the same rule. */
  cloture: ClotureCheck | null
}

interface ClotureCheck {
  possible: boolean
  of_ouverts: number
  rouleaux_non_expedies: number
}

/** What still prevents a mirror from being soldée, as short French labels
 *  (empty when it can be, or already is). A mirror's état is TRM's own —
 *  « the knitting for this order is done » — but it may only be set once
 *  every OF is terminé and every roll has left on an avis d'expédition
 *  (decision of 2026-09-02 with the atelier, LIVA #1100). */
function clotureBlockers(c: CommandeDetail): string[] {
  if (c.est_soldee === 1 || !c.cloture || c.cloture.possible) return []
  return clotureBlockerLabels(c.cloture.of_ouverts, c.cloture.rouleaux_non_expedies)
}

interface ClientLite { IDclient: number; nom: string; IDmode_paiement?: number; IDecheance?: number }
interface ModePaiement { IDmode_paiement: number; libelle: string }
interface Echeance { IDecheance: number; libelle: string }
interface RefEcru { IDref_ecru: number; reference: string; designation: string; prix: number }
/** A rectiligne reference (GET /references-rectiligne). */
interface RefRectiligne { IDref_rectiligne: number; reference: string; designation: string; prix: number; unite: number }
/** ligne_commande_client.TYPE of a rectiligne line — cols / bandes knitted
 *  flat, counted in pieces, no OF / pièce / expédition (legacy parity). */
const LINE_TYPE_RECTILIGNE = 4
interface ColoriEcru { IDcolori_ecru: number; reference: string }

interface DefautQualite {
  IDdefaut_qualite: number
  description: string | null
  type_defaut: string | null
  taille_cm: number | null
}

interface AffectationPiece {
  id: number
  numero: string | null
  lot: string | null
  poids: number
  metrage: number
  second_choix: number
  observations: string | null
  date_saisie: string | null
  num_piece_OF: number
  IDordre_fabrication: number
  expedie: boolean
  defects: DefautQualite[]
  /** Yarns its OF knitted off the reference's sheet — app only, never on the BL. */
  hors_ref?: FilHorsRef[]
}

interface PiecesPayload {
  pieces: AffectationPiece[]
  commande: number
  produit: number
  expedie: number
  disponible_1er_choix: number
}

interface StockFilLot {
  id: number
  /** The (fil, coloris) pair — what maps a ticked lot onto a composition row. */
  IDref_fil: number
  IDcolori_fil: number
  lot: string | null
  reference: string
  coloris: string
  emplacement: string | null
  fournisseur: string
  client: string
  stock: number
  stock_initial: number
  pourcentage: number
}

/** One (fil, coloris) of the reference's composition — every one of them, even
 *  those this client holds no lot of. `lots` cannot express that case, and it
 *  is exactly the one where an OF must not be launchable. */
interface StockFilComposant {
  IDref_fil: number
  IDcolori_fil: number
  pourcentage: number
  ref_label: string
  coloris_label: string
}

interface StockFilPayload {
  lots: StockFilLot[]
  composants: StockFilComposant[]
  potentiel_kg: number
  ecru_ref_label: string
  ecru_coloris_label: string
  /** The order's client. TRM knits à façon — the client supplies the yarn, so
   *  this tab only lists lots THIS client owns, and an empty list has to say
   *  whose yarn is missing rather than read as a broken screen. */
  client_nom: string
}

interface OrdreFabrication {
  id: number
  machine: string
  IDmachine: number
  rouleaux: number
  poids_piece: number
  quantite: number
  realise: number
  progression_pct: number
  finir_fil: number
  est_actif: number
  est_termine: number
  prioritaire: number
  date_creation: string | null
  planning_depart: string | null
  planning_fin: string | null
  observations: string | null
  fils: string[]
  /** Off-sheet yarns of this OF (« hors réf »). */
  hors_ref?: FilHorsRef[]
}

interface OrdresPayload {
  ordres: OrdreFabrication[]
  compatibles: string[]
  commande: number
}

interface ExpeditionRoll { id: number; numero: string | null; lot: string | null; poids: number; magasin: string }
/** A counted line of an avis: cols / bandes delivered by quantity (LIVA #1381). */
interface ExpeditionQuantite {
  IDligne_expedition: number
  IDligne_commande_client: number
  ref_label: string
  ref_designation: string
  colori_reference: string
  quantite: number
  libelle: string
}

interface ExpeditionRow {
  id: number
  date: string | null
  est_valide: number
  est_facture: number
  transporteur: string
  adresse: AdresseLite | null
  observation_bl: string | null
  poids: number
  rolls: ExpeditionRoll[]
  /** Counted lines (cols / bandes) and their total — empty on a roll avis. */
  quantites?: ExpeditionQuantite[]
  quantite?: number
}

// ── Shared styling ─────────────────────────────────────

const inputClass = 'w-full h-8 px-2.5 text-sm rounded-md border border-input bg-white focus:outline-none focus:ring-2 focus:ring-ring'
const editSectionClass = 'border-l-4 border-l-accent/70 bg-accent/[0.03]'

// ── Status / phase helpers ─────────────────────────────

const PHASE_META: Record<TrmPhase, { label: string; solid: string; icon: React.ElementType }> = {
  a_lancer: { label: 'À lancer', solid: 'bg-slate-500 border-slate-500', icon: Package },
  en_prod: { label: 'En production', solid: 'bg-primary border-primary', icon: Factory },
  terminee: { label: 'Terminée', solid: 'bg-success border-success', icon: CheckCircle2 },
}

function PhasePill({ phase, className }: { phase: TrmPhase; className?: string }) {
  const meta = PHASE_META[phase] ?? PHASE_META.a_lancer
  const Icon = meta.icon
  return (
    <Badge variant="outline" className={cn('text-[10px] py-0 gap-1 border text-white', meta.solid, className)}>
      <Icon className="h-2.5 w-2.5" />{meta.label}
    </Badge>
  )
}

/** Delivery-urgency flag based on a line's delivery date (mps_designer §30.1). */
function deliveryUrgency(hfsql: string | null, estSoldee: number): 'late' | 'soon' | null {
  if (estSoldee === 1) return null
  if (!hfsql || !/^\d{8}$/.test(hfsql)) return null
  const target = new Date(Number(hfsql.slice(0, 4)), Number(hfsql.slice(4, 6)) - 1, Number(hfsql.slice(6, 8)))
  target.setHours(0, 0, 0, 0)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000)
  if (diffDays <= 0) return 'late'
  if (diffDays <= 3) return 'soon'
  return null
}

function lineCardColors(line: LigneCommande) {
  const target = Number(line.quantite) || 0
  const done = target > 0 && line.produit >= target - 0.001
  if (done) return { border: 'border-l-green-500/60', iconBg: 'bg-green-500/10', iconColor: 'text-green-600' }
  if (line.produit > 0) return { border: 'border-l-amber-400/60', iconBg: 'bg-amber-400/10', iconColor: 'text-amber-600' }
  return { border: 'border-l-border', iconBg: 'bg-muted', iconColor: 'text-muted-foreground' }
}

/** Datetime the pieces table shows in "Date de saisie" — the column is a full
 *  HFSQL DATETIME here, not the 8-char date the rest of the app uses. */
function formatSaisie(raw: string | null): string {
  if (!raw) return '—'
  if (/^\d{8}$/.test(raw)) return formatHfsqlDate(raw)
  const d = new Date(raw.replace(' ', 'T'))
  if (isNaN(d.getTime())) return raw
  return d.toLocaleDateString('fr-FR')
}

// ── Main Page ──────────────────────────────────────────

export function ClientsCommandes() {
  const queryClient = useQueryClient()
  // Deep link from Production › Planning (LIVA #1250): ?commande=<id>. The
  // planning only lists open orders, so the default « En cours » list holds it.
  const [searchParams] = useSearchParams()
  const [selectedId, setSelectedId] = useState<number | null>(() => Number(searchParams.get('commande')) || null)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open')
  // Urgency counter pills (mps_designer §41, same pair as ETM's Sous-traitants
  // › Commandes): red = délai to give or past, amber = délai within 3 days.
  // Independent toggles, OR-ed when both are on.
  const [redOnly, setRedOnly] = useState(false)
  const [amberOnly, setAmberOnly] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  // TRM permission gate: create / edit / delete of native orders and their
  // lines ("Nouvelle", "Modifier", "Supprimer"). The API enforces it too
  // (403 edit_commandes_client); view-mode workflows (état, progression,
  // documents) stay open. Admins bypass via /permissions-trm/me.
  const canEditCommandes = useHasPermission('edit_commandes_client')
  const [progressionLineId, setProgressionLineId] = useState<number | null>(null)
  const [autoEditForId, setAutoEditForId] = useState<number | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  // « Solder » asks first (LIVA #1171): on a mirror it is a signal ETM acts
  // on (it closes its own commande), and one click used to do it silently.
  // « Rouvrir » stays direct — it is the undo.
  const [solderConfirmOpen, setSolderConfirmOpen] = useState(false)
  const [writeError, setWriteError] = useState<string | null>(null)
  // An order that was on screen and no longer exists (LIVA #1399): the
  // sentence that says so, shown once while the card leaves the list.
  const [goneNotice, setGoneNotice] = useState<string | null>(null)
  const [emailOpen, setEmailOpen] = useState(false)

  // Edit-mode header draft.
  const [editDateCommande, setEditDateCommande] = useState('')
  const [editRefClient, setEditRefClient] = useState('')
  const [editCommentaire, setEditCommentaire] = useState('')
  const [editCommentaireInterne, setEditCommentaireInterne] = useState('')
  const [editIDModePaiement, setEditIDModePaiement] = useState(0)
  const [editIDEcheance, setEditIDEcheance] = useState(0)
  const [editRemise, setEditRemise] = useState('')
  const [editIDAdresseFacturation, setEditIDAdresseFacturation] = useState(0)
  const [editIDAdresseLivraison, setEditIDAdresseLivraison] = useState(0)

  const originalDraftRef = useRef<Record<string, string | number> | null>(null)
  const [linesDirty, setLinesDirty] = useState(false)

  // Debounce search (server-side).
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 250)
    return () => clearTimeout(t)
  }, [searchQuery])

  const { data: commandes, isLoading, isError, error, isFetching } = useQuery<CommandeListRow[]>({
    queryKey: ['commandes-trm', statusFilter, debouncedQuery],
    queryFn: () => apiFetch(`/commandes-trm?status=${statusFilter}&q=${encodeURIComponent(debouncedQuery)}&limit=200`),
  })

  const { data: detail, isLoading: detailLoading, error: detailError } = useQuery<CommandeDetail>({
    queryKey: ['commande-trm', selectedId],
    queryFn: () => apiFetch(`/commandes-trm/${selectedId}`),
    enabled: selectedId !== null,
    // A 404 is an answer, not a hiccup: the order was deleted (see
    // dropGoneCommande below). Retrying it only keeps the ghost on screen.
    retry: (failureCount, err) => !isCommandeGone(err) && failureCount < 1,
    // The detail carries `cloture` (OFs still open, rolls not shipped), a
    // verdict on state that moves OUTSIDE this screen — the OF screen, the
    // phone, the visitage poste. Under the app-wide 5-minute staleTime a
    // commande re-opened right after its last OF was terminated kept saying
    // « Solder impossible : 1 OF non terminé » until a full reload (LIVA
    // #1134). Always stale: re-selecting the commande or refocusing the tab
    // refetches one request.
    staleTime: 0,
  })

  useEffect(() => { setProgressionLineId(null) }, [selectedId])

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['commandes-trm'] })
    queryClient.invalidateQueries({ queryKey: ['commande-trm', selectedId] })
    queryClient.invalidateQueries({ queryKey: ['commande-trm-pieces'] })
    queryClient.invalidateQueries({ queryKey: ['commande-trm-stock-fil'] })
    queryClient.invalidateQueries({ queryKey: ['commande-trm-ordres'] })
    queryClient.invalidateQueries({ queryKey: ['commande-trm-expeditions'] })
  }, [queryClient, selectedId])

  // The order no longer exists — on a mirror, ETM deleted its sous-traitant
  // order and the mirror went with it (LIVA #1399: « Solder » clicked 17 s
  // after that delete, on a card the 5-minute list cache still showed). Take
  // the card off every cached list, move the selection on like a delete does
  // (mps_designer §25.2: next row computed BEFORE invalidating), and say what
  // happened — but only for an order the user actually had on screen: a dead
  // ?commande= link just falls back to the list.
  const dropGoneCommande = useCallback((id: number) => {
    const seen = queryClient.getQueryData<CommandeDetail>(['commande-trm', id])
    const cached = queryClient.getQueryData<CommandeListRow[]>(['commandes-trm', statusFilter, debouncedQuery]) ?? []
    const remaining = cached.filter((c) => c.IDcommande_client !== id)
    queryClient.setQueriesData<CommandeListRow[]>(
      { queryKey: ['commandes-trm'] },
      (old) => old?.filter((c) => c.IDcommande_client !== id),
    )
    queryClient.removeQueries({ queryKey: ['commande-trm', id] })
    queryClient.invalidateQueries({ queryKey: ['commandes-trm'] })
    setIsEditing(false)
    setSolderConfirmOpen(false)
    setDeleteConfirmOpen(false)
    setProgressionLineId(null)
    setSelectedId(remaining.length > 0 ? remaining[0].IDcommande_client : null)
    if (seen) setGoneNotice(goneMessage(seen.numero ?? seen.IDcommande_client, seen.is_mirror))
  }, [queryClient, statusFilter, debouncedQuery])

  // Same verdict when the detail itself answers 404 — re-selecting the card
  // or coming back to the tab refetches it (staleTime 0), so a deleted order
  // leaves the screen without waiting for the list's own refresh.
  useEffect(() => {
    if (selectedId !== null && isCommandeGone(detailError)) dropGoneCommande(selectedId)
  }, [detailError, selectedId, dropGoneCommande])

  const startEdit = useCallback(() => {
    if (!detail) return
    const snapshot = {
      dateCommande: hfsqlDateToInput(detail.date_commande),
      refClient: detail.ref_client?.trim() ?? '',
      commentaire: detail.commentaire?.trim() ?? '',
      commentaireInterne: detail.commentaire_interne?.trim() ?? '',
      IDmodePaiement: detail.IDmode_paiement ?? 0,
      IDecheance: detail.IDecheance ?? 0,
      remise: detail.remise ? String(detail.remise) : '',
      IDadresseFact: detail.IDadresse_facturation ?? 0,
      IDadresseLiv: detail.IDadresse_livraison ?? 0,
    }
    setEditDateCommande(snapshot.dateCommande)
    setEditRefClient(snapshot.refClient)
    setEditCommentaire(snapshot.commentaire)
    setEditCommentaireInterne(snapshot.commentaireInterne)
    setEditIDModePaiement(snapshot.IDmodePaiement)
    setEditIDEcheance(snapshot.IDecheance)
    setEditRemise(snapshot.remise)
    setEditIDAdresseFacturation(snapshot.IDadresseFact)
    setEditIDAdresseLivraison(snapshot.IDadresseLiv)
    originalDraftRef.current = snapshot
    setProgressionLineId(null)
    setIsEditing(true)
  }, [detail])

  const cancelEdit = useCallback(() => setIsEditing(false), [])

  const isDirty = useMemo(() => {
    if (!isEditing) return false
    const o = originalDraftRef.current
    if (!o) return false
    if (editDateCommande !== o.dateCommande) return true
    if (editRefClient !== o.refClient) return true
    if (editCommentaire !== o.commentaire) return true
    if (editCommentaireInterne !== o.commentaireInterne) return true
    if (editIDModePaiement !== o.IDmodePaiement) return true
    if (editIDEcheance !== o.IDecheance) return true
    if (editRemise !== o.remise) return true
    if (editIDAdresseFacturation !== o.IDadresseFact) return true
    if (editIDAdresseLivraison !== o.IDadresseLiv) return true
    if (linesDirty) return true
    return false
  }, [isEditing, editDateCommande, editRefClient, editCommentaire, editCommentaireInterne,
    editIDModePaiement, editIDEcheance, editRemise, editIDAdresseFacturation, editIDAdresseLivraison, linesDirty])

  const saveHeaderMut = useMutation({
    mutationFn: () => apiFetch(`/commandes-trm/${selectedId}`, {
      method: 'PUT',
      body: JSON.stringify({
        date_commande: inputDateToHfsql(editDateCommande),
        ref_client: editRefClient,
        commentaire: editCommentaire,
        commentaire_interne: editCommentaireInterne,
        IDmode_paiement: editIDModePaiement || 0,
        IDecheance: editIDEcheance || 0,
        remise: Number(editRemise) || 0,
        IDadresse_facturation: editIDAdresseFacturation || 0,
        IDadresse_livraison: editIDAdresseLivraison || 0,
      }),
    }),
    onSuccess: () => { invalidateAll(); setIsEditing(false) },
    onError: () => setWriteError("Enregistrement refusé — cette commande est peut-être pilotée par ETM."),
  })

  const deleteMut = useMutation({
    mutationFn: (id: number) => apiFetch(`/commandes-trm/${id}`, { method: 'DELETE' }),
    onSuccess: (_data, deletedId) => {
      // Read the cache BEFORE invalidating so the next selection is the row
      // that takes the deleted one's place (mps_designer §25.2).
      const cached = queryClient.getQueryData<CommandeListRow[]>(['commandes-trm', statusFilter, debouncedQuery]) ?? []
      const remaining = cached.filter((c) => c.IDcommande_client !== deletedId)
      queryClient.invalidateQueries({ queryKey: ['commandes-trm'] })
      setIsEditing(false)
      setDeleteConfirmOpen(false)
      setSelectedId(remaining.length > 0 ? remaining[0].IDcommande_client : null)
    },
    onError: () => {
      setDeleteConfirmOpen(false)
      setWriteError('Suppression impossible : la production a déjà été lancée ou la commande est pilotée par ETM.')
    },
  })

  useEffect(() => {
    if (autoEditForId !== null && detail?.IDcommande_client === autoEditForId) {
      startEdit()
      setAutoEditForId(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEditForId, detail])

  const guard = useUnsavedGuard({
    isDirty,
    save: async () => { await saveHeaderMut.mutateAsync() },
    onDiscard: () => { setIsEditing(false) },
  })

  const toggleEtatMut = useMutation({
    // The id travels with the call (mps_designer §25.2): onError must speak
    // about the order that was clicked, whatever is selected by then.
    mutationFn: ({ id, etat }: { id: number; etat: number }) => apiFetch(`/commandes-trm/${id}/etat`, {
      method: 'PUT',
      body: JSON.stringify({ est_soldee: etat }),
    }),
    // The soldée commande leaves « En cours » on the refetch and the
    // auto-select moves on to the next card — wanted (Vincent, 2026-09-17):
    // the confirmation is the safety, the list stays a to-do list.
    onSuccess: () => { setSolderConfirmOpen(false); invalidateAll() },
    // Each refusal says its own reason (LIVA #1399 — one sentence about OF
    // and rouleaux used to answer everything, a deleted order included), and
    // the screen is re-read so it shows what the server just judged.
    onError: (err, { id }) => {
      setSolderConfirmOpen(false)
      const e = readEtatError(err)
      if (e.kind === 'gone') { dropGoneCommande(id); return }
      invalidateAll()
      setWriteError(etatErrorMessage(e))
    },
  })

  const handleSelect = useCallback((id: number) => {
    guard.guardAction(() => { setIsEditing(false); setSelectedId(id) })
  }, [guard])

  const handleStatusFilterChange = useCallback((s: StatusFilter) => {
    guard.guardAction(() => { setIsEditing(false); setStatusFilter(s); setSelectedId(null) })
  }, [guard])

  const rows = commandes ?? []

  // Counter pills (mps_designer §41) = the red cards (délai to give or past,
  // LIVA #1123) and the amber ones (délai within 3 days). Each hidden at 0,
  // so an armed-but-empty filter can never strand the user.
  const redCount = rows.reduce((n, r) => n + (commandeUrgency(r) === 'late' ? 1 : 0), 0)
  const amberCount = rows.reduce((n, r) => n + (commandeUrgency(r) === 'soon' ? 1 : 0), 0)
  const redActive = redOnly && redCount > 0
  const amberActive = amberOnly && amberCount > 0
  const visibleRows = redActive || amberActive
    ? rows.filter((r) => {
        const u = commandeUrgency(r)
        return (redActive && u === 'late') || (amberActive && u === 'soon')
      })
    : rows

  useAutoSelectFirst({
    rows: visibleRows,
    selectedId,
    getId: (c) => c.IDcommande_client,
    select: setSelectedId,
    // Server-filtered list → also suspend while refetching, or creating an
    // order would lose its freshly-set selection to the stale array.
    suspended: isEditing || isFetching || autoEditForId !== null,
  })

  return (
    <>
      <MasterDetailLayout
        list={
          <CommandeList
            rows={visibleRows}
            isLoading={isLoading}
            isError={isError}
            error={error as Error | null}
            selectedId={selectedId}
            onSelect={handleSelect}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            statusFilter={statusFilter}
            onStatusFilterChange={handleStatusFilterChange}
            redCount={redCount}
            redOn={redActive}
            onToggleRed={() => setRedOnly((v) => !v)}
            amberCount={amberCount}
            amberOn={amberActive}
            onToggleAmber={() => setAmberOnly((v) => !v)}
            onNew={() => setCreateOpen(true)}
            isEditing={isEditing}
            canEdit={canEditCommandes}
          />
        }
        detailHeader={
          <DetailHeader
            commande={detail ?? null}
            isLoading={detailLoading && selectedId !== null}
            isEditing={isEditing}
            canEdit={canEditCommandes}
            onStartEdit={startEdit}
            onCancelEdit={cancelEdit}
            onSave={() => saveHeaderMut.mutate()}
            isSaving={saveHeaderMut.isPending}
            onDelete={() => setDeleteConfirmOpen(true)}
            onPrint={() => { if (selectedId !== null) window.open(`${API_URL}/commandes-trm/${selectedId}/pdf`, '_blank') }}
            onEmail={() => setEmailOpen(true)}
          />
        }
        detail={
          <DetailMain
            commande={detail ?? null}
            isLoading={detailLoading && selectedId !== null}
            hasSelection={selectedId !== null}
            isEditing={isEditing}
            onMutationSuccess={invalidateAll}
            onLinesDirtyChange={setLinesDirty}
            progressionLineId={progressionLineId}
            onOpenProgression={setProgressionLineId}
          />
        }
        sidebar={selectedId !== null ? (
          <DetailSidebar
            commande={detail ?? null}
            isLoading={detailLoading}
            isEditing={isEditing}
            editDateCommande={editDateCommande} onEditDateCommandeChange={setEditDateCommande}
            editRefClient={editRefClient} onEditRefClientChange={setEditRefClient}
            editCommentaire={editCommentaire} onEditCommentaireChange={setEditCommentaire}
            editCommentaireInterne={editCommentaireInterne} onEditCommentaireInterneChange={setEditCommentaireInterne}
            editIDModePaiement={editIDModePaiement} onEditIDModePaiementChange={setEditIDModePaiement}
            editIDEcheance={editIDEcheance} onEditIDEcheanceChange={setEditIDEcheance}
            editRemise={editRemise} onEditRemiseChange={setEditRemise}
            editIDAdresseFacturation={editIDAdresseFacturation} onEditIDAdresseFacturationChange={setEditIDAdresseFacturation}
            editIDAdresseLivraison={editIDAdresseLivraison} onEditIDAdresseLivraisonChange={setEditIDAdresseLivraison}
            onToggleEtat={() => {
              if (detail?.est_soldee === 1) toggleEtatMut.mutate({ id: detail.IDcommande_client, etat: 0 })
              else setSolderConfirmOpen(true)
            }}
            isTogglingEtat={toggleEtatMut.isPending}
          />
        ) : null}
        sidebarTitle="Informations"
        hasSelection={selectedId !== null}
        onBack={() => guard.guardAction(() => { setIsEditing(false); setSelectedId(null) })}
      />

      <UnsavedChangesDialog open={guard.showDialog} onAction={guard.handleAction} isSaving={guard.isSaving} />

      <CreateCommandeDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(newId) => {
          setCreateOpen(false)
          queryClient.invalidateQueries({ queryKey: ['commandes-trm'] })
          setSelectedId(newId)
          setAutoEditForId(newId)
        }}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Supprimer la commande"
        description="Cette action supprimera la commande et ses lignes. Elle est irréversible et n'est possible que si aucun ordre de fabrication ni expédition n'existe."
        confirmLabel="Supprimer"
        isPending={deleteMut.isPending}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          // Reset edit mode BEFORE mutating so the unsaved guard doesn't fire
          // on the follow-up selection change (mps_designer §28.5).
          if (selectedId !== null) { setIsEditing(false); deleteMut.mutate(selectedId) }
        }}
      />

      {detail && (
        <SolderDialog
          open={solderConfirmOpen}
          onOpenChange={setSolderConfirmOpen}
          commande={detail}
          isPending={toggleEtatMut.isPending}
          onConfirm={() => toggleEtatMut.mutate({ id: detail.IDcommande_client, etat: 1 })}
        />
      )}

      <NoticeDialog title="Action impossible" message={writeError} onClose={() => setWriteError(null)} />
      <NoticeDialog title="Commande supprimée" message={goneNotice} onClose={() => setGoneNotice(null)} />

      {/* Confirmation de commande — the PDF is the attachment AND the preview
          pane. No CGV rides along, unlike ETM's confirmation: those are ETS
          Malterre's terms, and TRM has none of its own to attach. */}
      {selectedId !== null && (
        <SendEmailDialog
          open={emailOpen}
          onClose={() => setEmailOpen(false)}
          contextLabel={detail?.client_nom ?? undefined}
          queryKey={['trm-commande-email-defaults', selectedId]}
          loadDefaults={() => apiFetch(`/commandes-trm/${selectedId}/email-defaults`)}
          pdfUrl={`${API_URL}/commandes-trm/${selectedId}/pdf`}
          pdfAttachmentLabel={`confirmation-commande-${detail?.numero ?? selectedId}.pdf`}
          onSend={(p) => postEmail(`${API_URL}/commandes-trm/${selectedId}/email`, p, { includeAttachPdf: true })}
        />
      )}
    </>
  )
}

// ── Left Panel: List ───────────────────────────────────

function CommandeList({
  rows, isLoading, isError, error,
  selectedId, onSelect,
  searchQuery, onSearchChange,
  statusFilter, onStatusFilterChange,
  redCount, redOn, onToggleRed,
  amberCount, amberOn, onToggleAmber,
  onNew, isEditing, canEdit,
}: {
  rows: CommandeListRow[]
  isLoading: boolean
  isError: boolean
  error: Error | null
  selectedId: number | null
  onSelect: (id: number) => void
  searchQuery: string
  onSearchChange: (q: string) => void
  statusFilter: StatusFilter
  onStatusFilterChange: (s: StatusFilter) => void
  redCount: number
  redOn: boolean
  onToggleRed: () => void
  amberCount: number
  amberOn: boolean
  onToggleAmber: () => void
  onNew: () => void
  isEditing: boolean
  canEdit: boolean
}) {
  return (
    <div className="flex flex-col h-full rounded-lg border shadow-sm bg-zinc-100/80">
      <div className="p-3 border-b rounded-t-lg bg-zinc-200/50 space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Rechercher (n°, client, réf...)"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              autoComplete="off"
              className="w-full h-9 pl-9 pr-3 text-sm rounded-md border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          {redCount > 0 && (
            <button
              type="button"
              onClick={onToggleRed}
              aria-pressed={redOn}
              title="Commandes sans délai ou dont le délai est dépassé"
              className={cn(
                'h-7 min-w-[1.75rem] px-1.5 inline-flex items-center justify-center rounded-md text-xs font-semibold tabular-nums border transition-colors flex-shrink-0',
                redOn
                  ? 'bg-red-500 text-white border-red-500 shadow-sm'
                  : 'bg-red-500/10 text-red-800 border-red-500/30 hover:bg-red-500/20',
              )}
            >
              {redCount}
            </button>
          )}
          {amberCount > 0 && (
            <button
              type="button"
              onClick={onToggleAmber}
              aria-pressed={amberOn}
              title="Commandes dont le délai tombe dans les 3 jours"
              className={cn(
                'h-7 min-w-[1.75rem] px-1.5 inline-flex items-center justify-center rounded-md text-xs font-semibold tabular-nums border transition-colors flex-shrink-0',
                amberOn
                  ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                  : 'bg-amber-500/10 text-amber-800 border-amber-500/30 hover:bg-amber-500/20',
              )}
            >
              {amberCount}
            </button>
          )}
        </div>
        <div className="flex gap-1">
          {([
            { key: 'open', label: 'En cours' },
            { key: 'terminee', label: 'Soldées' },
            { key: 'all', label: 'Toutes' },
          ] as const).map((opt) => (
            <button
              key={opt.key}
              onClick={() => onStatusFilterChange(opt.key)}
              className={cn(
                'flex-1 px-2 py-1 text-xs rounded-md transition-colors',
                statusFilter === opt.key
                  ? 'bg-accent text-accent-foreground shadow-sm font-medium'
                  : 'text-muted-foreground hover:bg-accent/10',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-3 space-y-2 scrollbar-transparent">
        {isLoading ? (
          <div className="flex items-center justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-accent" /></div>
        ) : isError ? (
          <div className="flex flex-col items-center justify-center py-8 text-destructive">
            <AlertCircle className="h-6 w-6 mb-2" />
            <p className="text-sm">{error?.message || 'Erreur'}</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
            <ShoppingCart className="h-12 w-12 mb-3 opacity-50" />
            <p className="text-sm">Aucune commande</p>
          </div>
        ) : rows.map((row) => {
          const isSelected = selectedId === row.IDcommande_client
          // Liseré + ring on the délai (§30 palette): red = to do on our
          // side, amber = act before it turns red, none otherwise.
          const urgency = commandeUrgency(row)
          const selectedRingClass =
            urgency === 'late' ? 'border-red-500 ring-1 ring-red-500'
            : urgency === 'soon' ? 'border-amber-500 ring-1 ring-amber-500'
            : 'border-zinc-400 ring-1 ring-zinc-400'
          const hoverClass =
            urgency === 'late' ? 'border-border hover:border-red-500/50'
            : urgency === 'soon' ? 'border-border hover:border-amber-500/50'
            : 'border-border hover:border-zinc-400/60'
          return (
            <div
              key={row.IDcommande_client}
              onClick={() => onSelect(row.IDcommande_client)}
              className={cn(
                'p-3 border rounded-lg cursor-pointer transition-all bg-white',
                isSelected ? selectedRingClass : hoverClass,
                urgency === 'late' && 'shadow-[inset_4px_0_0_0_rgb(239_68_68)]',
                urgency === 'soon' && 'shadow-[inset_4px_0_0_0_rgb(245_158_11)]',
              )}
            >
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                <span className="font-medium text-sm">N° {row.numero ?? row.IDcommande_client}</span>
                {row.is_mirror && (
                  <Lock className="h-3 w-3 text-muted-foreground/70 flex-shrink-0" aria-label="Pilotée par ETM" />
                )}
                <PhasePill phase={row.phase} className="ml-auto" />
              </div>
              <p className="text-xs text-muted-foreground mt-1 truncate">{row.client_nom || '—'}</p>
              {row.urgence_a_repondre && row.est_soldee !== 1 && (
                <p className="text-xs font-medium text-red-600 mt-0.5 truncate">Urgence demandée : répondre</p>
              )}
              {!!row.ref_client && (
                <p className="text-[11px] text-muted-foreground/80 mt-0.5 truncate italic">{row.ref_client}</p>
              )}
              <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
                {row.date_commande && <span>{formatHfsqlDate(row.date_commande)}</span>}
                <span className="ml-auto text-muted-foreground/70 tabular-nums">
                  {/* Rolls read « produit / commandé » in Kgs; a rectiligne
                      order counts pieces, « livrées / commandées ». */}
                  {row.total_kgs > 0 || row.total_pieces === 0
                    ? `${fmtNum(row.produit)} / ${fmtNum(row.total_kgs)} Kgs`
                    : null}
                  {row.total_pieces > 0 && `${row.total_kgs > 0 ? ' · ' : ''}${fmtNum(row.pieces_livrees ?? 0)} / ${fmtNum(row.total_pieces)} U`}
                </span>
                {row.total_eur > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-accent/10 font-medium text-foreground tabular-nums">
                    {fmtNum(row.total_eur)} €
                  </span>
                )}
                {/* Passed « en urgence » by ETS Malterre: the bare siren, bottom-right corner. */}
                {row.urgente && <UrgenceIcon className="h-4 w-4" title="Passée en urgence par Ets Malterre" />}
              </div>
            </div>
          )
        })}
      </div>

      <div className="p-3 border-t text-xs text-muted-foreground flex items-center justify-between rounded-b-lg bg-zinc-200/50">
        <span>{rows.length} commande{rows.length !== 1 ? 's' : ''}</span>
        {!isEditing && canEdit && (
          <Button size="sm" variant="ghost" onClick={onNew} className="text-accent hover:text-accent hover:bg-accent/10">
            <Plus className="h-3.5 w-3.5 mr-1" />Nouvelle
          </Button>
        )}
      </div>
    </div>
  )
}

// ── Center: Detail Header ──────────────────────────────

function DetailHeader({
  commande, isLoading, isEditing, canEdit,
  onStartEdit, onCancelEdit, onSave, isSaving, onDelete,
  onPrint, onEmail,
}: {
  commande: CommandeDetail | null
  isLoading: boolean
  isEditing: boolean
  canEdit: boolean
  onStartEdit: () => void
  onCancelEdit: () => void
  onSave: () => void
  isSaving: boolean
  onDelete: () => void
  onPrint: () => void
  onEmail: () => void
}) {
  if (!commande && !isLoading) return null
  const isMirror = commande?.is_mirror === true
  return (
    <div className="flex-shrink-0 pt-0.5">
      <div className="flex items-center gap-3">
        <div className={cn('h-11 w-11 rounded-lg flex items-center justify-center', isEditing ? 'bg-accent/15' : 'icon-box-gold')}>
          <ShoppingCart className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          {isLoading ? (
            <div className="h-8 w-48 bg-muted animate-pulse rounded" />
          ) : (
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-heading font-bold tracking-tight truncate">
                N° {commande?.numero ?? commande?.IDcommande_client}
                <span className="text-muted-foreground font-normal"> · {commande?.client_nom || '—'}</span>
              </h1>
              <div className="flex items-center gap-2 flex-shrink-0">
                {commande?.date_commande && (
                  <Badge variant="secondary" className="text-xs">{formatHfsqlDate(commande.date_commande)}</Badge>
                )}
                {isMirror && (
                  <Badge
                    variant="outline"
                    className="text-xs gap-1"
                    title={`Miroir de la commande sous-traitant ETM n° ${commande?.IDcommande_ETM}`}
                  >
                    <Lock className="h-3 w-3" />Pilotée par ETM
                  </Badge>
                )}
                {isEditing && (
                  <Badge className="bg-accent text-accent-foreground gap-1 shadow-sm">
                    <Pencil className="h-3 w-3" />Mode edition
                  </Badge>
                )}
              </div>
            </div>
          )}
        </div>
        {!isLoading && commande && (
          <div className="flex items-center gap-2 flex-shrink-0">
            {isEditing ? (
              <>
                <Button variant="outline" size="icon" className="h-9 w-9 text-destructive hover:text-destructive" title="Supprimer" onClick={onDelete}>
                  <Trash2 className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="sm" onClick={onCancelEdit}>
                  <X className="h-3.5 w-3.5 mr-1.5" />Annuler
                </Button>
                <Button size="sm" onClick={onSave} disabled={isSaving}>
                  <Save className="h-3.5 w-3.5 mr-1.5" />
                  {isSaving ? 'Enregistrement...' : 'Enregistrer'}
                </Button>
              </>
            ) : (
              <>
                {/* Confirmation de commande — printable and sendable on every
                    order, mirrored ones included: it reads the commande, it
                    never writes it (see the API's PDF section). */}
                <Button variant="outline" size="icon" className="h-9 w-9" title="Imprimer la confirmation de commande" onClick={onPrint}>
                  <Printer className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" className="h-9 w-9" title="Envoyer la confirmation par email" onClick={onEmail}>
                  <AtSign className="h-4 w-4" />
                </Button>
                {!isMirror && canEdit && (
                  <Button variant="gold" size="sm" onClick={onStartEdit}>
                    <Pencil className="h-3.5 w-3.5 mr-1.5" />Modifier
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      <div className={cn('h-1 w-24 mt-3 rounded-full', isEditing ? 'bg-accent' : 'bg-gradient-to-r from-accent via-accent to-accent/30')} />
    </div>
  )
}

// ── Center: Detail Main ────────────────────────────────

function DetailMain({
  commande, isLoading, hasSelection, isEditing, onMutationSuccess, onLinesDirtyChange,
  progressionLineId, onOpenProgression,
}: {
  commande: CommandeDetail | null
  isLoading: boolean
  hasSelection: boolean
  isEditing: boolean
  onMutationSuccess: () => void
  onLinesDirtyChange: (dirty: boolean) => void
  progressionLineId: number | null
  onOpenProgression: (lineId: number | null) => void
}) {
  if (!hasSelection) return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center space-y-3">
        <div className="icon-box-gold h-16 w-16 mx-auto"><ShoppingCart className="h-8 w-8" /></div>
        <p className="text-muted-foreground text-sm">Sélectionnez une commande dans la liste</p>
      </div>
    </div>
  )
  if (isLoading) return <div className="flex-1 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-accent" /></div>
  if (!commande) return null

  return (
    <LignesSection
      commande={commande}
      isEditing={isEditing}
      onMutationSuccess={onMutationSuccess}
      onLinesDirtyChange={onLinesDirtyChange}
      progressionLineId={progressionLineId}
      onOpenProgression={onOpenProgression}
    />
  )
}

// ── Center: Lignes Section ─────────────────────────────

function LignesSection({
  commande, isEditing, onMutationSuccess, onLinesDirtyChange, progressionLineId, onOpenProgression,
}: {
  commande: CommandeDetail
  isEditing: boolean
  onMutationSuccess: () => void
  onLinesDirtyChange: (dirty: boolean) => void
  progressionLineId: number | null
  onOpenProgression: (lineId: number | null) => void
}) {
  const [lineDialogOpen, setLineDialogOpen] = useState(false)
  const [editingLine, setEditingLine] = useState<LigneCommande | null>(null)
  const [deleteLineConfirmId, setDeleteLineConfirmId] = useState<number | null>(null)
  const [lineError, setLineError] = useState<string | null>(null)
  // Délai (LIVA #1123): the one line field a mirror accepts from TRM. Its
  // own dialog, outside edit mode — a mirror has no edit mode at all.
  const [delaiLine, setDelaiLine] = useState<LigneCommande | null>(null)
  // « Impossible »: our « no » to an urgency ETS Malterre asked on a mirror line.
  const [refusLine, setRefusLine] = useState<LigneCommande | null>(null)
  const canEditCommandes = useHasPermission('edit_commandes_client')
  const canSetDelai = canEditCommandes && !isEditing && commande.est_soldee !== 1

  // Lines are locked on a closed order AND on every mirror (ETM owns those).
  const linesLocked = commande.est_soldee === 1 || commande.is_mirror

  useEffect(() => {
    if (!isEditing || linesLocked) { setLineDialogOpen(false); setEditingLine(null) }
  }, [isEditing, linesLocked])

  // Surface sub-form dirty state to the page-level guard (mps_designer §28.3.a).
  const onLinesDirtyChangeRef = useRef(onLinesDirtyChange)
  useEffect(() => { onLinesDirtyChangeRef.current = onLinesDirtyChange })
  useEffect(() => { onLinesDirtyChangeRef.current(lineDialogOpen) }, [lineDialogOpen])
  useEffect(() => () => { onLinesDirtyChangeRef.current(false) }, [])

  const deleteLineMut = useMutation({
    mutationFn: (lineId: number) => apiFetch(`/commandes-trm/lignes/${lineId}`, { method: 'DELETE' }),
    onSuccess: () => { setDeleteLineConfirmId(null); onMutationSuccess() },
    onError: () => {
      setDeleteLineConfirmId(null)
      setLineError('Cette ligne ne peut pas être supprimée : un ordre de fabrication existe déjà.')
    },
  })

  const refusUrgenceMut = useMutation({
    mutationFn: (lineId: number) => apiFetch(`/commandes-trm/lignes/${lineId}/urgence/refus`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => { setRefusLine(null); onMutationSuccess() },
    onError: (e: any) => {
      setRefusLine(null)
      setLineError(e?.body?.message ?? 'La réponse n’a pas pu être enregistrée.')
    },
  })

  const startAddLine = () => { setEditingLine(null); setLineDialogOpen(true) }
  const startEditLine = (l: LigneCommande) => { setEditingLine(l); setLineDialogOpen(true) }

  const drawerOpen = progressionLineId !== null && !isEditing
  const drawerLigne = drawerOpen
    ? commande.lignes.find((l) => l.IDligne_commande_client === progressionLineId) ?? null
    : null

  // When a line's drawer opens, collapse the list to that line's height and
  // slide it to the top so the drawer claims all the space below it. Closing
  // restores the full list. Same mechanic as ETM's affectation drawer (§31.1).
  const listScrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const container = listScrollRef.current
    if (!container) return
    if (progressionLineId !== null && !isEditing) {
      const raf = requestAnimationFrame(() => {
        const el = container.querySelector(`[data-line-id="${progressionLineId}"]`) as HTMLElement | null
        if (!el) return
        const cs = getComputedStyle(container)
        const padTop = parseFloat(cs.paddingTop) || 0
        const padBottom = parseFloat(cs.paddingBottom) || 0
        // Collapse instantly (no height transition) so the scroll below is
        // measured against the final geometry, not a mid-animation height.
        container.style.maxHeight = `${el.offsetHeight + padTop + padBottom}px`
        const target = container.scrollTop + (el.getBoundingClientRect().top - container.getBoundingClientRect().top) - padTop
        container.scrollTo({ top: target, behavior: 'smooth' })
      })
      return () => cancelAnimationFrame(raf)
    }
    container.style.maxHeight = ''
    container.scrollTo({ top: 0, behavior: 'smooth' })
  }, [progressionLineId, isEditing])

  const totalEur = commande.lignes.reduce((s, l) => s + (Number(l.montant) || 0), 0)

  return (
    <>
      <div className="flex-1 min-h-0 flex flex-col">
        <div ref={listScrollRef} className={cn('overflow-auto space-y-2 p-1 scrollbar-transparent', drawerOpen ? 'flex-shrink-0' : 'flex-1 min-h-0')}>
          {commande.lignes.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
              <Layers className="h-12 w-12 mb-3 opacity-40" />
              <p className="text-sm">Aucune ligne</p>
              {isEditing && !linesLocked && (
                <Button variant="outline" size="sm" className="mt-3" onClick={startAddLine}>
                  <Plus className="h-3.5 w-3.5 mr-1.5" />Ajouter une ligne
                </Button>
              )}
            </div>
          ) : (
            commande.lignes.map((l) => (
              <LineCard
                key={l.IDligne_commande_client}
                line={l}
                estSoldee={commande.est_soldee}
                isEditing={isEditing}
                linesLocked={linesLocked}
                isDrawerOpen={progressionLineId === l.IDligne_commande_client}
                canSetDelai={canSetDelai}
                onEdit={() => startEditLine(l)}
                onDelete={() => setDeleteLineConfirmId(l.IDligne_commande_client)}
                onSetDelai={() => setDelaiLine(l)}
                onRefusUrgence={() => setRefusLine(l)}
                onOpenProgression={onOpenProgression}
              />
            ))
          )}

          {isEditing && !linesLocked && commande.lignes.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={startAddLine}
              className="w-full text-muted-foreground hover:text-accent hover:bg-accent/5 border border-dashed border-border/60 hover:border-accent/40"
            >
              <Plus className="h-3.5 w-3.5 mr-1.5" />Ajouter une ligne
            </Button>
          )}
        </div>

        {drawerOpen && drawerLigne && (
          <div className="flex-1 min-h-0 flex flex-col mt-3 rounded-lg border border-border/60 overflow-hidden bg-zinc-50/80 animate-in slide-in-from-bottom-4 fade-in-0 duration-200">
            {drawerLigne.type === LINE_TYPE_RECTILIGNE ? (
              <LivraisonDrawer
                key={drawerLigne.IDligne_commande_client}
                commande={commande}
                ligne={drawerLigne}
                onClose={() => onOpenProgression(null)}
              />
            ) : (
              <ProgressionDrawer
                key={drawerLigne.IDligne_commande_client}
                commandeId={commande.IDcommande_client}
                ligne={drawerLigne}
                clientNom={commande.client_nom}
                soldee={commande.est_soldee === 1}
                onClose={() => onOpenProgression(null)}
              />
            )}
          </div>
        )}

        {commande.lignes.length > 0 && (
          <div className="flex-shrink-0 mt-3 pt-3 border-t border-border/60 flex items-center justify-between text-sm font-medium">
            <span className="text-muted-foreground text-xs uppercase tracking-wide">
              Total · {commande.lignes.length} ligne{commande.lignes.length > 1 ? 's' : ''}
            </span>
            <div className="flex items-center gap-4 tabular-nums">
              <span className="text-accent text-base">{fmtNum(totalEur, 2)} €</span>
            </div>
          </div>
        )}
      </div>

      <LineFormDialog
        open={lineDialogOpen}
        commandeId={commande.IDcommande_client}
        line={editingLine}
        onClose={() => { setLineDialogOpen(false); setEditingLine(null) }}
        onSuccess={() => { setLineDialogOpen(false); setEditingLine(null); onMutationSuccess() }}
      />

      <DelaiDialog
        line={delaiLine}
        onClose={() => setDelaiLine(null)}
        onSuccess={() => { setDelaiLine(null); onMutationSuccess() }}
      />

      <ConfirmDialog
        open={deleteLineConfirmId !== null}
        title="Supprimer la ligne"
        description="Cette ligne sera supprimée et les pièces qui lui sont rattachées seront libérées."
        confirmLabel="Supprimer"
        isPending={deleteLineMut.isPending}
        onCancel={() => setDeleteLineConfirmId(null)}
        onConfirm={() => { if (deleteLineConfirmId !== null) deleteLineMut.mutate(deleteLineConfirmId) }}
      />

      <ConfirmDialog
        open={refusLine !== null}
        variant="default"
        title="Urgence impossible"
        description={refusLine?.urgence
          ? `Ets Malterre souhaite cette ligne pour le ${refusLine.urgence.dateSouhaitee ? jjmmIso(refusLine.urgence.dateSouhaitee) : 'plus tôt'}. Répondre que ce n’est pas possible : ${refusLine.date_livraison ? `le délai du ${formatHfsqlDate(refusLine.date_livraison)} est maintenu` : 'le délai reste à donner'}. Ets Malterre le voit sur sa commande.`
          : ''}
        confirmLabel="Répondre impossible"
        isPending={refusUrgenceMut.isPending}
        onCancel={() => setRefusLine(null)}
        onConfirm={() => { if (refusLine) refusUrgenceMut.mutate(refusLine.IDligne_commande_client) }}
      />

      <ConfirmDialog
        open={lineError !== null}
        variant="default"
        title="Action impossible"
        description={lineError ?? ''}
        confirmLabel="Fermer"
        onCancel={() => setLineError(null)}
        onConfirm={() => setLineError(null)}
      />
    </>
  )
}

/** The one pricing rule, in the user's words — printed under every
 *  two-assiette panel (line dialog, margin chip). Since 2026-09-11 (LIVA
 *  #1151) the native suggestion and the ETM bridge share it: the fiche's base
 *  is a floor on the sale price, retained flat when it wins. */
const REGLE_TARIF = 'La plus haute des deux est retenue telle quelle.'

/** The two assiettes of the rule — « Prix calculé » (coût + 30 %) and « Prix
 *  de base » (the fiche's price) — with a gold dot and a « Retenu » tag on the
 *  one that won. Rows are never colour-coded as an alarm: neither assiette is
 *  a problem. Wording is the user's (2026-08-26); the `key`s match the API's
 *  `retenu` discriminant. Shared by the line dialog and the margin chip's
 *  tooltip so the two never drift. */
function TarifAssiettes({ tarif }: {
  tarif: { cout: number; prix_calcule: number; base: number; retenu: 'revient' | 'base' }
}) {
  const rows = [
    { key: 'revient' as const, label: 'Prix calculé', value: tarif.prix_calcule, info: tarif.cout > 0 ? `${fmtNum(tarif.cout, 2)} € + 30 %` : null },
    { key: 'base' as const, label: 'Prix de base', value: tarif.base, info: null },
  ]
  return (
    <div className="space-y-1">
      {rows.map((row) => {
        const retenu = tarif.retenu === row.key
        return (
          <div key={row.key} className={cn('flex items-center gap-2 text-[11px]', retenu ? 'text-foreground' : 'text-muted-foreground')}>
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', retenu ? 'bg-gold' : 'bg-border')} />
            <span className={cn('whitespace-nowrap', retenu && 'font-medium')}>{row.label}</span>
            {row.info && <span className="text-[10px] whitespace-nowrap">({row.info})</span>}
            <span className="ml-auto pl-3 tabular-nums whitespace-nowrap">
              {row.value > 0 ? `${fmtNum(row.value, 2)} €` : <span className="italic">aucune donnée machine</span>}
            </span>
            {retenu && (
              <span className="rounded bg-gold/20 px-1.5 py-px text-[10px] font-medium uppercase tracking-wide text-gold-foreground">
                Retenu
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Hover panel of the margin chip — where the line's price comes from: the
 *  same two assiettes as the line dialog, then the gap between the line's
 *  price and the rule when there is one, then the margin the chip shows,
 *  against the cost it is measured on. Ticket LIVA #1151: a 2,30 € base price
 *  retained flat read as « 40 % de marge » with nothing on screen to say
 *  otherwise. */
function PrixTooltip({ line }: { line: LigneCommande }) {
  const t = line.tarif!
  const ecart = Math.abs(line.prix - t.suggere) > 0.005
  return (
    <div className="w-max max-w-[300px] space-y-1.5 py-0.5 font-normal">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap">
        {t.regle === 'etm' ? 'Tarif de la commande ETM' : 'Tarif suggéré'} · {fmtNum(line.quantite, 0)} Kg
      </p>
      <TarifAssiettes tarif={t} />
      <p className="text-[10px] leading-snug text-muted-foreground">{REGLE_TARIF}</p>
      <div className="border-t border-border/60 pt-1.5 space-y-0.5 text-[11px]">
        {ecart && (
          <p className="whitespace-nowrap">
            Prix de la ligne <span className="font-medium tabular-nums">{fmtNum(line.prix, 2)} €</span>
            <span className="text-muted-foreground"> · règle {fmtNum(t.suggere, 2)} €</span>
          </p>
        )}
        <p className="whitespace-nowrap">
          Marge <span className="font-medium tabular-nums">{line.marge_pct} %</span>
          <span className="text-muted-foreground"> sur le coût de revient {fmtNum(t.cout, 2)} €/Kg</span>
        </p>
      </div>
    </div>
  )
}

function LineStat({ label, value, className, valueClass }: {
  label: string
  value: string
  className?: string
  valueClass?: string
}) {
  return (
    <div className={className}>
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">{label}</p>
      <p className={cn('text-xs font-semibold tabular-nums', valueClass)}>{value}</p>
    </div>
  )
}

/** « Fin prévue » of a line, from Production › Planning (LIVA #1250) — the
 *  end of its last bar on the métiers' timeline (OF in progress, queued OFs,
 *  then the part no OF covers yet). One shared query for every card. */
function FinPrevueStat({ ligneId }: { ligneId: number }) {
  const { data } = useQuery({
    queryKey: ['planning-prod-trm-fins'],
    queryFn: () => apiFetch<{
      lignes: Record<number, { fin_prevue: number | null; en_retard: boolean; non_planifiable: boolean }>
    }>('/planning-prod-trm/fins'),
    staleTime: 60_000,
  })
  const f = data?.lignes[ligneId]
  if (!f || (f.fin_prevue === null && !f.non_planifiable)) return null
  return (
    <Link
      to="/production/planning"
      onClick={(e) => e.stopPropagation()}
      className="text-right group"
      title={f.non_planifiable
        ? 'Aucun métier n’a de réglage pour cette référence : le planning ne peut pas la dater.'
        : `Fin du tricotage prévue par le planning de production${f.en_retard ? ' — après le délai' : ''}`}
    >
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold group-hover:text-accent">Fin prévue</p>
      <p className={cn('text-xs font-semibold tabular-nums', f.en_retard && 'text-red-600', f.non_planifiable && 'text-amber-600')}>
        {f.non_planifiable
          ? 'Aucun métier'
          : new Date(f.fin_prevue!).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}
      </p>
    </Link>
  )
}

function LineCard({
  line, estSoldee, isEditing, linesLocked, isDrawerOpen, canSetDelai, onEdit, onDelete, onSetDelai, onRefusUrgence, onOpenProgression,
}: {
  line: LigneCommande
  estSoldee: number
  isEditing: boolean
  linesLocked: boolean
  isDrawerOpen: boolean
  /** The délai is TRM's own answer, so it stays writable on a mirror (LIVA #1123). */
  canSetDelai: boolean
  onEdit: () => void
  onDelete: () => void
  onSetDelai: () => void
  onRefusUrgence: () => void
  onOpenProgression: (lineId: number | null) => void
}) {
  const { border, iconBg, iconColor } = lineCardColors(line)
  // A rectiligne line (cols / bandes) has no OF and no roll: it is followed by
  // what was DELIVERED, a count (LIVA #1381). Its drawer lists the deliveries
  // and its gauge reads « Livré », where a roll line reads « Produit ».
  const isRecti = line.type === LINE_TYPE_RECTILIGNE
  const clickable = !isEditing
  const target = Number(line.quantite) || 0
  const fait = isRecti ? line.expedie : line.produit
  const pct = target > 0 ? Math.min(100, (fait / target) * 100) : 0

  return (
    <div
      data-line-id={line.IDligne_commande_client}
      className={cn(
        'group rounded-lg border-l-4 border border-border/60 bg-zinc-100/80 p-3',
        border,
        clickable && 'cursor-pointer hover:bg-zinc-100 hover:border-accent/40 transition-colors',
        isDrawerOpen && 'ring-1 ring-accent bg-accent/[0.06] border-accent/50',
      )}
      onClick={clickable ? () => onOpenProgression(isDrawerOpen ? null : line.IDligne_commande_client) : undefined}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className={cn('h-7 w-7 rounded-md flex items-center justify-center flex-shrink-0', iconBg)}>
            {isRecti
              ? <Spline className={cn('h-3.5 w-3.5', iconColor)} />
              : <TmRollIcon className={cn('h-3.5 w-3.5', iconColor)} />}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">
              {line.ref_label || '—'}
              {line.colori_reference ? <span className="text-muted-foreground"> / {line.colori_reference}</span> : null}
            </p>
            {/* Contexture + designation — the legacy card's second line. */}
            {(isRecti || line.contexture || line.ref_designation) && (
              <p className="text-[11px] text-muted-foreground truncate">
                {[isRecti ? 'Rectiligne' : line.contexture, line.ref_designation].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {isRecti && !!line.livree && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-green-600">
              <CheckCircle2 className="h-3.5 w-3.5" />Livrée
            </span>
          )}
          {isEditing && !linesLocked && (
            <div className="flex gap-0.5">
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); onEdit() }}>
                <Pencil className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" onClick={(e) => { e.stopPropagation(); onDelete() }}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Stat row — same vocabulary as the legacy line band (Prix / marge,
          Commandé, Produit, Expédié), delivery date pinned right. */}
      <div className="mt-2 ml-9 flex flex-wrap items-end gap-x-6 gap-y-1.5">
        <LineStat label="Commandé" value={`${fmtNum(line.quantite, isRecti ? 0 : 1)} ${line.unite_label}`} />
        {isRecti && (
          <LineStat
            label="Livré"
            value={`${fmtNum(line.expedie)} ${line.unite_label}`}
            valueClass={line.livree ? 'text-green-600' : undefined}
          />
        )}
        {!isRecti && (
          <>
            <LineStat
              label="Produit"
              value={`${fmtNum(line.produit, 1)} ${line.unite_label}`}
              valueClass={target > 0 && line.produit >= target - 0.001 ? 'text-green-600' : undefined}
            />
            <LineStat
              label="Expédié"
              value={`${fmtNum(line.expedie, 1)} ${line.unite_label}`}
              valueClass={target > 0 && line.expedie >= target - 0.001 ? 'text-green-600' : undefined}
            />
          </>
        )}
        {line.prix > 0 && (
          <div>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">Prix u.</p>
            <p className="text-xs font-semibold tabular-nums flex items-center gap-1.5">
              {fmtNum(line.prix, 2)} €
              {line.marge_pct !== null && (() => {
                const chip = (
                  <span
                    className={cn(
                      'px-1 rounded text-[10px] font-medium',
                      line.marge_pct >= 25 ? 'bg-green-500/10 text-green-700'
                        : line.marge_pct >= 10 ? 'bg-amber-500/15 text-amber-800'
                          : 'bg-destructive/10 text-destructive',
                    )}
                  >
                    {line.marge_pct} %
                  </span>
                )
                // The chip explains itself on hover (LIVA #1151): the same
                // two-assiette panel as the line dialog, under the rule that
                // actually priced this line.
                return line.tarif
                  ? <Tooltip side="bottom" content={<PrixTooltip line={line} />}>{chip}</Tooltip>
                  : chip
              })()}
            </p>
          </div>
        )}
        {line.montant > 0 && <LineStat label="Montant" value={`${fmtNum(line.montant, 2)} €`} />}
        {!isRecti && !estSoldee && <FinPrevueStat ligneId={line.IDligne_commande_client} />}
        {/* Délai — the legacy line band's ATT_delai (LIVA #1123). TRM's own
            answer to the commande, so it is writable on a mirror, outside
            edit mode, whenever the order is open. Without a date on a
            mirror, ETM is waiting: the yellow « Attente délai » is the cue
            to give one. Reschedules keep ETM's frozen original inline. */}
        {(line.date_livraison || line.attente_delai || canSetDelai || line.urgence) && (() => {
          const u = line.date_livraison ? deliveryUrgency(line.date_livraison, estSoldee) : null
          // The urgency ETS Malterre asked on the line (MPS API lib/urgence-sst.ts): while our answer
          // is owed it is OURS to give now — red, with the two gestures (a délai, or « impossible »).
          const urgence = estSoldee === 1 ? null : line.urgence ?? null
          const souhaite = urgence?.dateSouhaitee ? ` · souhaité le ${jjmmIso(urgence.dateSouhaitee)}` : ''
          return (
            <div className="ml-auto text-right">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold">Délai</p>
              <div className="flex items-center justify-end gap-1.5">
                {line.date_livraison ? (
                  <p className={cn('text-xs font-semibold tabular-nums', u === 'late' ? 'text-red-600' : u === 'soon' ? 'text-amber-600' : undefined)}>
                    {formatHfsqlDate(line.date_livraison)}
                    {line.date_delai_initiale && (
                      <span className="ml-1 font-normal italic text-muted-foreground" title="Délai initial annoncé à ETM">
                        (initial : {formatHfsqlDate(line.date_delai_initiale)})
                      </span>
                    )}
                  </p>
                ) : line.attente_delai ? (
                  <Badge variant="outline" className="text-[10px] py-0 gap-1 bg-yellow-500/15 text-yellow-800 border-yellow-500/30">
                    <Hourglass className="h-2.5 w-2.5" />Attente délai
                  </Badge>
                ) : (
                  <p className="text-xs font-semibold text-muted-foreground">—</p>
                )}
                {canSetDelai && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-muted-foreground hover:text-accent hover:bg-accent/10"
                    title={line.IDligne_commande_ETM > 0 ? 'Donner le délai (remonte sur la commande ETM)' : 'Donner le délai'}
                    onClick={(e) => { e.stopPropagation(); onSetDelai() }}
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
              {urgence && (
                <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] whitespace-nowrap">
                  <UrgenceIcon />
                  {urgenceARepondre(urgence) ? (
                    <>
                      <span className="font-medium text-red-600">
                        Urgent{souhaite} : {line.date_livraison ? 'avancer le délai' : 'donner le délai'}
                      </span>
                      {canSetDelai && (
                        <>
                          <span className="text-muted-foreground">ou</span>
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onRefusUrgence() }}
                            title="Répondre à Ets Malterre que ce n’est pas possible"
                            className="font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground cursor-pointer"
                          >
                            impossible
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <span className="font-medium">Urgent{souhaite}</span>
                  )}
                </p>
              )}
            </div>
          )
        })()}
      </div>

      {!!line.commentaire?.trim() && (
        <div className="flex items-start gap-1.5 mt-2 ml-9">
          <MessageSquare className="h-3 w-3 text-muted-foreground/50 flex-shrink-0 mt-0.5" />
          <p className="text-[11px] text-muted-foreground italic">{line.commentaire.trim()}</p>
        </div>
      )}

      {/* Gauge — what the machines dropped vs what was ordered; on a
          rectiligne line, what was delivered vs what was ordered. */}
      <div className="mt-2 ml-9 flex items-center gap-2">
        <div className="h-1.5 flex-1 rounded-full bg-zinc-200 overflow-hidden">
          <div
            className={cn('h-full rounded-full transition-all', pct >= 99.9 ? 'bg-green-500' : 'bg-accent')}
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="text-xs text-muted-foreground tabular-nums flex-shrink-0">
          {isRecti ? (
            <>
              Livré {fmtNum(line.expedie)} / {fmtNum(line.quantite)} {line.unite_label}
              {(line.nb_livraisons ?? 0) > 0 ? ` · ${line.nb_livraisons} livraison${(line.nb_livraisons ?? 0) > 1 ? 's' : ''}` : ''}
            </>
          ) : (
            <>
              Produit {fmtNum(line.produit, 1)} / {fmtNum(line.quantite, 1)} {line.unite_label}
              {line.nb_pieces > 0 ? ` · ${line.nb_pieces} pièce${line.nb_pieces > 1 ? 's' : ''}` : ''}
            </>
          )}
        </span>
      </div>
    </div>
  )
}

// ── Progression drawer (the legacy bottom panel) ────────

type ProgressionTab = 'affectation' | 'fil' | 'of' | 'expedition'

/** Compact table shared by the four tabs. Generic over the row shape; the
 *  columns describe their own rendering + alignment. Mirrors ETM's SupplyTable
 *  so both apps' sub-tables read identically. */
function PanelTable<T extends { id: number }>({
  loading, rows, columns, emptyLabel, emptyIcon: EmptyIcon, onRowClick, selectedId, rowClassName,
  selectedIds,
}: {
  loading: boolean
  rows: T[]
  columns: { key: string; label: string; align: 'left' | 'right'; render: (r: T) => ReactNode }[]
  emptyLabel: string
  emptyIcon: ComponentType<{ className?: string }>
  /** The event is forwarded so callers can read `shiftKey` (mps_designer §44). */
  onRowClick?: (r: T, e: React.MouseEvent) => void
  selectedId?: number | null
  /** Multi-select variant: highlights every ticked row and turns off text
   *  selection so Shift+click extends the range instead of painting it. */
  selectedIds?: Set<number>
  rowClassName?: (r: T) => string | undefined
}) {
  if (loading) {
    return <div className="space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-10 bg-muted animate-pulse rounded-md" />)}</div>
  }
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
        <EmptyIcon className="h-8 w-8 mb-2 opacity-50" />
        <p className="text-sm font-medium">{emptyLabel}</p>
      </div>
    )
  }
  return (
    <div className="rounded-lg border border-border/60 bg-card shadow-sm overflow-hidden">
      <table className="w-full text-xs">
        <thead className="bg-zinc-200/60 border-b border-border/60">
          <tr className="text-[10px] uppercase tracking-wide text-muted-foreground">
            {columns.map((c) => (
              <th key={c.key} className={cn('px-2.5 py-2 font-semibold whitespace-nowrap', c.align === 'right' ? 'text-right' : 'text-left')}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              onClick={onRowClick ? (e) => onRowClick(r, e) : undefined}
              className={cn(
                'border-b border-border/40 last:border-0',
                onRowClick ? 'cursor-pointer hover:bg-accent/10' : 'hover:bg-accent/5',
                selectedIds && 'select-none',
                (selectedId === r.id || selectedIds?.has(r.id)) && 'bg-accent/10',
                rowClassName?.(r),
              )}
            >
              {columns.map((c) => (
                <td key={c.key} className={cn('px-2.5 py-2 whitespace-nowrap', c.align === 'right' ? 'text-right tabular-nums' : 'text-left')}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ProgressionDrawer({
  commandeId, ligne, clientNom, soldee, onClose,
}: {
  commandeId: number
  ligne: LigneCommande
  clientNom: string
  /** A soldée order ships nothing — the API 409s, the button is not offered. */
  soldee: boolean
  onClose: () => void
}) {
  const [tab, setTab] = useState<ProgressionTab>('affectation')
  const lineId = ligne.IDligne_commande_client
  const queryClient = useQueryClient()

  // Stock de fil → "Créer un OF": the user ticks the lots to knit from, and
  // the creation dialog opens with the line imposed and those lots assigned to
  // the composition rows they can feed. Port of the legacy tab's button.
  const [selectedLots, setSelectedLots] = useState<Set<number>>(new Set())
  const lastLotIdRef = useRef<number | null>(null)
  // Launching from here writes an OF, so it needs the SAME key the OF screen
  // and `POST /of-trm` use — `edit_commandes_client` gates the order, not the
  // production. Without this the button would open the dialog and dead-end on
  // a 403 at the last click. The key also gates the SELECTION: ticking lots
  // exists only to feed « Créer un OF », so a read-only user gets no checkbox
  // column and no row toggle (same rule as `canShip` on the rolls) — a
  // selection that can lead nowhere would just look like a broken button.
  const canCreateOf = useHasPermission('edit_of')
  const [createOfOpen, setCreateOfOpen] = useState(false)
  const [createdOfId, setCreatedOfId] = useState<number | null>(null)

  const { data: pieces, isLoading: piecesLoading } = useQuery<PiecesPayload>({
    queryKey: ['commande-trm-pieces', commandeId, lineId],
    queryFn: () => apiFetch(`/commandes-trm/${commandeId}/lignes/${lineId}/pieces`),
    enabled: tab === 'affectation',
  })

  // Affectation → « Expédier » (LIVA #1109): the ticked, unshipped rolls of
  // this line leave on ONE new avis for the commande — port of the legacy
  // tab's bottom-right button and its « Non Expédiées » / « Aucun » helpers.
  // A roll shipped to Ets Malterre changes owner at that instant (API side),
  // which is what makes it "arrive" in ETM's stock. Selection is §44 over the
  // rendered shippable order; shipped rows are not selectable.
  const canShip = useHasPermission('edit_expeditions') && !soldee
  const [shipSel, setShipSel] = useState<Set<number>>(new Set())
  const lastShipIdRef = useRef<number | null>(null)
  const [confirmShip, setConfirmShip] = useState(false)
  // The avis « Expédier » just created: the Expédition tab opens on it, so the
  // next click can be « Envoyer » (LIVA #1221).
  const [shippedAvisId, setShippedAvisId] = useState<number | null>(null)
  const [shipError, setShipError] = useState<string | null>(null)
  const shippable = useMemo(() => (pieces?.pieces ?? []).filter((p) => !p.expedie), [pieces])
  // Re-filtered against the live payload so a refetch can never leave stale ids.
  const shipSelected = shippable.filter((p) => shipSel.has(p.id))
  const shipQty = shipSelected.reduce((s, p) => s + p.poids, 0)
  const shipMut = useMutation({
    mutationFn: (stockIds: number[]) =>
      apiFetch<{ IDexpedition: number; shipped: number }>(`/commandes-trm/${commandeId}/lignes/${lineId}/expedier`, {
        method: 'POST',
        body: JSON.stringify({ stockIds }),
      }),
    onSuccess: (res) => {
      setConfirmShip(false)
      setShipSel(new Set())
      setShippedAvisId(res.IDexpedition)
      lastShipIdRef.current = null
      // The line's Expédié column, the order's list card, the Affectation tab
      // and the Expédition tab all change.
      queryClient.invalidateQueries({ queryKey: ['commandes-trm'] })
      queryClient.invalidateQueries({ queryKey: ['commande-trm', commandeId] })
      queryClient.invalidateQueries({ queryKey: ['commande-trm-pieces', commandeId, lineId] })
      queryClient.invalidateQueries({ queryKey: ['commande-trm-expeditions', commandeId] })
      setTab('expedition')
    },
    onError: (e: Error & { status?: number }) => {
      setConfirmShip(false)
      setShipError(
        e.status === 403
          ? "Vous n'avez pas le droit d'expédier des pièces (droit « Édition des expéditions »)."
          : e.status === 409
            ? 'Commande soldée — rouvrez-la pour expédier.'
            : "L'expédition a échoué : aucune pièce expédiable dans la sélection, ou erreur serveur.",
      )
    },
  })
  const toggleShip = useCallback((id: number, shiftKey: boolean) => {
    const ids = shippable.map((p) => p.id)
    const anchor = lastShipIdRef.current
    if (shiftKey && anchor !== null && anchor !== id) {
      const a = ids.indexOf(anchor)
      const b = ids.indexOf(id)
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a]
        setShipSel((prev) => {
          const next = new Set(prev)
          const deselect = prev.has(id)
          for (let i = lo; i <= hi; i++) {
            if (deselect) next.delete(ids[i]); else next.add(ids[i])
          }
          return next
        })
        return
      }
    }
    setShipSel((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
    lastShipIdRef.current = id
  }, [shippable])
  // Legacy « Non Expédiées »: tick every unshipped roll; the anchor goes to the
  // last one so a following Shift+click narrows from the end (§44).
  const selectNonExpediees = useCallback(() => {
    setShipSel(new Set(shippable.map((p) => p.id)))
    lastShipIdRef.current = shippable[shippable.length - 1]?.id ?? null
  }, [shippable])
  const clearShip = useCallback(() => {
    setShipSel(new Set())
    lastShipIdRef.current = null
  }, [])
  const { data: stockFil, isLoading: filLoading } = useQuery<StockFilPayload>({
    queryKey: ['commande-trm-stock-fil', commandeId, lineId],
    queryFn: () => apiFetch(`/commandes-trm/${commandeId}/lignes/${lineId}/stock-fil`),
    enabled: tab === 'fil',
  })
  const { data: ordres, isLoading: ofLoading } = useQuery<OrdresPayload>({
    queryKey: ['commande-trm-ordres', commandeId, lineId],
    queryFn: () => apiFetch(`/commandes-trm/${commandeId}/lignes/${lineId}/ordres-fabrication`),
    enabled: tab === 'of',
  })
  const { data: expeditions, isLoading: expLoading } = useQuery<{ expeditions: ExpeditionRow[] }>({
    queryKey: ['commande-trm-expeditions', commandeId],
    queryFn: () => apiFetch(`/commandes-trm/${commandeId}/expeditions`),
    enabled: tab === 'expedition',
  })

  // §44 range selection over the rendered lot order. Plain click toggles and
  // re-anchors; Shift+click applies the inclusive range, adding or removing
  // depending on the clicked row's state.
  const lotRows = stockFil?.lots ?? []

  // « Créer un OF » requires a ticked lot for EVERY yarn of the composition,
  // not just one tick: a run missing one of its yarns cannot be knitted, and
  // the dialog would otherwise open with a component that has no lot behind it
  // (user decision, 2026-08-26). A composant with no lot at all in this
  // client's stock can never be covered — which is the honest answer, and the
  // footer names it rather than leaving the button mysteriously absent.
  const composants = stockFil?.composants ?? []
  const composantsManquants = useMemo(() => {
    if (composants.length === 0) return []
    const couverts = new Set(
      lotRows.filter((l) => selectedLots.has(l.id)).map((l) => `${l.IDref_fil}:${l.IDcolori_fil}`),
    )
    return composants.filter((c) => !couverts.has(`${c.IDref_fil}:${c.IDcolori_fil}`))
  }, [composants, lotRows, selectedLots])
  const toggleLot = useCallback((id: number, shiftKey: boolean) => {
    const ids = lotRows.map((l) => l.id)
    const anchor = lastLotIdRef.current
    if (shiftKey && anchor !== null && anchor !== id) {
      const a = ids.indexOf(anchor)
      const b = ids.indexOf(id)
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a]
        setSelectedLots((prev) => {
          const next = new Set(prev)
          const deselect = prev.has(id)
          for (let i = lo; i <= hi; i++) {
            if (deselect) next.delete(ids[i]); else next.add(ids[i])
          }
          return next
        })
        return
      }
    }
    setSelectedLots((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
    lastLotIdRef.current = id
  }, [lotRows])

  const clearLots = useCallback(() => {
    setSelectedLots(new Set())
    lastLotIdRef.current = null
  }, [])

  const tabs: { key: ProgressionTab; label: string; icon: React.ElementType }[] = [
    { key: 'affectation', label: 'Affectation', icon: Link2 },
    { key: 'fil', label: 'Stock de fil', icon: BobineIcon },
    { key: 'of', label: 'Ordre de fabrication', icon: Factory },
    { key: 'expedition', label: 'Expédition', icon: Truck },
  ]

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden bg-zinc-100/80">
      {/* Tab strip + the legacy "Progression" readout + close (mps_designer §31.4) */}
      <div className="flex-shrink-0 flex items-center border-b bg-zinc-200/50 p-1 gap-1">
        {tabs.map((t) => {
          const Icon = t.icon
          const active = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer',
                active ? 'bg-accent text-accent-foreground shadow-sm' : 'text-muted-foreground hover:bg-accent/10',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          )
        })}
        <div className="ml-auto flex items-center gap-2 pr-1">
          <span className="text-xs font-semibold tabular-nums text-muted-foreground">
            {fmtNum(ligne.produit, 1)} / {fmtNum(ligne.quantite, 1)} Kgs
          </span>
          <Button variant="ghost" size="icon" onClick={onClose} className="h-7 w-7" title="Fermer">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {tab === 'affectation' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-3 scrollbar-transparent">
            <h3 className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">
              Stock affecté à la commande
            </h3>
            <PanelTable<AffectationPiece>
              loading={piecesLoading}
              rows={pieces?.pieces ?? []}
              emptyLabel="Aucune pièce produite"
              emptyIcon={Package}
              rowClassName={(p) => (p.expedie ? 'text-muted-foreground' : undefined)}
              onRowClick={canShip ? (p, e) => { if (!p.expedie) toggleShip(p.id, e.shiftKey) } : undefined}
              selectedIds={canShip ? shipSel : undefined}
              columns={[
                ...(canShip ? [{
                  key: 'sel', label: '', align: 'left' as const,
                  render: (p: AffectationPiece) => p.expedie ? null : (
                    <Checkbox
                      checked={shipSel.has(p.id)}
                      onClick={(e) => { e.stopPropagation(); toggleShip(p.id, (e as React.MouseEvent).shiftKey) }}
                      title="Sélectionner cette pièce (MAJ + clic pour une plage)"
                    />
                  ),
                }] : []),
                { key: 'num', label: 'Pièce N°', align: 'left', render: (p) => (
                  <span className="font-medium tabular-nums">
                    {p.numero || `#${p.id}`}
                    {(p.hors_ref?.length ?? 0) > 0 && <HorsRefBadge fils={p.hors_ref} className="ml-1.5 align-middle" />}
                  </span>
                ) },
                { key: 'poids', label: 'Poids', align: 'right', render: (p) => `${fmtNum(p.poids, 1)} Kg` },
                {
                  key: 'choix', label: '2nd choix', align: 'left',
                  render: (p) => p.second_choix > 0
                    ? <Badge variant="destructive" className="text-[10px] py-0">2nd choix</Badge>
                    : <span className="text-muted-foreground/50">—</span>,
                },
                { key: 'date', label: 'Date de saisie', align: 'left', render: (p) => formatSaisie(p.date_saisie) },
                {
                  key: 'obs', label: 'Observations', align: 'left',
                  render: (p) => p.observations
                    ? <span className="italic" title={p.observations}>{p.observations}</span>
                    : <span className="text-muted-foreground/50">—</span>,
                },
                {
                  key: 'def', label: 'Défauts', align: 'left',
                  render: (p) => p.defects.length === 0
                    ? <span className="text-muted-foreground/50">—</span>
                    : (
                      <span className="inline-flex items-center gap-1 text-destructive" title={p.defects.map((d) => d.description ?? d.type_defaut ?? '').filter(Boolean).join(' · ')}>
                        <AlertTriangle className="h-3 w-3" />
                        {p.defects.length}
                      </span>
                    ),
                },
                {
                  key: 'exp', label: 'Expédiée', align: 'left',
                  render: (p) => p.expedie
                    ? <Badge variant="outline" className="text-[10px] py-0 gap-1 border bg-success border-success text-white"><Truck className="h-2.5 w-2.5" />Oui</Badge>
                    : <span className="text-muted-foreground/50">—</span>,
                },
              ]}
            />
          </div>
          {/* Legacy footer: total + "Stock disponible 1er choix". */}
          <div className="flex-shrink-0 px-3 py-2 border-t bg-zinc-200/50 flex items-center gap-4 text-[11px] text-muted-foreground tabular-nums">
            <span>{pieces?.pieces.length ?? 0} pièce{(pieces?.pieces.length ?? 0) > 1 ? 's' : ''}</span>
            <span>Produit <span className="font-semibold text-foreground">{fmtNum(pieces?.produit ?? 0, 1)} Kgs</span></span>
            <span>Expédié <span className="font-semibold text-foreground">{fmtNum(pieces?.expedie ?? 0, 1)} Kgs</span></span>
            {shipSelected.length === 0 ? (
              <span className="ml-auto flex items-center gap-2">
                <span>
                  Stock disponible 1er choix{' '}
                  <span className="font-semibold text-accent">{fmtNum(pieces?.disponible_1er_choix ?? 0, 1)} Kgs</span>
                </span>
                {canShip && shippable.length > 0 && (
                  <Button variant="ghost" size="sm" className="h-7 text-[11px] text-accent hover:text-accent hover:bg-accent/10" onClick={selectNonExpediees} title="Sélectionner toutes les pièces non expédiées">
                    Non expédiées
                  </Button>
                )}
              </span>
            ) : (
              /* Legacy « Quantité Sélectionnée : X Kgs » + Expédier. */
              <span className="ml-auto flex items-center gap-2">
                <span>
                  {shipSelected.length} pièce{shipSelected.length > 1 ? 's' : ''} ·{' '}
                  <span className="font-semibold text-foreground">{fmtNum(shipQty, 1)} Kgs</span>
                </span>
                {shipSelected.length < shippable.length && (
                  <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={selectNonExpediees}>
                    Non expédiées
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={clearShip} disabled={shipMut.isPending}>
                  Aucun
                </Button>
                <Button size="sm" className="h-7 text-[11px]" onClick={() => setConfirmShip(true)} disabled={shipMut.isPending}>
                  {shipMut.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Truck className="h-3.5 w-3.5 mr-1.5" />}
                  Expédier
                </Button>
              </span>
            )}
          </div>
        </div>
      )}

      {tab === 'fil' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-3 scrollbar-transparent">
            <h3 className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">
              Fils en stock{stockFil?.client_nom ? <span className="normal-case font-normal"> · {stockFil.client_nom}</span> : null}
            </h3>
            <PanelTable<StockFilLot>
              loading={filLoading}
              rows={lotRows}
              // TRM knits à façon: only this client's yarn can run this order,
              // so "aucun lot" almost always means "aucun lot DE CE CLIENT" —
              // the same yarn may well sit in the warehouse under another
              // owner. Naming the client is what keeps the empty tab readable
              // instead of looking broken.
              emptyLabel={
                stockFil?.client_nom
                  ? `Aucun lot de fil de ${stockFil.client_nom} pour cette composition`
                  : 'Aucun lot de fil en stock'
              }
              emptyIcon={BobineIcon}
              onRowClick={canCreateOf ? (l, e) => toggleLot(l.id, e.shiftKey) : undefined}
              selectedIds={canCreateOf ? selectedLots : undefined}
              columns={[
                ...(canCreateOf ? [{
                  key: 'sel', label: '', align: 'left' as const,
                  render: (l: StockFilLot) => (
                    <Checkbox
                      checked={selectedLots.has(l.id)}
                      onClick={(e) => { e.stopPropagation(); toggleLot(l.id, (e as React.MouseEvent).shiftKey) }}
                      title="Sélectionner ce lot (MAJ + clic pour une plage)"
                    />
                  ),
                }] : []),
                { key: 'lot', label: 'Lot', align: 'left', render: (l) => <span className="font-medium tabular-nums">{l.lot || '—'}</span> },
                { key: 'ref', label: 'Référence', align: 'left', render: (l) => l.reference },
                { key: 'col', label: 'Coloris', align: 'left', render: (l) => l.coloris || '—' },
                { key: 'pct', label: '%', align: 'right', render: (l) => (l.pourcentage > 0 ? `${fmtNum(l.pourcentage)} %` : '—') },
                { key: 'emp', label: 'Emplacement', align: 'left', render: (l) => l.emplacement || '—' },
                { key: 'frs', label: 'Fournisseur', align: 'left', render: (l) => l.fournisseur || '—' },
                { key: 'cli', label: 'Client', align: 'left', render: (l) => l.client || '—' },
                { key: 'stk', label: 'Stock', align: 'right', render: (l) => <span className="font-semibold">{fmtNum(l.stock, 1)} Kgs</span> },
                { key: 'ini', label: 'Stock initial', align: 'right', render: (l) => `${fmtNum(l.stock_initial, 1)} Kgs` },
              ]}
            />
          </div>
          <div className="flex-shrink-0 px-3 py-2 border-t bg-zinc-200/50 flex items-center gap-3 text-[11px] text-muted-foreground">
            <span>
              Potentiel de{' '}
              <span className="font-semibold text-foreground tabular-nums">{fmtNum(stockFil?.potentiel_kg ?? 0, 0)} Kgs</span>
              {stockFil?.ecru_ref_label ? (
                <> de {stockFil.ecru_ref_label}{stockFil.ecru_coloris_label ? ` - ${stockFil.ecru_coloris_label}` : ''}</>
              ) : null}
            </span>
            {/* The legacy's bottom-right "Créer OF" — it only appears once lots
                are ticked, which is what tells the user the tick meant
                something. Cleared selection = no button. It also waits for the
                composition to be COVERED: with one yarn of two ticked the OF
                is not knittable, so the footer says which yarn is still
                missing instead of offering a button that would open a broken
                dialog. */}
            {canCreateOf && selectedLots.size > 0 && (
              <div className="ml-auto flex items-center gap-2 min-w-0">
                <span className="tabular-nums">
                  {selectedLots.size} lot{selectedLots.size > 1 ? 's' : ''} sélectionné{selectedLots.size > 1 ? 's' : ''}
                </span>
                <Button variant="ghost" size="sm" className="h-7 text-[11px]" onClick={clearLots}>
                  Aucun
                </Button>
                {composantsManquants.length === 0 ? (
                  <Button size="sm" className="h-7 text-[11px]" onClick={() => setCreateOfOpen(true)}>
                    <Factory className="h-3.5 w-3.5 mr-1.5" />Créer un OF
                  </Button>
                ) : (
                  <span className="truncate text-amber-700" title={composantsManquants.map((c) => `${c.ref_label}${c.coloris_label ? ` ${c.coloris_label}` : ''} (${fmtNum(c.pourcentage)} %)`).join(' · ')}>
                    Il manque un lot pour {composantsManquants.map((c) => c.ref_label).join(', ')}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'of' && (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-3 scrollbar-transparent">
            <h3 className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">
              Ordres de fabrication
            </h3>
            <PanelTable<OrdreFabrication>
              loading={ofLoading}
              rows={ordres?.ordres ?? []}
              emptyLabel="Aucun ordre de fabrication"
              emptyIcon={Factory}
              columns={[
                { key: 'no', label: 'OF N°', align: 'left', render: (o) => <span className="font-medium tabular-nums">{o.id}</span> },
                { key: 'mach', label: 'Machine', align: 'left', render: (o) => o.machine || '—' },
                { key: 'rou', label: 'Rouleaux', align: 'right', render: (o) => fmtNum(o.rouleaux) },
                { key: 'qte', label: 'Quantité', align: 'right', render: (o) => `${fmtNum(o.quantite, 1)} Kgs` },
                {
                  key: 'fin', label: 'Finir le fil', align: 'left',
                  render: (o) => (o.finir_fil ? <CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> : <span className="text-muted-foreground/50">—</span>),
                },
                { key: 'fils', label: 'Fils', align: 'left', render: (o) => (
                  <>
                    {o.fils.length > 0 ? o.fils.join(', ') : '—'}
                    {(o.hors_ref?.length ?? 0) > 0 && <HorsRefBadge fils={o.hors_ref} className="ml-1.5 align-middle" />}
                  </>
                ) },
                { key: 'rea', label: 'Réalisé', align: 'right', render: (o) => `${fmtNum(o.realise, 1)} Kgs` },
                {
                  key: 'prog', label: 'Progression', align: 'left',
                  render: (o) => (
                    <div className="flex items-center gap-2 min-w-[140px]">
                      <div className="h-1.5 flex-1 rounded-full bg-zinc-200 overflow-hidden">
                        <div
                          className={cn('h-full rounded-full', o.progression_pct >= 99.9 ? 'bg-green-500' : 'bg-accent')}
                          style={{ width: `${Math.min(100, o.progression_pct)}%` }}
                        />
                      </div>
                      <span className="tabular-nums text-[11px]">{fmtNum(o.progression_pct, 1)} %</span>
                    </div>
                  ),
                },
                {
                  key: 'etat', label: 'État', align: 'left',
                  render: (o) => o.est_termine
                    ? <Badge variant="outline" className="text-[10px] py-0 gap-1 border bg-success border-success text-white"><CheckCircle2 className="h-2.5 w-2.5" />Terminé</Badge>
                    : o.est_actif
                      ? <Badge variant="outline" className="text-[10px] py-0 gap-1 border bg-primary border-primary text-white"><Factory className="h-2.5 w-2.5" />En cours</Badge>
                      : <Badge variant="secondary" className="text-[10px] py-0">En attente</Badge>,
                },
              ]}
            />
          </div>
          <div className="flex-shrink-0 px-3 py-2 border-t bg-zinc-200/50 text-[11px] text-muted-foreground">
            {(ordres?.compatibles.length ?? 0) > 0
              ? <>Compatible sur : <span className="font-semibold text-foreground">{ordres?.compatibles.join(', ')}</span></>
              : <>Aucune fiche machine pour cette référence</>}
          </div>
        </div>
      )}

      {tab === 'expedition' && (
        <ExpeditionTab
          loading={expLoading}
          expeditions={expeditions?.expeditions ?? []}
          preferredId={shippedAvisId}
          clientNom={clientNom}
        />
      )}

      <CreateOfDialog
        open={createOfOpen}
        onClose={() => setCreateOfOpen(false)}
        presetLigneId={lineId}
        presetLotIds={Array.from(selectedLots)}
        onCreated={(id) => {
          setCreateOfOpen(false)
          clearLots()
          setCreatedOfId(id)
          // The new OF changes this line's coverage and shows up in its tab.
          queryClient.invalidateQueries({ queryKey: ['commande-trm-ordres'] })
          queryClient.invalidateQueries({ queryKey: ['commande-trm', commandeId] })
          queryClient.invalidateQueries({ queryKey: ['commandes-trm'] })
          setTab('of')
        }}
      />

      {/* Legacy prompt, verbatim: « Confirmez-vous l'expédition de cette commande ? » */}
      <ConfirmDialog
        open={confirmShip}
        variant="default"
        title="Confirmez-vous l'expédition de cette commande ?"
        description={`${shipSelected.length} pièce${shipSelected.length > 1 ? 's' : ''} (${fmtNum(shipQty, 1)} Kgs) parte${shipSelected.length > 1 ? 'nt' : ''} sur un nouvel avis d'expédition pour ${clientNom || 'le client'}.`}
        confirmLabel="Expédier"
        isPending={shipMut.isPending}
        onCancel={() => setConfirmShip(false)}
        onConfirm={() => shipMut.mutate(shipSelected.map((p) => p.id))}
      />
      <ConfirmDialog
        open={shipError !== null}
        variant="default"
        title="Expédition impossible"
        description={shipError ?? ''}
        confirmLabel="Fermer"
        onCancel={() => setShipError(null)}
        onConfirm={() => setShipError(null)}
      />

      <ConfirmDialog
        open={createdOfId !== null}
        variant="default"
        title="Ordre de fabrication créé"
        description={`L'OF n° ${createdOfId ?? ''} a été créé en attente, en fin de file du métier. Activez-le depuis Production › Gestion des OF.`}
        confirmLabel="Fermer"
        onCancel={() => setCreatedOfId(null)}
        onConfirm={() => setCreatedOfId(null)}
      />
    </div>
  )
}

/** An avis of cols / bandes only: it ships a count, it has no roll (LIVA #1381). */
const avisCompte = (e: ExpeditionRow) => (e.quantites?.length ?? 0) > 0 && e.rolls.length === 0

// ── Livraisons drawer (rectiligne lines, LIVA #1381) ────
// A rectiligne line has nothing to affect, no yarn tab, no OF: its drawer is
// the order's deliveries (the same Expédition panel as a roll line, with the
// print and email of each avis) and one gesture, « Livrer », which asks how
// many pieces of THIS line are leaving and makes an avis of them.

function LivraisonDrawer({ commande, ligne, onClose }: {
  commande: CommandeDetail
  ligne: LigneCommande
  onClose: () => void
}) {
  const commandeId = commande.IDcommande_client
  const queryClient = useQueryClient()
  // Same key as « Expédier » on the rolls; a soldée order delivers nothing.
  const canShip = useHasPermission('edit_expeditions') && commande.est_soldee !== 1
  const [livrerOpen, setLivrerOpen] = useState(false)
  // The avis « Livrer » just created: the panel opens on it, so the next
  // click can be « Imprimer ».
  const [avisId, setAvisId] = useState<number | null>(null)
  const { data: expeditions, isLoading } = useQuery<{ expeditions: ExpeditionRow[] }>({
    queryKey: ['commande-trm-expeditions', commandeId],
    queryFn: () => apiFetch(`/commandes-trm/${commandeId}/expeditions`),
  })
  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden bg-zinc-100/80">
      <div className="flex-shrink-0 flex items-center border-b bg-zinc-200/50 p-1 gap-1">
        <span className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-accent-foreground shadow-sm">
          <Truck className="h-3.5 w-3.5" />
          <span>Livraisons</span>
        </span>
        <div className="ml-auto flex items-center gap-2 pr-1">
          <span className="text-xs font-semibold tabular-nums text-muted-foreground">
            {fmtNum(ligne.expedie)} / {fmtNum(ligne.quantite)} {ligne.unite_label}
          </span>
          <Button variant="ghost" size="icon" onClick={onClose} className="h-7 w-7" title="Fermer">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <ExpeditionTab
        loading={isLoading}
        expeditions={expeditions?.expeditions ?? []}
        preferredId={avisId}
        clientNom={commande.client_nom}
        emptyLabel="Aucune livraison"
      />

      <div className="flex-shrink-0 px-3 py-2 border-t bg-zinc-200/50 flex items-center gap-4 text-[11px] text-muted-foreground tabular-nums">
        <span>Commandé <span className="font-semibold text-foreground">{fmtNum(ligne.quantite)} {ligne.unite_label}</span></span>
        <span>Livré <span className="font-semibold text-foreground">{fmtNum(ligne.expedie)} {ligne.unite_label}</span></span>
        <span>
          Reste{' '}
          <span className={cn('font-semibold', ligne.livree ? 'text-green-600' : 'text-accent')}>
            {fmtNum(ligne.reste_a_livrer ?? 0)} {ligne.unite_label}
          </span>
        </span>
        {canShip && (
          <Button size="sm" className="ml-auto h-7 text-[11px]" onClick={() => setLivrerOpen(true)}>
            <Truck className="h-3.5 w-3.5 mr-1.5" />
            Livrer
          </Button>
        )}
      </div>

      <LivrerDialog
        open={livrerOpen}
        commandeId={commandeId}
        ligne={{
          IDligne_commande_client: ligne.IDligne_commande_client,
          ref_label: ligne.ref_label,
          colori_reference: ligne.colori_reference,
          ref_designation: ligne.ref_designation,
          reste_a_livrer: ligne.reste_a_livrer ?? 0,
          unite_label: ligne.unite_label,
        }}
        onClose={() => setLivrerOpen(false)}
        onDone={(id) => {
          setLivrerOpen(false)
          setAvisId(id)
          // The lines' « Livré », the order's list card and the avis list all change.
          queryClient.invalidateQueries({ queryKey: ['commandes-trm'] })
          queryClient.invalidateQueries({ queryKey: ['commande-trm', commandeId] })
          queryClient.invalidateQueries({ queryKey: ['commande-trm-expeditions', commandeId] })
        }}
      />
    </div>
  )
}

/** Expédition tab — the legacy two-table split: shipments on the left, the
 *  pieces of the selected shipment in the middle, its info panel on the right.
 *  Scoped to the whole commande, like the legacy window. The info panel prints
 *  and emails the selected avis (LIVA #1221) — the same endpoints and dialog as
 *  Clients › Expéditions, open to every reader like there. */
function ExpeditionTab({ loading, expeditions, preferredId, clientNom, emptyLabel = 'Aucune expédition' }: {
  loading: boolean
  expeditions: ExpeditionRow[]
  /** The avis « Expédier » / « Livrer » just created — selected once the refetch brings it. */
  preferredId: number | null
  clientNom: string
  emptyLabel?: string
}) {
  const [selectedId, setSelectedId] = useState<number | null>(preferredId)
  const [emailOpen, setEmailOpen] = useState(false)
  // Derived, not reset in an effect: right after « Expédier » the cached list
  // does not hold the new avis yet, and an effect snapping to the first row
  // would lose it before the refetch lands.
  const selected = expeditions.find((e) => e.id === selectedId)
    ?? expeditions.find((e) => e.id === preferredId)
    ?? expeditions[0]
    ?? null

  if (loading) {
    return (
      <div className="flex-1 overflow-y-auto p-3 space-y-2 scrollbar-transparent">
        {[1, 2, 3].map((i) => <div key={i} className="h-10 bg-muted animate-pulse rounded-md" />)}
      </div>
    )
  }
  if (expeditions.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
        <Truck className="h-8 w-8 mb-2 opacity-50" />
        <p className="text-sm font-medium">{emptyLabel}</p>
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex gap-3 p-3 overflow-hidden">
      <div className="w-64 flex-shrink-0 overflow-y-auto scrollbar-transparent">
        <h3 className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">
          Expéditions
        </h3>
        <PanelTable<ExpeditionRow>
          loading={false}
          rows={expeditions}
          emptyLabel="Aucune expédition"
          emptyIcon={Truck}
          onRowClick={(e) => setSelectedId(e.id)}
          selectedId={selected?.id ?? null}
          columns={[
            { key: 'no', label: 'N°', align: 'left', render: (e) => <span className="font-medium tabular-nums">{e.id}</span> },
            { key: 'date', label: 'Date', align: 'left', render: (e) => (e.date ? formatHfsqlDate(e.date) : '—') },
            {
              key: 'poids', label: 'Expédié', align: 'right',
              // An avis of cols / bandes ships a count, not a weight.
              render: (e) => (avisCompte(e) ? `${fmtNum(e.quantite ?? 0)} U` : `${fmtNum(e.poids, 1)} Kg`),
            },
          ]}
        />
      </div>

      <div className="flex-1 min-w-0 overflow-y-auto scrollbar-transparent">
        {(selected?.quantites?.length ?? 0) > 0 && (
          <div className={cn((selected?.rolls.length ?? 0) > 0 && 'mb-3')}>
            <h3 className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">
              Pièces livrées{selected ? ` — expédition ${selected.id}` : ''}
            </h3>
            <PanelTable<ExpeditionQuantite & { id: number }>
              loading={false}
              rows={(selected?.quantites ?? []).map((q) => ({ ...q, id: q.IDligne_expedition }))}
              emptyLabel="Aucune pièce"
              emptyIcon={Package}
              columns={[
                {
                  key: 'ref', label: 'Référence', align: 'left',
                  render: (q) => (
                    <span className="font-medium">
                      {q.ref_label || '—'}
                      {q.colori_reference ? <span className="font-normal text-muted-foreground"> / {q.colori_reference}</span> : null}
                    </span>
                  ),
                },
                { key: 'des', label: 'Désignation', align: 'left', render: (q) => q.ref_designation || '—' },
                { key: 'qte', label: 'Quantité', align: 'right', render: (q) => <span className="font-semibold tabular-nums">{q.libelle}</span> },
              ]}
            />
          </div>
        )}
        {selected && avisCompte(selected) ? null : (<>
        <h3 className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">
          Pièces expédiées{selected ? ` — expédition ${selected.id}` : ''}
        </h3>
        <PanelTable<ExpeditionRoll>
          loading={false}
          rows={selected?.rolls ?? []}
          emptyLabel="Aucune pièce"
          emptyIcon={Package}
          columns={[
            { key: 'num', label: 'Numéro', align: 'left', render: (r) => <span className="font-medium tabular-nums">{r.numero || `#${r.id}`}</span> },
            { key: 'lot', label: 'Lot', align: 'left', render: (r) => r.lot || '—' },
            { key: 'poids', label: 'Poids', align: 'right', render: (r) => `${fmtNum(r.poids, 1)} Kg` },
            { key: 'mag', label: 'Magasin', align: 'left', render: (r) => r.magasin },
          ]}
        />
        </>)}
      </div>

      {selected && (
        <div className="w-64 flex-shrink-0 overflow-y-auto scrollbar-transparent space-y-2">
          <h3 className="text-[10px] uppercase tracking-wide text-muted-foreground font-semibold mb-1.5">
            Informations
          </h3>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              title="Imprimer l'avis d'expédition"
              onClick={() => window.open(`${API_URL}/expeditions-trm/${selected.id}/pdf`, '_blank')}
            >
              <Printer className="h-3.5 w-3.5 mr-1.5" />Imprimer
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              title="Envoyer l'avis d'expédition par email"
              onClick={() => setEmailOpen(true)}
            >
              <AtSign className="h-3.5 w-3.5 mr-1.5" />Envoyer
            </Button>
          </div>
          <div className="p-3 rounded-lg border bg-card shadow-sm space-y-2">
            <KV label="Date" value={selected.date ? formatHfsqlDate(selected.date) : '—'} />
            <KV label="Transporteur" value={selected.transporteur || '—'} />
            {avisCompte(selected)
              ? <KV label="Quantité" value={`${fmtNum(selected.quantite ?? 0)} U`} />
              : <KV label="Poids" value={`${fmtNum(selected.poids, 1)} Kg`} />}
            <KV label="Validée" value={selected.est_valide ? 'Oui' : 'Non'} />
            <KV label="Facturée" value={selected.est_facture ? 'Oui' : 'Non'} />
          </div>
          {selected.adresse && (
            <div className="p-3 rounded-lg border bg-card shadow-sm">
              <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" />Adresse de livraison
              </p>
              <AdresseLines adresse={selected.adresse} />
            </div>
          )}
          {!!selected.observation_bl?.trim() && (
            <div className="p-3 rounded-lg border bg-card shadow-sm">
              <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5" />Observations BL
              </p>
              <p className="text-sm text-muted-foreground whitespace-pre-line">{selected.observation_bl.trim()}</p>
            </div>
          )}
        </div>
      )}

      {/* Same dialog as Clients › Expéditions: the avis PDF attached, the
          client's contacts ticked « envoi BL » preselected. */}
      {selected && (
        <SendEmailDialog
          open={emailOpen}
          onClose={() => setEmailOpen(false)}
          contextLabel={clientNom || undefined}
          queryKey={['expedition-trm-email-defaults', selected.id]}
          loadDefaults={() => apiFetch(`/expeditions-trm/${selected.id}/email-defaults`)}
          pdfUrl={`${API_URL}/expeditions-trm/${selected.id}/pdf`}
          pdfAttachmentLabel={`BL-TRM-${selected.id}.pdf`}
          onSend={(p) => postEmail(`${API_URL}/expeditions-trm/${selected.id}/email`, p, { includeAttachPdf: true })}
        />
      )}
    </div>
  )
}

// ── Line create/edit dialog ────────────────────────────

// ── Délai dialog (LIVA #1123) ──────────────────────────
// One field, so a §18.A dialog at its smallest. On a mirrored line the date
// goes to both ledgers: the TRM line and the ETM sst line behind it, which
// leaves « Attente délai » for « En cours » — the legacy TRM window's
// answer to ETM. The hint says so, because that write is visible from ETM.

function DelaiDialog({ line, onClose, onSuccess }: {
  line: LigneCommande | null
  onClose: () => void
  onSuccess: () => void
}) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const lineId = line?.IDligne_commande_client ?? null
  useEffect(() => {
    setValue(line ? hfsqlDateToInput(line.date_livraison) : '')
    setError(null)
  }, [lineId]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveMut = useMutation({
    mutationFn: () => apiFetch(`/commandes-trm/lignes/${lineId}/delai`, {
      method: 'PUT',
      body: JSON.stringify({ date_livraison: value ? inputDateToHfsql(value) : '' }),
    }),
    onSuccess: (r: any) => {
      if (r?.sst_status === 'failed') {
        setError('Le délai est enregistré côté TRM mais n\'a pas pu remonter sur la commande ETM. Réessayez, ou saisissez-le depuis ETM.')
        return
      }
      onSuccess()
    },
    onError: (e: any) => {
      // The API's own sentence when it has one (a délai brought earlier without an urgency…).
      setError(e?.message?.includes('commande_soldee')
        ? 'Commande soldée — rouvrez-la pour changer le délai.'
        : e?.body?.message ?? 'Le délai n\'a pas pu être enregistré.')
    },
  })

  const isMirror = (line?.IDligne_commande_ETM ?? 0) > 0
  const urgence = urgenceARepondre(line?.urgence) ? line!.urgence! : null
  const open = line !== null

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-sm" onClose={onClose}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-accent" />
            Délai de fabrication
          </DialogTitle>
        </DialogHeader>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => { e.preventDefault(); if (!saveMut.isPending) saveMut.mutate() }}
        >
          {line && (
            <p className="text-sm text-muted-foreground truncate">
              {line.ref_label || '—'}
              {line.colori_reference ? ` / ${line.colori_reference}` : ''}
              {' · '}{fmtNum(line.quantite, 1)} {line.unite_label}
            </p>
          )}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Date de fin de fabrication</label>
            <input
              type="date" value={value} autoFocus
              onChange={(e) => setValue(e.target.value)}
              className={cn(inputClass, 'h-9')}
            />
          </div>
          {urgence && (
            <p className="text-[11px] flex items-start gap-1.5">
              <UrgenceIcon className="mt-0.5" />
              <span>
                <span className="font-medium">Ets Malterre a passé cette ligne en urgence</span>
                {urgence.dateSouhaitee ? ` et la souhaite pour le ${jjmmIso(urgence.dateSouhaitee)}` : ''}.
                {' '}Donnez la date que vous pouvez tenir{line?.date_livraison ? ' : plus tôt que le délai actuel, c’est accepter l’urgence' : ''}.
              </span>
            </p>
          )}
          {isMirror && (
            <p className="text-[11px] text-muted-foreground flex items-start gap-1.5">
              <Link2 className="h-3 w-3 flex-shrink-0 mt-0.5" />
              <span>
                Cette date remonte sur la commande sous-traitant ETM
                {line?.attente_delai ? ' et la passe d\'« Attente délai » à « En cours »' : ''}.
                {line?.date_livraison && !line?.date_delai_initiale ? ' Le délai d\'origine sera conservé côté ETM.' : ''}
              </span>
            </p>
          )}
          {error && (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">{error}</div>
          )}
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
            <Button type="submit" disabled={saveMut.isPending}>
              <Save className="h-3.5 w-3.5 mr-1.5" />
              {saveMut.isPending ? 'Enregistrement...' : 'Enregistrer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const emptyLineForm = {
  IDreference: 0,
  IDcolori: 0,
  quantite: '',
  prix: '',
  date_livraison: '',
  commentaire: '',
}

function LineFormDialog({
  open, commandeId, line, onClose, onSuccess,
}: {
  open: boolean
  commandeId: number
  line: LigneCommande | null
  onClose: () => void
  onSuccess: () => void
}) {
  const [form, setForm] = useState(emptyLineForm)
  // Circulaire (écru, type 1) or rectiligne (cols / bandes, type 4) — the
  // legacy line editor's SEL_TypeRef. Chosen on a new line, fixed afterwards.
  const [kind, setKind] = useState<'circulaire' | 'rectiligne'>('circulaire')
  const isRecti = kind === 'rectiligne'

  useEffect(() => {
    if (!open) return
    setKind(line?.type === LINE_TYPE_RECTILIGNE ? 'rectiligne' : 'circulaire')
    setForm(line ? {
      IDreference: line.IDreference,
      IDcolori: line.IDcolori,
      quantite: line.quantite ? String(line.quantite) : '',
      // `prix` is a 4-byte real in HFSQL, so a price saved as 2,88 reads back
      // 2.880000114440918 and the field showed all 16 digits. Round the float
      // noise away at 4 decimals — enough to keep a genuine 4-decimal price
      // (the ETM-mirrored lines carry them) while collapsing the artefact.
      prix: line.prix ? String(Math.round(line.prix * 1e4) / 1e4) : '',
      date_livraison: hfsqlDateToInput(line.date_livraison),
      commentaire: line.commentaire ?? '',
    } : emptyLineForm)
  }, [open, line])

  const { data: refs } = useQuery<RefEcru[]>({
    queryKey: ['trm-refs-ecru'],
    queryFn: () => apiFetch('/commandes-trm/lookups/refs-ecru'),
    enabled: open && !isRecti,
  })
  const { data: coloris } = useQuery<ColoriEcru[]>({
    queryKey: ['trm-colori-ecru', form.IDreference],
    queryFn: () => apiFetch(`/commandes-trm/lookups/colori-ecru?ref_ecru=${form.IDreference}`),
    enabled: open && !isRecti && form.IDreference > 0,
  })
  // Rectiligne catalog (non-archived, like the legacy combo) + its coloris.
  const { data: refsRecti } = useQuery<RefRectiligne[]>({
    queryKey: ['refs-rectiligne', 'en_cours'],
    queryFn: () => apiFetch('/references-rectiligne?archived=0'),
    enabled: open && isRecti,
  })
  const { data: colorisRecti } = useQuery<Array<{ IDcoloris_rectiligne: number; coloris: string }>>({
    queryKey: ['rectiligne-coloris', form.IDreference],
    queryFn: () => apiFetch(`/references-rectiligne/lookups/coloris?ref=${form.IDreference}`),
    enabled: open && isRecti && form.IDreference > 0,
  })
  const rectiRef = isRecti ? (refsRecti ?? []).find((r) => r.IDref_rectiligne === form.IDreference) : undefined
  const unitLabel = isRecti ? (({ 1: 'Kg', 3: 'Ml', 5: 'm²' } as Record<number, string>)[rectiRef?.unite ?? 4] ?? 'U') : 'Kgs'

  // Suggested price — max(prix de revient / 0,7, ref_ecru.prix): the base is
  // a floor on the sale price, retained flat when it wins — the same rule the
  // ETM bridge writes on a mirrored line (one rule since 2026-09-11, LIVA
  // #1151). Advisory only: the field stays editable and is never overwritten
  // once the user has typed a price.
  const qteNum = Number(form.quantite) || 0
  const { data: priceHint } = useQuery<{
    priceable: boolean; prix: number; cout: number; prix_calcule: number; base: number; retenu: 'revient' | 'base'
  }>({
    queryKey: ['trm-line-price', form.IDreference, qteNum],
    queryFn: () => apiFetch(`/commandes-trm/lookups/line-price?ref=${form.IDreference}&quantite=${qteNum}`),
    // The knitting cost model is circular-only: no suggestion on a col.
    enabled: open && !isRecti && form.IDreference > 0 && qteNum > 0,
  })

  const saveMut = useMutation({
    mutationFn: () => {
      const body = JSON.stringify({
        type: isRecti ? LINE_TYPE_RECTILIGNE : 1,
        IDreference: form.IDreference,
        IDcolori: form.IDcolori,
        quantite: Number(form.quantite) || 0,
        prix: Number(form.prix) || 0,
        date_livraison: form.date_livraison ? inputDateToHfsql(form.date_livraison) : '',
        commentaire: form.commentaire,
      })
      return line
        ? apiFetch(`/commandes-trm/lignes/${line.IDligne_commande_client}`, { method: 'PUT', body })
        : apiFetch(`/commandes-trm/${commandeId}/lignes`, { method: 'POST', body })
    },
    onSuccess,
  })

  const canSave = form.IDreference > 0 && (Number(form.quantite) || 0) > 0

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg" onClose={onClose}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isRecti ? <Spline className="h-5 w-5 text-accent" /> : <TmRollIcon className="h-5 w-5 text-accent" />}
            {line ? 'Modifier la ligne' : 'Ajouter une ligne'}
          </DialogTitle>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          {!line && (
            <div className="flex gap-1">
              {([['circulaire', 'Circulaire (tombé métier)'], ['rectiligne', 'Rectiligne (cols, bandes)']] as const).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => { if (k !== kind) { setKind(k); setForm((f) => ({ ...f, IDreference: 0, IDcolori: 0, prix: '' })) } }}
                  className={cn(
                    'flex-1 px-2 py-1 text-xs rounded-md transition-colors',
                    kind === k ? 'bg-accent text-accent-foreground shadow-sm font-medium' : 'text-muted-foreground hover:bg-accent/10',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">{isRecti ? 'Référence rectiligne' : 'Référence tombé métier'}</label>
            {isRecti ? (
              <SearchableCombobox<RefRectiligne>
                options={refsRecti ?? []}
                value={form.IDreference}
                // The reference brings its price per piece (legacy behaviour).
                onChange={(id) => {
                  const r = (refsRecti ?? []).find((x) => x.IDref_rectiligne === id)
                  setForm((f) => ({ ...f, IDreference: id, IDcolori: 0, prix: r && r.prix > 0 ? String(r.prix) : f.prix }))
                }}
                getId={(r) => r.IDref_rectiligne}
                getPrimary={(r) => r.reference}
                getSecondary={(r) => r.designation}
                placeholder="Choisir un col / une bande"
              />
            ) : (
              <SearchableCombobox<RefEcru>
                options={refs ?? []}
                value={form.IDreference}
                onChange={(id) => setForm((f) => ({ ...f, IDreference: id, IDcolori: 0 }))}
                getId={(r) => r.IDref_ecru}
                getPrimary={(r) => r.reference}
                getSecondary={(r) => r.designation}
                placeholder="Choisir une référence"
              />
            )}
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Coloris</label>
            <PopoverSelect
              options={isRecti
                ? (colorisRecti ?? []).map((c) => ({ id: c.IDcoloris_rectiligne, primary: c.coloris }))
                : (coloris ?? []).map((c) => ({ id: c.IDcolori_ecru, primary: c.reference }))}
              value={form.IDcolori}
              onChange={(id) => setForm((f) => ({ ...f, IDcolori: id }))}
              emptyLabel="—"
              disabled={form.IDreference <= 0}
              disabledTitle="Choisissez d'abord une référence"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Quantité ({unitLabel})</label>
              <input
                type="number" step="0.01" value={form.quantite}
                onChange={(e) => setForm((f) => ({ ...f, quantite: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Prix (€/{isRecti ? unitLabel : 'Kg'})</label>
              <input
                type="number" step="0.01" value={form.prix}
                onChange={(e) => setForm((f) => ({ ...f, prix: e.target.value }))}
                className={inputClass}
              />
            </div>
          </div>
          {/* Where the suggested price comes from. A small read-only panel and
              not a sentence: it is a two-assiette comparison, and the prose
              version ("Prix de revient 2,02 € + 30 % de marge — base fiche
              2,01 €, plus basse") made the reader work out which number won.
              The legacy window proposes the bare base (ref_ecru.prix) and
              never the marged cost, so without this the two apps could quote
              different numbers with no explanation. */}
          {!!priceHint?.priceable && (
            <div className="rounded-md border border-border/60 bg-zinc-100/70 px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Tarif suggéré
                  </p>
                  <p className="text-base font-semibold leading-tight tabular-nums">
                    {fmtNum(priceHint.prix, 2)}{' '}
                    <span className="text-xs font-normal text-muted-foreground">€/Kg</span>
                  </p>
                </div>
                <Button
                  type="button" variant="outline" size="sm"
                  className="h-7 shrink-0 px-2.5 text-[11px]"
                  onClick={() => setForm((f) => ({ ...f, prix: String(priceHint.prix) }))}
                >
                  Appliquer
                </Button>
              </div>
              <div className="border-t border-border/60 pt-2">
                <TarifAssiettes tarif={priceHint} />
              </div>
              <p className="text-[10px] leading-snug text-muted-foreground">{REGLE_TARIF}</p>
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Date de livraison</label>
            <input
              type="date" value={form.date_livraison}
              onChange={(e) => setForm((f) => ({ ...f, date_livraison: e.target.value }))}
              className={cn(inputClass, 'h-9')}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Commentaire</label>
            {/* bg-white, not the design-system default bg-background: on a white
                dialog that warm off-white reads grey next to the other fields,
                which all use inputClass (bg-white). */}
            <textarea
              rows={2} value={form.commentaire}
              onChange={(e) => setForm((f) => ({ ...f, commentaire: e.target.value }))}
              className="w-full rounded-md border border-input bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-y"
            />
          </div>
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button onClick={() => saveMut.mutate()} disabled={!canSave || saveMut.isPending}>
            {saveMut.isPending
              ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Enregistrement...</>
              : <><Save className="h-3.5 w-3.5 mr-1.5" />Enregistrer</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Right Panel: Sidebar with Tabs ─────────────────────

type SidebarTab = 'info' | 'adresses'

function DetailSidebar({
  commande, isLoading, isEditing,
  editDateCommande, onEditDateCommandeChange,
  editRefClient, onEditRefClientChange,
  editCommentaire, onEditCommentaireChange,
  editCommentaireInterne, onEditCommentaireInterneChange,
  editIDModePaiement, onEditIDModePaiementChange,
  editIDEcheance, onEditIDEcheanceChange,
  editRemise, onEditRemiseChange,
  editIDAdresseFacturation, onEditIDAdresseFacturationChange,
  editIDAdresseLivraison, onEditIDAdresseLivraisonChange,
  onToggleEtat, isTogglingEtat,
}: {
  commande: CommandeDetail | null
  isLoading: boolean
  isEditing: boolean
  editDateCommande: string; onEditDateCommandeChange: (v: string) => void
  editRefClient: string; onEditRefClientChange: (v: string) => void
  editCommentaire: string; onEditCommentaireChange: (v: string) => void
  editCommentaireInterne: string; onEditCommentaireInterneChange: (v: string) => void
  editIDModePaiement: number; onEditIDModePaiementChange: (v: number) => void
  editIDEcheance: number; onEditIDEcheanceChange: (v: number) => void
  editRemise: string; onEditRemiseChange: (v: string) => void
  editIDAdresseFacturation: number; onEditIDAdresseFacturationChange: (v: number) => void
  editIDAdresseLivraison: number; onEditIDAdresseLivraisonChange: (v: number) => void
  onToggleEtat: () => void
  isTogglingEtat: boolean
}) {
  const [activeTab, setActiveTab] = useState<SidebarTab>('info')

  // Loaded unconditionally: view mode needs them to resolve the labels, and
  // gating on isEditing left the panel showing "—" until the editor opened.
  const { data: modesPaiement } = useQuery<ModePaiement[]>({
    queryKey: ['trm-modes-paiement'],
    queryFn: () => apiFetch('/commandes-trm/lookups/modes-paiement'),
  })
  const { data: echeances } = useQuery<Echeance[]>({
    queryKey: ['trm-echeances'],
    queryFn: () => apiFetch('/commandes-trm/lookups/echeances'),
  })
  const { data: adresses } = useQuery<AdresseLookup[]>({
    queryKey: ['trm-adresses', commande?.IDclient],
    queryFn: () => apiFetch(`/commandes-trm/lookups/adresses?client=${commande?.IDclient}`),
    enabled: isEditing && !!commande?.IDclient,
  })

  if (isLoading) return (
    <div className="w-96 flex-shrink-0 bg-muted/30 rounded-xl border p-4 space-y-4">
      <div className="flex gap-2">{[1, 2].map((i) => <div key={i} className="h-8 flex-1 bg-muted animate-pulse rounded-md" />)}</div>
      {[1, 2, 3].map((i) => <div key={i} className="h-24 bg-muted animate-pulse rounded-lg" />)}
    </div>
  )
  if (!commande) return null

  const tabs: { key: SidebarTab; label: string; icon: React.ElementType }[] = [
    { key: 'info', label: 'Info', icon: Info },
    { key: 'adresses', label: 'Adresses', icon: MapPin },
  ]

  return (
    <div className="w-96 flex-shrink-0 flex flex-col gap-3 min-h-0">
      <div className="flex-1 min-h-0 rounded-xl border flex flex-col overflow-hidden bg-zinc-100/80">
        <div className="flex border-b p-1 gap-1 rounded-t-xl bg-zinc-200/50">
          {tabs.map((tab) => {
            const Icon = tab.icon
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  'flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-sm font-medium rounded-md transition-colors',
                  activeTab === tab.key ? 'bg-accent text-accent-foreground shadow-sm' : 'text-muted-foreground hover:bg-accent/10',
                )}
              >
                <Icon className="h-3.5 w-3.5" />{tab.label}
              </button>
            )
          })}
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2 scrollbar-transparent">
          {activeTab === 'info' && (
            <InfoTab
              commande={commande} isEditing={isEditing}
              modesPaiement={modesPaiement ?? []} echeances={echeances ?? []}
              editDateCommande={editDateCommande} onEditDateCommandeChange={onEditDateCommandeChange}
              editRefClient={editRefClient} onEditRefClientChange={onEditRefClientChange}
              editCommentaire={editCommentaire} onEditCommentaireChange={onEditCommentaireChange}
              editCommentaireInterne={editCommentaireInterne} onEditCommentaireInterneChange={onEditCommentaireInterneChange}
              editIDModePaiement={editIDModePaiement} onEditIDModePaiementChange={onEditIDModePaiementChange}
              editIDEcheance={editIDEcheance} onEditIDEcheanceChange={onEditIDEcheanceChange}
              editRemise={editRemise} onEditRemiseChange={onEditRemiseChange}
            />
          )}
          {activeTab === 'adresses' && (
            <AdressesTab
              commande={commande} isEditing={isEditing} adresses={adresses ?? []}
              editIDAdresseFacturation={editIDAdresseFacturation} onEditIDAdresseFacturationChange={onEditIDAdresseFacturationChange}
              editIDAdresseLivraison={editIDAdresseLivraison} onEditIDAdresseLivraisonChange={onEditIDAdresseLivraisonChange}
            />
          )}
        </div>
      </div>
      <StatusFooter
        etat={commande.est_soldee}
        onToggle={onToggleEtat}
        isToggling={isTogglingEtat}
        // A mirror's état is TRM's own (its content stays ETM's): it can be
        // soldée here once every OF is terminé and every roll shipped. The
        // API enforces it; the Info tab names what still blocks.
        disabled={isEditing || clotureBlockers(commande).length > 0}
        disabledReason={clotureBlockers(commande).length > 0
          ? `Solder impossible : ${clotureBlockers(commande).join(' · ')}`
          : undefined}
      />
    </div>
  )
}

function StatusFooter({ etat, onToggle, isToggling, disabled, disabledReason }: {
  etat: number
  onToggle: () => void
  isToggling: boolean
  disabled: boolean
  disabledReason?: string
}) {
  const isTerminee = etat === 1
  const Icon = isTerminee ? CheckCircle2 : Clock
  const label = isTerminee ? 'Soldée' : 'En cours'
  const actionLabel = isTerminee ? 'Rouvrir' : 'Solder'
  const ActionIcon = isTerminee ? Clock : CheckCircle2
  return (
    <div className={cn('flex-shrink-0 rounded-xl border shadow-sm overflow-hidden flex items-stretch h-11', isTerminee ? 'bg-success border-success' : 'bg-primary border-primary')}>
      <div className="flex items-center gap-2 px-3 flex-1 text-white min-w-0">
        <Icon className="h-4 w-4 flex-shrink-0" />
        <span className="text-sm font-bold uppercase tracking-wide truncate">{label}</span>
      </div>
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled || isToggling}
        title={disabledReason ?? (isTerminee ? 'Marquer en cours' : 'Marquer soldée')}
        className="px-3.5 bg-white/15 hover:bg-white/25 active:bg-white/30 disabled:bg-white/5 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-semibold border-l border-white/25 flex items-center gap-1.5 transition-colors"
      >
        <ActionIcon className="h-3.5 w-3.5" />{actionLabel}
      </button>
    </div>
  )
}

// ── Notice — something happened, nothing to decide ─────────────

/** One sentence and « Fermer ». Not a ConfirmDialog: that one always offers
 *  « Annuler » next to its action, and there is nothing to cancel here. Open
 *  while `message` is set; the last sentence stays during the close animation. */
function NoticeDialog({ title, message, onClose }: { title: string; message: string | null; onClose: () => void }) {
  const lastMessage = useRef('')
  if (message !== null) lastMessage.current = message
  return (
    <AlertDialog open={message !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{message ?? lastMessage.current}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="mt-4">
          <Button onClick={onClose} autoFocus>Fermer</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// ── Solder — banded confirmation (mps_designer §18.D band, LIVA #1171) ──

/** One sentence, then the decision. No bilan: Vincent asked for it simple
 *  and brief (2026-09-17) — the fiche behind already shows the figures. */
function SolderDialog({ open, onOpenChange, commande, isPending, onConfirm }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  commande: CommandeDetail
  isPending: boolean
  onConfirm: () => void
}) {
  const numero = commande.numero ?? commande.IDcommande_client
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!isPending) onOpenChange(o) }}>
      <DialogContent className="max-w-md p-0 border-0 bg-primary overflow-hidden flex flex-col">
        <div className="flex-shrink-0 flex items-center gap-2.5 rounded-t-lg border-b-2 border-gold bg-primary px-4 py-2.5">
          <div className="h-8 w-8 flex-shrink-0 rounded-lg flex items-center justify-center shadow-sm bg-gold text-gold-foreground">
            <CheckCircle2 className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-heading font-bold tracking-tight truncate text-primary-foreground">
              Solder la commande n° {numero}
            </h2>
            <p className="text-xs text-white/70 truncate">
              {commande.client_nom || '—'}
              {!!commande.ref_client && <> • {commande.ref_client}</>}
            </p>
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8 text-white/80 hover:bg-white/15 hover:text-white flex-shrink-0" title="Fermer" onClick={() => onOpenChange(false)} disabled={isPending}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="bg-zinc-100 px-4 py-4">
          <div className="rounded-lg border border-border/60 bg-card px-3 py-2.5 shadow-sm flex items-center gap-3">
            {commande.is_mirror ? (
              <>
                <div className="h-8 w-8 rounded-md flex items-center justify-center flex-shrink-0 bg-primary/10">
                  <Lock className="h-4 w-4 text-primary" />
                </div>
                <p className="text-sm">ETM la verra « Soldée par TRM ».</p>
              </>
            ) : (
              <>
                <div className="h-8 w-8 rounded-md flex items-center justify-center flex-shrink-0 bg-green-500/10">
                  <CheckCircle2 className="h-4 w-4 text-green-600" />
                </div>
                <p className="text-sm">La commande passera en « Soldée ».</p>
              </>
            )}
          </div>
        </div>

        <div className="flex-shrink-0 flex items-center gap-2 justify-end rounded-b-lg border-t border-border/60 bg-zinc-200 px-4 py-3">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
            <X className="h-4 w-4 mr-2" />Annuler
          </Button>
          <Button onClick={onConfirm} disabled={isPending}>
            {isPending ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />}
            Solder
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ── Sidebar Tab: Info ──────────────────────────────────

function InfoTab({
  commande, isEditing, modesPaiement, echeances,
  editDateCommande, onEditDateCommandeChange,
  editRefClient, onEditRefClientChange,
  editCommentaire, onEditCommentaireChange,
  editCommentaireInterne, onEditCommentaireInterneChange,
  editIDModePaiement, onEditIDModePaiementChange,
  editIDEcheance, onEditIDEcheanceChange,
  editRemise, onEditRemiseChange,
}: {
  commande: CommandeDetail
  isEditing: boolean
  modesPaiement: ModePaiement[]
  echeances: Echeance[]
  editDateCommande: string; onEditDateCommandeChange: (v: string) => void
  editRefClient: string; onEditRefClientChange: (v: string) => void
  editCommentaire: string; onEditCommentaireChange: (v: string) => void
  editCommentaireInterne: string; onEditCommentaireInterneChange: (v: string) => void
  editIDModePaiement: number; onEditIDModePaiementChange: (v: number) => void
  editIDEcheance: number; onEditIDEcheanceChange: (v: number) => void
  editRemise: string; onEditRemiseChange: (v: string) => void
}) {
  const modeLabel = modesPaiement.find((m) => m.IDmode_paiement === commande.IDmode_paiement)?.libelle
  const echeanceLabel = echeances.find((e) => e.IDecheance === commande.IDecheance)?.libelle
  const smallInput = 'h-7 px-2 text-sm rounded-md border border-input bg-white focus:outline-none focus:ring-2 focus:ring-ring text-right w-[120px]'

  // No « Production » card here (LIVA #1125): the Commandé / Produit totals were
  // the third copy of what the list card and each line already show.

  return (
    <div className="space-y-3">
      {commande.is_mirror && (
        <div className="flex items-start gap-2 p-3 rounded-lg border border-border/60 bg-zinc-200/40 text-[11px] text-muted-foreground">
          <Lock className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p>
              Commande pilotée par ETM (commande sous-traitant n° {commande.IDcommande_ETM}).
              Son contenu est en lecture seule ici — modifiez-le depuis ETM.
            </p>
            {commande.est_soldee !== 1 && (clotureBlockers(commande).length > 0 ? (
              <p className="text-amber-800 font-medium">
                Solder impossible : {clotureBlockers(commande).join(' · ')}.
              </p>
            ) : (
              <p>
                Elle peut être soldée ici — ses OF sont terminés et ses rouleaux
                expédiés. ETM la verra « Soldée par TRM » et clôturera sa propre commande.
              </p>
            ))}
          </div>
        </div>
      )}

      <div className={cn('p-3 rounded-lg border bg-card shadow-sm space-y-2', isEditing && editSectionClass)}>
        <KV label="Client" value={commande.client_nom || '—'} />
        <KV label="Date commande" value={isEditing ? (
          <input type="date" value={editDateCommande} onChange={(e) => onEditDateCommandeChange(e.target.value)}
            className="h-7 px-2 text-sm rounded-md border border-input bg-white focus:outline-none focus:ring-2 focus:ring-ring text-right" />
        ) : (commande.date_commande ? formatHfsqlDate(commande.date_commande) : '—')} />
        {/* Réf. client carries long free text ("commande 8974, 128") — in edit
            mode the input flexes to all the width left of the label. */}
        {isEditing ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground flex-shrink-0">Réf. client</span>
            <input type="text" value={editRefClient} onChange={(e) => onEditRefClientChange(e.target.value)}
              className="flex-1 min-w-0 h-7 px-2 text-sm rounded-md border border-input bg-white focus:outline-none focus:ring-2 focus:ring-ring text-right" />
          </div>
        ) : (
          <KV label="Réf. client" value={commande.ref_client || '—'} />
        )}
        <KV label="Mode paiement" value={isEditing ? (
          <PopoverSelect size="sm" options={modesPaiement.map((m) => ({ id: m.IDmode_paiement, primary: m.libelle }))}
            value={editIDModePaiement} onChange={onEditIDModePaiementChange} emptyLabel="—" />
        ) : (modeLabel || '—')} />
        <KV label="Échéance" value={isEditing ? (
          <PopoverSelect size="sm" options={echeances.map((e) => ({ id: e.IDecheance, primary: e.libelle }))}
            value={editIDEcheance} onChange={onEditIDEcheanceChange} emptyLabel="—" />
        ) : (echeanceLabel || '—')} />
        <KV label="Remise (%)" value={isEditing ? (
          <input type="number" value={editRemise} onChange={(e) => onEditRemiseChange(e.target.value)} className={smallInput} />
        ) : (commande.remise ? fmtNum(commande.remise, 1) : '—')} />
      </div>

      <div className={cn('p-3 rounded-lg border bg-card shadow-sm', isEditing && editSectionClass)}>
        <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
          <MessageSquare className="h-3.5 w-3.5" />Commentaire sur le bon de commande
        </p>
        {isEditing ? (
          <textarea value={editCommentaire} onChange={(e) => onEditCommentaireChange(e.target.value)} rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-y" />
        ) : commande.commentaire?.trim() ? (
          <p className="text-sm text-muted-foreground whitespace-pre-line">{commande.commentaire.trim()}</p>
        ) : (
          <p className="text-sm text-muted-foreground italic">Aucun commentaire</p>
        )}
      </div>

      <div className={cn('p-3 rounded-lg border bg-card shadow-sm', isEditing && editSectionClass)}>
        <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
          <MessageSquare className="h-3.5 w-3.5" />Journal
        </p>
        {isEditing ? (
          <textarea value={editCommentaireInterne} onChange={(e) => onEditCommentaireInterneChange(e.target.value)} rows={3}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-y" />
        ) : commande.commentaire_interne?.trim() ? (
          <p className="text-sm text-muted-foreground whitespace-pre-line">{commande.commentaire_interne.trim()}</p>
        ) : (
          <p className="text-sm text-muted-foreground italic">Journal vide</p>
        )}
      </div>

      {/* Fiche client — client.commentaire, read-only here; edited from Clients › Gestion. */}
      {!!commande.client_fiche && (
        <div className="p-3 rounded-lg border bg-card shadow-sm">
          <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
            <ClipboardList className="h-3.5 w-3.5" />Fiche client
          </p>
          <p className="text-sm text-muted-foreground whitespace-pre-line">{commande.client_fiche}</p>
        </div>
      )}
    </div>
  )
}

// ── Sidebar Tab: Adresses ──────────────────────────────

function AdresseLines({ adresse }: { adresse: AdresseLite }) {
  return (
    <div className="text-xs text-muted-foreground space-y-0.5">
      {adresse.nom && <p className="font-medium text-foreground">{adresse.nom}</p>}
      {adresse.adresse1 && <p>{adresse.adresse1}</p>}
      {adresse.adresse2 && <p>{adresse.adresse2}</p>}
      {adresse.adresse3 && <p>{adresse.adresse3}</p>}
      {(adresse.cp || adresse.ville) && <p>{[adresse.cp, adresse.ville].filter(Boolean).join(' ')}</p>}
      {adresse.pays && <p>{adresse.pays}</p>}
    </div>
  )
}

function AdressesTab({
  commande, isEditing, adresses,
  editIDAdresseFacturation, onEditIDAdresseFacturationChange,
  editIDAdresseLivraison, onEditIDAdresseLivraisonChange,
}: {
  commande: CommandeDetail
  isEditing: boolean
  adresses: AdresseLookup[]
  editIDAdresseFacturation: number; onEditIDAdresseFacturationChange: (v: number) => void
  editIDAdresseLivraison: number; onEditIDAdresseLivraisonChange: (v: number) => void
}) {
  return (
    <div className="space-y-3">
      <AdresseCard label="Facturation" adresse={commande.adresse_facturation} isEditing={isEditing}
        options={adresses} selectedId={editIDAdresseFacturation} onSelect={onEditIDAdresseFacturationChange} />
      <AdresseCard label="Livraison" adresse={commande.adresse_livraison} isEditing={isEditing}
        options={adresses} selectedId={editIDAdresseLivraison} onSelect={onEditIDAdresseLivraisonChange} />
    </div>
  )
}

function AdresseCard({
  label, adresse, isEditing, options, selectedId, onSelect,
}: {
  label: string
  adresse: AdresseLite | null
  isEditing: boolean
  options: AdresseLookup[]
  selectedId: number
  onSelect: (id: number) => void
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const displayAdresse: AdresseLite | null = isEditing
    ? (options.find((o) => o.IDadresse === selectedId) ?? adresse)
    : adresse
  return (
    <div className={cn('p-3 rounded-lg border bg-card shadow-sm', isEditing && editSectionClass)}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{label}</p>
        {isEditing && (
          <Button variant="outline" size="sm" className="h-6 px-2 text-[11px] gap-1" onClick={() => setPickerOpen(true)}>
            <Search className="h-3 w-3" />Choisir
          </Button>
        )}
      </div>
      {displayAdresse ? (
        <AdresseLines adresse={displayAdresse} />
      ) : (
        <p className="text-sm text-muted-foreground italic">Aucune adresse</p>
      )}
      <AdressePickerDialog open={pickerOpen} onClose={() => setPickerOpen(false)} label={label}
        options={options} selectedId={selectedId} onSelect={(id) => { onSelect(id); setPickerOpen(false) }} />
    </div>
  )
}

function AdressePickerDialog({
  open, onClose, label, options, selectedId, onSelect,
}: {
  open: boolean
  onClose: () => void
  label: string
  options: AdresseLookup[]
  selectedId: number
  onSelect: (id: number) => void
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg space-y-4" onClose={onClose}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-accent" />Choisir une adresse de {label.toLowerCase()}
          </DialogTitle>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto space-y-2 px-1">
          {options.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
              <MapPin className="h-10 w-10 mb-2 opacity-40" /><p className="text-sm">Aucune adresse disponible</p>
            </div>
          ) : options.map((a) => {
            const isSelected = a.IDadresse === selectedId
            return (
              <button
                key={a.IDadresse}
                type="button"
                onClick={() => onSelect(a.IDadresse)}
                className={cn('w-full text-left p-3 rounded-lg border transition-all',
                  isSelected ? 'border-accent bg-accent/5 ring-1 ring-accent' : 'border-border bg-card hover:border-accent/50 hover:bg-accent/[0.02]')}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-medium text-sm truncate">{a.nom || `Adresse #${a.IDadresse}`}</p>
                      {!!a.est_defaut_facturation && <Badge variant="outline" className="text-[10px] py-0">Facturation</Badge>}
                      {!!a.est_defaut_livraison && <Badge variant="outline" className="text-[10px] py-0">Livraison</Badge>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 space-y-0.5">
                      {a.adresse1 && <p className="truncate">{a.adresse1}</p>}
                      {(a.cp || a.ville) && <p>{[a.cp, a.ville].filter(Boolean).join(' ')}</p>}
                      {a.pays && <p>{a.pays}</p>}
                    </div>
                  </div>
                  {isSelected && <CheckCircle2 className="h-4 w-4 text-accent flex-shrink-0 mt-0.5" />}
                </div>
              </button>
            )
          })}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Annuler</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Create Dialog ──────────────────────────────────────

function adresseOption(a: AdresseLookup) {
  return {
    id: a.IDadresse,
    primary: a.nom || `Adresse #${a.IDadresse}`,
    description: [a.adresse1, [a.cp, a.ville].filter(Boolean).join(' '), a.pays].filter(Boolean).join('\n'),
  }
}

function CreateCommandeDialog({ open, onClose, onCreated }: {
  open: boolean
  onClose: () => void
  onCreated: (newId: number) => void
}) {
  const [clientId, setClientId] = useState(0)
  const [dateCommande, setDateCommande] = useState<string>(() => new Date().toISOString().slice(0, 10))
  const [refClient, setRefClient] = useState('')
  const [modePaiementId, setModePaiementId] = useState(0)
  const [echeanceId, setEcheanceId] = useState(0)
  const [adresseFactId, setAdresseFactId] = useState(0)
  const [adresseLivId, setAdresseLivId] = useState(0)

  const { data: clients } = useQuery<ClientLite[]>({
    queryKey: ['trm-clients'], queryFn: () => apiFetch('/commandes-trm/lookups/clients'), enabled: open,
  })
  const { data: modesPaiement } = useQuery<ModePaiement[]>({
    queryKey: ['trm-modes-paiement'], queryFn: () => apiFetch('/commandes-trm/lookups/modes-paiement'), enabled: open,
  })
  const { data: echeances } = useQuery<Echeance[]>({
    queryKey: ['trm-echeances'], queryFn: () => apiFetch('/commandes-trm/lookups/echeances'), enabled: open,
  })
  const { data: adresses } = useQuery<AdresseLookup[]>({
    queryKey: ['trm-create-adresses', clientId],
    queryFn: () => apiFetch(`/commandes-trm/lookups/adresses?client=${clientId}`),
    enabled: open && clientId > 0,
  })

  useEffect(() => {
    if (!adresses) return
    const defaultFact = adresses.find((a) => a.est_defaut_facturation) ?? adresses.find((a) => a.est_defaut) ?? adresses[0]
    const defaultLiv = adresses.find((a) => a.est_defaut_livraison) ?? adresses.find((a) => a.est_defaut) ?? adresses[0]
    setAdresseFactId(defaultFact?.IDadresse ?? 0)
    setAdresseLivId(defaultLiv?.IDadresse ?? 0)
  }, [adresses])

  // Prefill payment fields from the selected client's sheet.
  useEffect(() => {
    if (clientId <= 0 || !clients) return
    const c = clients.find((x) => x.IDclient === clientId)
    if (!c) return
    setModePaiementId(c.IDmode_paiement ?? 0)
    setEcheanceId(c.IDecheance ?? 0)
  }, [clientId, clients])

  useEffect(() => {
    if (!open) {
      setClientId(0); setDateCommande(new Date().toISOString().slice(0, 10)); setRefClient('')
      setModePaiementId(0); setEcheanceId(0); setAdresseFactId(0); setAdresseLivId(0)
    }
  }, [open])

  const createMut = useMutation({
    mutationFn: () => apiFetch('/commandes-trm', {
      method: 'POST',
      body: JSON.stringify({
        IDclient: clientId,
        date_commande: inputDateToHfsql(dateCommande),
        ref_client: refClient,
        IDmode_paiement: modePaiementId || 0,
        IDecheance: echeanceId || 0,
        IDadresse_facturation: adresseFactId || 0,
        IDadresse_livraison: adresseLivId || 0,
      }),
    }),
    onSuccess: (data: { IDcommande_client: number }) => onCreated(data.IDcommande_client),
  })

  const canSave = clientId > 0 && dateCommande.length > 0

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-md" onClose={onClose}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShoppingCart className="h-5 w-5 text-accent" />Nouvelle commande</DialogTitle>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Client</label>
            <SearchableCombobox<ClientLite>
              options={clients ?? []}
              value={clientId}
              onChange={setClientId}
              getId={(c) => c.IDclient}
              getPrimary={(c) => c.nom}
              placeholder="Choisir un client"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Date commande</label>
              <input type="date" value={dateCommande} onChange={(e) => setDateCommande(e.target.value)} className={cn(inputClass, 'h-9')} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Réf. client</label>
              <input type="text" value={refClient} onChange={(e) => setRefClient(e.target.value)} autoComplete="off" className={inputClass} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Mode paiement</label>
              <PopoverSelect options={(modesPaiement ?? []).map((m) => ({ id: m.IDmode_paiement, primary: m.libelle }))} value={modePaiementId} onChange={setModePaiementId} emptyLabel="—" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Échéance</label>
              <PopoverSelect options={(echeances ?? []).map((e) => ({ id: e.IDecheance, primary: e.libelle }))} value={echeanceId} onChange={setEcheanceId} emptyLabel="—" />
            </div>
          </div>
          {clientId > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Adr. facturation</label>
                <PopoverSelect options={(adresses ?? []).map(adresseOption)} value={adresseFactId} onChange={setAdresseFactId} emptyLabel="—" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Adr. livraison</label>
                <PopoverSelect options={(adresses ?? []).map(adresseOption)} value={adresseLivId} onChange={setAdresseLivId} emptyLabel="—" />
              </div>
            </div>
          )}
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button onClick={() => createMut.mutate()} disabled={!canSave || createMut.isPending}>
            {createMut.isPending
              ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Création...</>
              : <><Save className="h-3.5 w-3.5 mr-1.5" />Créer</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── Shared components ──────────────────────────────────

function KV({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm text-right truncate">{value}</span>
    </div>
  )
}
