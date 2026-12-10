// Wire types + fetchers for /api/atelier. One place, so a payload change is a
// one-file edit and the screens never hand-roll a fetch (CLAUDE.md § React
// rules: always through the shared apiFetch, which sets credentials).
import { apiFetch } from './api'

export interface Bonnetier {
  IDbonnetier: number
  prenom: string
  nom: string
  regleur: number
}

export interface MachineOf {
  IDordre_fabrication: number
  reference: string
  coloris: string
  nb_pieces: number
  produites: number
  finir_fil: boolean
  poids_piece: number
  a_consigne: boolean
  demarre: boolean
  interrompu: boolean
  /** Second-choice weight ratio over the recent rolls of the article (0–1),
   *  raw, for both roles (2026-09-22) — the tile shows it from 1 %. */
  pct_defaut: number
  /** Above the legacy's 2 % — the red frame, one trigger for both roles. */
  alerte_defaut: boolean
}

/** The régleur build's tile decorations (legacy FEN_Choix_Metier, Appli_Regleur):
 *  present only when the list was fetched with `regleur=1`, and only on a
 *  métier that has an OF. */
export interface MachineRegleur {
  etat: 'reglage' | 'pause' | 'marche'
  /** Second choice above 2 % or more than one stop per piece — the red frame. */
  alerte: boolean
  /** The TRS tablet's number: mean unexplained stops per piece over the last
   *  3 finished pieces of the OF (`moyenne` null until there is one). Never
   *  zeroed — only its colour follows `alerte`. */
  arrets_piece: { moyenne: number | null; pieces: number }
  /** A `ref_ecru_machine` sheet exists for this reference on this métier —
   *  the legacy refuses to open the réglage screen otherwise. */
  eligible: boolean
}

export interface Machine {
  IDmachine: number
  /** `machine.emplacement` — the code painted on the workshop floor. */
  label: string
  nom: string
  emplacement: string
  /** The legacy's « Machines Actives » list: an OF that still owes pieces, or
   *  one running until the yarn is gone. */
  actif: boolean
  of: MachineOf | null
  regleur: MachineRegleur | null
  /** What an idle métier says about itself — only when `of` is null. */
  inactif: MachineInactif | null
}

/** The idle tile's two lines (2026-09-15): the last OF that ran on the métier
 *  and the head of its waiting queue. Either may be missing — a métier never
 *  used, or one with nothing planned. */
export interface MachineInactif {
  dernier_of: {
    IDordre_fabrication: number
    reference: string
    coloris: string
    /** When it stopped (`arret_prod`, else the end of its last piece). */
    fin_ms: number | null
  } | null
  prochain_of: {
    IDordre_fabrication: number
    reference: string
    coloris: string
    nb_pieces: number
    finir_fil: boolean
  } | null
}

/** One finished OF of a métier, for the poste's history of an idle machine. */
export interface DernierOfMetier {
  IDordre_fabrication: number
  reference: string
  coloris: string
  nb_pieces: number
  finir_fil: boolean
  produites: number
  /** Σ stock_ecru.poids of the OF, in kg, and the second-choice share of it. */
  poids: number
  poids_second_choix: number
  debut_ms: number | null
  fin_ms: number | null
}

export interface DerniersOfMetier {
  IDmachine: number
  label: string
  ofs: DernierOfMetier[]
}

export interface ReglageRepere {
  tour: number
  lfa_precedente: string
  lfa: string
  repere: string
}

/** The setup sheet a régleur reads before « Lancer OF » (legacy FEN_Reglage_Machine). */
export interface ReglageMachine {
  IDordre_fabrication: number
  IDmachine: number
  machine: string
  reference: string
  coloris: string
  demarre: boolean
  termine: boolean
  eligible: boolean
  consigne: string
  reperes: ReglageRepere[]
  reglages: {
    hauteur_pl: string
    abattage: string
    nb_chutes: number
    compteur: number | null
    ecarteur: number
    poids_piece: number
    maille_ouverture: boolean
    tombe_metier: string
    ouvert_visiteuse: boolean
  }
  fils: string[]
}

export interface MessageOf {
  id: number
  observation: string
  IDbonnetier: number
  prenom: string
  date_ms: number | null
}

/** A standing note of the OF's écru reference (`obs_ref_ecru`), scoped per
 *  métier and per coloris — the ERP's « Commentaires historiques ». Served by
 *  the ERP's own route (`routes/of-trm.ts`, read open, no TRM screen right):
 *  the filter is the legacy `FI_Gestion_OF` predicate — this OF's reference,
 *  its métier or « Toutes », its coloris or « Tout coloris » — and there is no
 *  point in a second reader for the same question. */
export interface NoteRef {
  id: number
  /** HFSQL DATE, `YYYYMMDD` — see `lib/dates.ts`. */
  date: string | null
  observation: string
  IDmachine: number
  IDcolori_ecru: number
  /** Resolved label — « Toutes » when IDmachine is the 0 wildcard. */
  machine: string
  /** Resolved label — « Tout coloris » when IDcolori_ecru is the 0 wildcard. */
  coloris: string
  cible_machine: boolean
  cible_coloris: boolean
}

export interface DerniereAction {
  evenement: string
  detail: string
  date_ms: number | null
  IDbonnetier: number
  /** Which row it is (API lib/annulation-atelier.ts). */
  source: 'evenement' | 'defaut'
  ref_id: number
  /** Who may delete it right now — its author, once; null otherwise. */
  annulable_par: number | null
}

/** What « Maille » does on the piece being knitted when the OF is opened at
 *  width: the step to take and its wording, decided by the API
 *  (ETM `lib/maille-ouvert-large-trm.ts`). The phone spells none of it. */
export interface GuideMaille {
  conduite: 'couler' | 'couper'
  titre: string
  consigne: string
  bouton: string
  /** The roll is cut: go on to the fin de pièce confirmation once recorded. */
  puis_fin_de_piece: boolean
  /** The step applies from this size up (`TailleDefaut.taille_cm`, « Plus de
   *  3m »); a shorter maille is declared with its length (LIVA #1455). */
  a_partir_de_cm: number
}

export interface OfContexte {
  IDordre_fabrication: number
  IDmachine: number
  machine: string
  reference: string
  coloris: string
  nb_pieces: number
  produites: number
  finir_fil: boolean
  poids_piece: number
  consigne: string
  demarre: boolean
  interrompu: boolean
  nb_nettoyages_requis: number
  nb_nettoyages_faits: number
  nb_messages: number
  auto_activation: boolean
  piece_en_cours: {
    numero_affiche: number
    IDpiece_production: number
    numero: number
    terminee: boolean
  }
  compteur: number | null
  derniere_action: DerniereAction | null
  /** null = ask a length, as on every tubular OF. Optional: an API from before
   *  the rule does not send it, and the sheet then behaves as it always has. */
  maille?: GuideMaille | null
  /** One sentence for the fin de pièce confirmation of a piece that carries a
   *  maille, or null. */
  rappel_fin_de_piece?: string | null
}

export interface TypeDefaut {
  type: string
  unite: 'cm' | 'nb'
}
export interface TailleDefaut {
  label: string
  taille_cm: number
}
export interface LookupsDefauts {
  types: TypeDefaut[]
  tailles: TailleDefaut[]
}

export interface SaisiePayload {
  action: string
  IDbonnetier: number
  appareil?: string
  /** `conduite` replaces `taille` for a guided maille: the step the sheet
   *  showed, which the server checks against the piece before writing. */
  defaut?: { type: string; taille?: number; conduite?: GuideMaille['conduite'] }
}

export interface SaisieResultat {
  ok: true
  /** What actually landed, in order. The commit path has no transaction, so a
   *  partial failure has to be reportable rather than a bare 500. */
  ecrits: string[]
  contexte: OfContexte
}

export const fetchBonnetiers = (regleur = false) =>
  apiFetch<Bonnetier[]>(`/atelier/bonnetiers?regleur=${regleur ? 1 : 0}`)

/** The defect vocabulary is served, not duplicated here: it is the legacy
 *  window's own combo content and the API validates against the same list. */
export const fetchLookupsDefauts = () => apiFetch<LookupsDefauts>('/atelier/lookups/defauts')

export const posterEvenement = (ofId: number, body: SaisiePayload) =>
  apiFetch<SaisieResultat>(`/atelier/of/${ofId}/evenement`, {
    method: 'POST',
    body: JSON.stringify(body),
  })

/** `regleur=1` asks for the régleur tile decorations (state, alert, stop
 *  frequency, eligibility) — bounded extra reads the bonnetier list skips. */
export const fetchMachines = (regleur = false) =>
  apiFetch<Machine[]>(`/atelier/machines${regleur ? '?regleur=1' : ''}`)

export const fetchOf = (id: number) => apiFetch<OfContexte>(`/atelier/of/${id}`)

/** The last twenty finished OFs of a métier, newest first — the poste's
 *  history when the machine has no OF. */
export const fetchDerniersOf = (machineId: number) =>
  apiFetch<DerniersOfMetier>(`/atelier/machines/${machineId}/derniers-of`)

export const fetchReglage = (ofId: number) => apiFetch<ReglageMachine>(`/atelier/of/${ofId}/reglage`)

export const fetchNotesRef = (ofId: number) => apiFetch<NoteRef[]>(`/of-trm/${ofId}/observations-ref`)

export const fetchMessages = (ofId: number) => apiFetch<MessageOf[]>(`/atelier/of/${ofId}/messages`)

export const posterMessage = (ofId: number, body: { IDbonnetier: number; observation: string }) =>
  apiFetch<{ id: number }>(`/atelier/of/${ofId}/messages`, {
    method: 'POST',
    body: JSON.stringify(body),
  })

export const supprimerMessage = (ofId: number, msgId: number, IDbonnetier: number) =>
  apiFetch<void>(`/atelier/of/${ofId}/messages/${msgId}`, {
    method: 'DELETE',
    body: JSON.stringify({ IDbonnetier }),
  })

/** Régleur-only on the server (the named bonnetier must carry `regleur = 1`). */
export const ecrireConsigne = (ofId: number, body: { IDbonnetier: number; consigne: string }) =>
  apiFetch<{ ok: true; consigne: string }>(`/atelier/of/${ofId}/consigne`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })

/** Progression label, in the legacy's exact wording.
 *
 *  LIB_Progression (FEN_Action_Machine, and the same code copy-pasted into
 *  FEN_Consigne / FEN_Fils_OF / FEN_Information):
 *    si finir_fil alors  "<total> / ~<nb_pieces> (Finir le fil)"
 *    sinon               "<total> / <nb_pieces> pièces"
 *
 *  The tilde is load-bearing: on a "finir le fil" OF the target is an estimate,
 *  and the count routinely passes it (3C is at 148 of 134). */
export function progression(of: { produites: number; nb_pieces: number; finir_fil: boolean }): string {
  return of.finir_fil
    ? `${of.produites} / ~${of.nb_pieces} (Finir le fil)`
    : `${of.produites} / ${of.nb_pieces} pièces`
}

// ── Historique (legacy FEN_Historique) ─────────────────────

export interface PieceHistorique {
  IDpiece_production: number
  /** « Pièce N° <position> » — the legacy counts DOWN from the row count, a
   *  position in the OF, not the `numero` column. */
  position: number
  numero: number
  terminee: boolean
  debut_ms: number | null
  fin_ms: number | null
  /** Whole minutes between the two stamps; null while the piece is on the machine. */
  duree_min: number | null
  /** Theoretical-over-real percentage, capped at 120; null when unknown. */
  pct: number | null
  /** The legacy's RougeClair: under 70 % or over the cap. */
  alerte: boolean
  observations: string
}

export interface RouleauHistorique {
  IDstock_ecru: number
  numero: string
  num_piece_OF: number
  poids: number
  second_choix: boolean
  visiteur: string
  observations: string
  date_ms: number | null
}

export interface Historique {
  IDordre_fabrication: number
  /** Minutes one piece should take on this métier, or null without a sheet. */
  duree_mini_min: number | null
  pieces: PieceHistorique[]
  rouleaux: RouleauHistorique[]
}

export interface EvenementPiece {
  id: number
  evenement: string
  observation: string
  IDbonnetier: number
  prenom: string
  date_ms: number | null
}

export const fetchHistorique = (ofId: number) => apiFetch<Historique>(`/atelier/of/${ofId}/historique`)

export const fetchEvenementsPiece = (ofId: number, pieceId: number) =>
  apiFetch<EvenementPiece[]>(`/atelier/of/${ofId}/pieces/${pieceId}/evenements`)

// ── Fils OF (legacy FEN_Fils_OF) ───────────────────────────

export interface LotFilOf {
  IDstock_fil: number
  /** « <référence> - <coloris> » */
  fil: string
  lot: string
  stock: number
  emplacement: string
  fournisseur: string
  commentaire: string
}

export interface CompositionFilOf {
  IDcomposition_ecru: number
  pourcentage: number
  fil: string
  commentaire: string
}

/** One OF's yarn, plus the ids of the OF that ran before it on the métier
 *  and the one queued after it. Re-fetch with those ids to show them; their
 *  own neighbours are ignored, as the legacy window does. */
export interface FilsOf {
  IDordre_fabrication: number
  reference: string
  coloris: string
  nb_pieces: number
  produites: number
  finir_fil: boolean
  demarre: boolean
  termine: boolean
  lots: LotFilOf[]
  composition: CompositionFilOf[]
  precedent: number | null
  suivant: number | null
}

export const fetchFilsOf = (ofId: number) => apiFetch<FilsOf>(`/atelier/of/${ofId}/fils`)

// ── The phone itself ───────────────────────────────────────────────────────
// Enrolment (routes/appareils-atelier.ts): a phone carries its own cookie,
// issued once against a code generated in Paramètres › Utilisateurs.

export interface Appareil {
  id: number
  libelle: string
  IDutilisateur: number
  /** A fixed identity — this is a régleur's own phone. null = shared phone,
   *  whoever holds it picks their face. */
  bonnetier: Bonnetier | null
}

/** null = not enrolled (or revoked); anything else throws. */
export const fetchAppareil = async (): Promise<Appareil | null> => {
  try {
    return await apiFetch<Appareil>('/atelier/appareils/moi')
  } catch (e) {
    if ((e as { status?: number }).status === 401) return null
    throw e
  }
}

/** Whether an admin has an enrolment code pending right now — a boolean,
 *  never the code. */
/** « Supprimer ma dernière action » — the server re-checks the whole rule. */
export const supprimerDerniereAction = (ofId: number, IDbonnetier: number) =>
  apiFetch<{ ok: true }>(`/atelier/of/${ofId}/derniere-action`, {
    method: 'DELETE',
    body: JSON.stringify({ IDbonnetier }),
  })

export const fetchEnrolementEnAttente = () =>
  apiFetch<{ enAttente: boolean }>('/atelier/appareils/enrolement-en-attente')

export const enrolerAppareil = (code: string) =>
  apiFetch<Appareil>('/atelier/appareils/enroler', {
    method: 'POST',
    body: JSON.stringify({ code }),
  })

// ── Tâches d'atelier (/api/atelier/taches, API lib/taches-atelier.ts) ──
// Two categories. « Récurrente »: general factory jobs (cobwebs, floors…) that
// stay on the list, « Fait » adds a dated réalisation with its team, régleurs
// edit the list. « Ponctuelle » (Vincent 2026-11-10): a one-off request to a
// GROUP (bonnetiers / régleurs) with a due date, closed by Fait or Abandonner.

export interface MembreEquipe {
  id: number
  prenom: string
  nom: string
}

export interface RealisationTache {
  id: number
  fait_le_ms: number
  declare_par: number
  /** Until then the declarer may cancel it (a wrong tap). */
  annulable_jusqua_ms: number
  /** Declarer first, then the coéquipiers. */
  equipe: MembreEquipe[]
}

export type GroupeTache = 'bonnetiers' | 'regleurs'
export type ActionPonctuelle = 'fait' | 'echeance' | 'reporter' | 'abandonner' | 'modifier'

export interface Tache {
  id: number
  libelle: string
  description: string
  categorie: 'recurrente' | 'ponctuelle'
  /** Set by a régleur; null = no frequency, the tag stays grey. */
  frequence_jours: number | null
  nb_realisations: number
  derniere_ms: number | null
  /** Whole days since the last réalisation (server clock); null = never done. */
  age_jours: number | null
  /** Tag colour (API lib/taches-atelier.ts). Récurrente (`niveauTache`): red
   *  from the frequency, amber from frequency − 10 %, green below; null
   *  without one. Ponctuelle (`niveauPonctuelle`, depends on who asks): red
   *  when undated or past its date FOR ITS GROUP, null otherwise. */
  niveau: 'rouge' | 'ambre' | 'vert' | null
  derniere: RealisationTache | null
  // Ponctuelle only (null / 0 / [] on a récurrente).
  groupe: GroupeTache | null
  /** ISO date « au plus tard le »; null = not dated yet (régleurs' to set). */
  echeance: string | null
  cree_par: MembreEquipe | null
  /** The creator is a régleur (his requests are listed first). */
  cree_par_regleur: boolean | null
  cree_le_ms: number
  cloture: 'faite' | 'abandonnee' | null
  cloturee_le_ms: number | null
  cloturee_par: MembreEquipe | null
  motif_abandon: string | null
  nb_reports: number
  /** What the asking bonnetier may do on it (server rule `actionsPonctuelle`). */
  actions: ActionPonctuelle[]
}

export interface TacheEdition {
  IDbonnetier: number
  libelle: string
  description: string
  frequence_jours: number | null
  categorie?: 'recurrente' | 'ponctuelle'
  groupe?: GroupeTache | null
  echeance?: string | null
}

/** Mirror of the API's motif codes (lib/taches-atelier.ts). */
export const MOTIFS_REPORT = {
  temps: 'Pas eu le temps',
  piece: 'En attente de matériel',
  personne: 'En attente de quelqu’un',
  autre: 'Autre',
} as const
export const MOTIFS_ABANDON = {
  inutile: 'Plus besoin',
  deja: 'Déjà réglé autrement',
  impossible: 'Pas faisable',
  autre: 'Autre',
} as const

/** `moi` = who looks: his group's ponctuelles and the ones he created come
 *  with the standing tasks, coloured for him. */
export const fetchTaches = (moi: number | null) =>
  apiFetch<Tache[]>(moi ? `/atelier/taches?moi=${moi}` : '/atelier/taches')

export const echeanceTache = (
  id: number,
  body: { IDbonnetier: number; echeance: string; motif_code: string | null; motif: string },
) => apiFetch<{ ok: true }>(`/atelier/taches/${id}/echeance`, { method: 'POST', body: JSON.stringify(body) })

export const abandonnerTache = (id: number, body: { IDbonnetier: number; motif_code: string; motif: string }) =>
  apiFetch<{ ok: true }>(`/atelier/taches/${id}/abandon`, { method: 'POST', body: JSON.stringify(body) })

export const fetchEquipeTaches = () => apiFetch<Bonnetier[]>('/atelier/taches/equipe')

export const fetchRealisationsTache = (id: number) =>
  apiFetch<RealisationTache[]>(`/atelier/taches/${id}/realisations`)

export const creerTache = (body: TacheEdition) =>
  apiFetch<{ id: number }>('/atelier/taches', { method: 'POST', body: JSON.stringify(body) })

export const modifierTache = (id: number, body: TacheEdition) =>
  apiFetch<{ ok: true }>(`/atelier/taches/${id}`, { method: 'PUT', body: JSON.stringify(body) })

export const supprimerTache = (id: number, IDbonnetier: number) =>
  apiFetch<void>(`/atelier/taches/${id}`, { method: 'DELETE', body: JSON.stringify({ IDbonnetier }) })

export const declarerTacheFaite = (id: number, body: { IDbonnetier: number; coequipiers: number[] }) =>
  apiFetch<{ id: number; fait_le_ms: number }>(`/atelier/taches/${id}/realisations`, {
    method: 'POST',
    body: JSON.stringify(body),
  })

export const annulerRealisation = (id: number, realisationId: number, IDbonnetier: number) =>
  apiFetch<void>(`/atelier/taches/${id}/realisations/${realisationId}`, {
    method: 'DELETE',
    body: JSON.stringify({ IDbonnetier }),
  })
