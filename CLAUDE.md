# TRM

> **Note**: this project was called `MPS-TRM` until 2026-07-30, when the repo and
> folder were renamed to **TRM** (alongside its sister `MPS_NG` → **ETM**).
> Deliberately unchanged because they are deployed infrastructure, not the project
> identity: the server dist path `/home/debian/mps_trm` and the workspace package
> name `@mps-trm/web`. The production **hostname did follow**: since 2026-09-10 it is
> **`trm.intra.etsmalterre.com`** (HTTPS only, Caddy on `10.10.20.5` terminates TLS in front
> of nginx). None of the earlier internal names resolve any more — never write one in a
> doc, a script or a kiosk shortcut.

## Project Overview

TRM is the ERP web app for **Tricotage Malterre (TRM)**, the knitting production company of the Malterre Holding. It is the sister app of **ETM** (`C:\dev\etsmalterre\ETM`, the ETS Malterre ERP) and replicates its design and architecture exactly, migrating the legacy WinDev app's "Tricotage Malterre" mode screen by screen.

- **Company**: Tricotage Malterre (TRM) — knitting production (tricotage)
- **Owner**: Vincent Malterre
- **Legacy system**: the WinDev MPS app (`C:\Mes Projets\MPS\`) in Tricotage Malterre mode (red banner), plus the older standalone `C:\Mes Projets\TRMPROD\`
- **Sister project**: ETM (`C:\dev\etsmalterre\ETM`) — same design system, same conventions, same DB, same API

## MPS — the platform TRM runs on

**MPS = Malterre Productive System**: the shared platform behind every Malterre app — the
HFSQL `MPS` database and the **MPS API** (`mps-api.service`, `/home/debian/mps_api`, package
`@mps/api`). TRM is one **client** of that platform; ETM is another, a peer and not an owner.
Planned clients: the régleur mobile app, the bonnetier mobile app, the pointeuse, the atelier
display screens.

- The docs used to call it "the ETM API". They no longer do, because that one word made the
  platform read as another app's property, and a `/trm_deploy` once stopped at a red gate and
  handed the deploy back rather than going and shipping the API half. The code never made that
  mistake: `/api/health` has always answered `"app": "MPS API"`.
- ⚠️ **The MPS API's source lives in `ETM/apps/api` — a file location, not ownership.** A TRM
  feature needing an endpoint is a normal change to that repo, landed through a paired NG
  worktree. Full reasoning in `ETM/CLAUDE.md` §"MPS — the platform".
- **Deploying it affects every client at once** (one `systemctl restart mps-api`), so after an
  API deploy smoke-check `etm.intra.etsmalterre.com` as well as `trm.intra.etsmalterre.com`.
- `node ETM/scripts/deploy/preflight.mjs` answers "what needs deploying?" for the whole
  platform — both stamps, both repos, clean-tree checks, and owed prod seeds — in one
  read-only command.

## Architecture — frontend-only repo, shared API and DB

**This repo contains only the web frontend.** There is deliberately no API here:

- **Database**: the shared HFSQL `MPS` database (same server as ETM). Shared tables (`client`, `commande_client`, …) are partitioned by `IDsociete` — **TRM = 2** (ETM = 1, Confection = 3). Every TRM write must set `IDsociete = 2`.
- **API**: the **MPS API** (`C:\dev\etsmalterre\ETM\apps\api`, dev port 8080). All HFSQL footgun-handling (encoding repair, bridge storm protection, accented columns, positional inserts) and TRM-specific logic (ETM↔TRM cross-ledger bridge, `isTricotageMalterreSst`) already live there. **New TRM endpoints get added to the MPS API**, scoped `IDsociete = 2` — never build a second API stack on the shared tables.
- **Auth**: the shared cookie auth (`mps_uid`) against the same API — login/user-picker, permissions and admin gating work identically to ETM.
- **Dev CORS**: this app runs on port **5175**, which is already in the MPS API's `CORS_ORIGIN` list (`apps/api/.env.development`). If the port changes, update that list.

When implementing a feature here you will therefore usually touch **two repos**: the screen in `TRM/apps/web`, and its endpoints in `ETM/apps/api`. All HFSQL rules from `ETM/CLAUDE.md` apply to those endpoints — read them before writing any route.

**Paired-worktree rule for API changes**: API work is done in an **ETM worktree** (never in the ETM main checkout — that's NG's integration tree) and lands through NG's own pipeline (`feat/*` → NG `master` → `/etm_deploy`). A TRM feature needing endpoints = a pair of same-named worktrees, the TRM one spun up with `--api 808N` pointing at the NG one. Landing order: NG branch first, then TRM. Full rule: `ETM/claude_doc/worktrees.md` §"Shared-API changes"; the `/feature-complete` skill enforces the guardrail.

**The main checkout (`C:\dev\etsmalterre\TRM`) stays committed-clean between turns.** It is the
integration tree: several worktree sessions run at once and each expects to land whenever it
is done. `/feature-complete` lands on **`origin/master`** by a plain push, so a dirty main
checkout can no longer block a landing — but `/trm_deploy` **builds from this tree** and its
preflight blocks on a dirty or behind-`origin/master` checkout. So: an edit made here (a doc
split, a skill fix, a `CLAUDE.md` line) is **committed and pushed in the same turn** it is
made, never parked for review. (2026-09-02: a `CLAUDE.md` extraction sat uncommitted here for
a morning and stopped another session's landing one step short.) Feature work never happens
here at all — worktrees only.

## Feature dossiers — `claude_doc/`

`CLAUDE.md` is loaded into every session and is capped at **150 k characters**; it hit
157 k on 2026-09-02. Since then the detailed per-feature knowledge (data models, recovered
legacy SQL, formulas, user decisions and their dates, the footguns found along the way)
lives in **`claude_doc/<feature>.md`**, one file per screen or app, and `CLAUDE.md` keeps
a **short summary per feature** (what it is, where the code lives, the two or three
warnings that would bite in the first hour) with a pointer to the dossier.

- **Before touching a screen, `Read` its dossier** — the summary here is not enough to
  work on the feature, it is only enough to know the dossier exists and what it guards.
- **New feature knowledge goes in the dossier, not here.** Add or update a summary here
  only for a new feature or a new load-bearing footgun, and keep it under ~1 000 chars.
  `/feature-complete` and `learn_and_improve` write there too.
- ETM has the same folder (`ETM/claude_doc/`) for platform-wide topics (HFSQL, worktrees,
  deploy). TRM's holds TRM screens only.

| Dossier | Covers |
|---|---|
| `claude_doc/atelier-pwa.md` | `apps/atelier`, the bonnetier/régleur phone PWA |
| `claude_doc/trs-tablette.md` | `apps/trs`, the wall tablet (plan du parc, TRS formula, tile colours) |
| `claude_doc/commandes-clients.md` | Clients › Commandes: data model, mirror orders, pricing rules, « Créer un OF », confirmation PDF/email |
| `claude_doc/clients-expeditions.md` | Clients › Expéditions and the ETM handover rule |
| `claude_doc/clients-facturation.md` | Clients › Facturation (router factory, code comptable) |
| `claude_doc/tombe-metier-stock.md` | Tombé Métier › Stock (TRM écru partition, Dymo reprint, observations sous `edit_stock_ecru`) |
| `claude_doc/clients-gestion.md` | Clients › Gestion (TRM fiche client) |
| `claude_doc/production-planning.md` | Production › Planning (LIVA #1250): commande lines on the métiers' timeline, calendar, measured rendement |
| `claude_doc/production-of.md` | Production › Ordres de fabrication + Observations régleur (`obs_ref_ecru`) |
| `claude_doc/atelier-maintenance.md` | Atelier › Maintenance (rouloir, garniture, jauges) |
| `claude_doc/production-visitage.md` | Production › Visitage (le poste, `POST /valider`, étiquette Dymo, kiosk Chrome) |
| `claude_doc/production-trs.md` | Production › TRS (tableau de bord d'équipe, timeline) |
| `claude_doc/parametres-utilisateurs.md` | Paramètres › Utilisateurs: permission store, Écrans axis, comptes-postes |
| `claude_doc/qualite-retour-client.md` | Qualité › Retour client + boucle FNC avec ETM |
| `claude_doc/fils-stock.md` | Fils › Stock (lots, diviser, archivage, freinte, titrage) |
| `claude_doc/production-prime.md` | Production › Prime (semestres, barèmes datés, répartition) |
| `claude_doc/rapports-finance.md` | Rapports › Finance (ETM screen on TRM partition) |
| `claude_doc/tickets.md` | Ticket widget (LIVA), comptes sans email |
| `claude_doc/dashboard-widgets.md` | Widgets finance, « Poids des pièces », « Pièces à visiter » |
| `claude_doc/pointage-pwa.md` | `apps/pointage`, la tablette pointeuse (base `pointage`, boutons, enrôlement) |
| `claude_doc/admin-pointage.md` | Menu Pointage de l'ERP : Horaires, Salariés + messages (port d'Admin Pointage, corrections suivies dans la jumelle et le journal TRS) |
| `claude_doc/rapports-pointage-email.md` | Rapports de pointage par email (ex-n8n) : onglet Destinataires de l'automate, règles, anomalies seules |
| `claude_doc/fournitures.md` | Menu Fournitures (aiguilles, platines… : références, stock en registre, fournisseurs) + onglet Aiguilles de la maintenance, reprise du sheet de Nicolas |
| `claude_doc/agents-ia.md` | Agents IA (Agents + Automates) : écrans d'ETM sur les montages TRM de l'API, `app: 'trm'`, droits |
| `claude_doc/atelier-planning.md` | Atelier › Planning : comment l'atelier fait son planning (binômes, cycle de 4 semaines) + Tricobot « Faire le planning » (LIVA #1296) |
| `claude_doc/bilan-bonnetiers.md` | Production › Bilan bonnetiers : part prise par bonnetier, pauses, ponctualité, objectifs datés, PDF d'entretien |

## Atelier — la PWA mobile de l'atelier (`apps/atelier`)

Migration de l'app Android legacy des bonnetiers/régleurs : **deuxième app du monorepo**,
hôte **`atelier.intra.etsmalterre.com`** (en ligne depuis le 2026-08-28), port dev **5176**, version
propre (`apps/atelier/package.json`). Accueil (grille de visages) → Choix Métier → Poste
avec saisie : les huit actions du legacy s'enregistrent via `POST /api/atelier/of/:id/evenement`
depuis un téléphone enrôlé. API `ETM/apps/api/src/routes/atelier.ts`, réutilise
`lib/production-trm.ts`. Conception : `~/.claude/plans/atelier-malterre.md`.
**Dossier complet : `claude_doc/atelier-pwa.md`** — à lire avant tout travail dessus.

- **« Supprimer ma dernière action »** (2026-11-10) : par métier, la sienne, Défaut ou Nettoyage
  de la pièce en cours, **une seule fois** (pas de chaîne, table `atelier_annulation`) ; jamais une
  fin de pièce ni une clôture d'OF. Dossier § « Supprimer ma dernière action ».
- **Les téléphones sont ENRÔLÉS (2026-09-15)** : un téléphone n'écrit que s'il porte son
  cookie `mps_appareil`, émis une fois contre un code à 6 chiffres (10 min, usage unique)
  généré dans Paramètres › Utilisateurs › **Appareils** ; store `data/appareils-atelier.json`
  (API `lib/appareils-atelier.ts`, routes `/api/atelier/appareils/*`), révocation = suppression
  de la ligne. Le lien « Enrôler ce téléphone » n'apparaît que **pendant qu'un code attend**
  (`GET /atelier/appareils/enrolement-en-attente`, booléen) — ⚠️ **et sur erreur** : ne jamais
  le masquer sur un échec, c'est la seule porte. **Un téléphone de régleur porte une identité fixe** (`IDbonnetier`) : l'app
  s'ouvre sur lui, écrans régleur, pas de grille, pas de « Quitter », et l'API refuse toute
  écriture au nom d'un autre ; **un téléphone partagé** (compte-poste `Regleur`, id 14)
  propose la grille des **bonnetiers seuls** et ne peut jamais écrire au nom d'un régleur.
  **L'enrôlement vaut droit d'écrire** : le droit `saisie_atelier` est retiré (2026-09-15 —
  seul un admin émet un code, personne n'enrôle un téléphone en lecture seule). ⚠️ Un cookie
  `mps_uid` seul est refusé partout (`gateSaisie`) — `POST /auth/login` n'authentifie rien.
  Le bascule prod « voir la grille régleur » est **retiré** ; seul le **serveur de dev** offre
  « dev · Régleur login » (`RegleurDevSheet`, `import.meta.env.DEV`, absent du bundle prod) —
  navigation seule, l'API refuse toujours ses écritures. ⚠️ `check-api-routes.mjs` ne voit
  pas un sous-routeur manquant (`/atelier` répond déjà en prod) : `/etm_deploy` d'abord.
- ⚠️ **Le libellé n'est pas la chaîne stockée** (« Fin de pièce » écrit `Fin du tricotage`),
  et **la liste des actions est recalculée au serveur** : `apps/atelier/src/lib/actions.ts`
  et `routes/atelier.ts` se changent ensemble, l'API faisant foi.
- ⚠️ Le libellé d'un métier est `machine.emplacement`, l'**inverse** d'Atelier › Maintenance.
- **Bande d'action du poste en deux rangées** (2026-09-15, `SaisieBand.tsx`) : tuiles
  Nettoyage · Fin de pièce (+ ⏸/▶ régleur au style du glyphe d'état de la liste), puis
  « Signaler un défaut » → `DefautSheet` (sa propre confirmation). ⚠️ **« Dernière pièce »
  TERMINE L'OF** côté API : seconde réponse de la feuille Fin de pièce, jamais sans sa
  propre confirmation. Dossier § « La bande d'action du poste ».
- **Le bonnetier voit moins que le régleur (2026-09-22)** : pas de « Lancement OF »
  (`actionsFor()` API + `actions.ts` rendent `[]`, bande « en attente du régleur », et le
  métier est **inactif** pour lui — `estInactif`, tuile sans barre), pas d'icône Historique, pas d'onglet Notes sur l'écran Consigne. **Le % de 2nd choix est
  aux deux rôles dès 1 %** : brut sur `of.pct_defaut` de `GET /atelier/machines` (sans
  `?regleur=1`), **liseré rouge au-delà de 2 % pour les deux** (`of.alerte_defaut`, seuil
  serveur) ; ⚠️ la règle legacy « % remis à 0 sans alerte » est retirée, ne pas la
  réintroduire. Dossier § « Le bonnetier voit moins que le régleur ».
  ⚠️ **Un métier en pause (`of.interrompu`) ne prend aucune saisie d'un bonnetier**
  (2026-10-07, API 409 + bande « Métier en pause », ⏸ sur sa tuile) ; le régleur garde tout.
- **L'OF actif porte Consigne · Historique · Fils** (2026-09-15, ports de `FEN_Consigne`,
  `FEN_Historique`, `FEN_Fils_OF`) : ⚠️ « Pièce N° i » est une **position** à rebours, pas
  `numero` ; la productivité est **la formule du legacy** (`lib/historique-atelier-trm.ts`,
  plafond 120 % rouge), pas celle de l'ERP ; l'OF précédent se lit sur `arret_prod`, jamais
  en balayant `evenement_piece`. Dossier § « L'OF actif ».
- **Métiers inactifs (2026-09-15)** : segments « Actifs / Inactifs » (métier est masculin,
  ne pas remettre le féminin du legacy) ; la tuile d'un métier sans OF porte son dernier OF
  et l'OF à suivre (`inactif` sur `GET /atelier/machines`), le poste d'un métier sans OF
  liste ses 20 derniers OF (`GET /atelier/machines/:id/derniers-of`). ⚠️ « Dernier OF » =
  l'id le plus haut parmi les terminés, jamais `MAX(arret_prod)`. Dossier § « Les métiers
  inactifs ».
- **Les téléphones se synchronisent par poll** (2026-09-15) : `POLL_MS = 10 s` dans
  `lib/rafraichissement.ts`, posé en défaut du `QueryClient` (jamais en arrière-plan,
  relecture au retour au premier plan). ⚠️ **Aucun `staleTime` propre sur un écran** — il
  recouvrirait le poll ; une requête qui ne doit pas interroger dit `refetchInterval: false`.
  **Et un déploiement arrive seul** : `lib/mise-a-jour.ts` enregistre `/sw.js` lui-même
  (`injectRegister: null`), vérifie toutes les 60 s, recharge sur `controllerchange` une
  fois les écritures en vol terminées. ⚠️ Le premier déploiement qui le porte demande un
  rechargement manuel des téléphones. Dossier § « Rafraîchissement ».
- **Vibration** (`lib/vibration.ts`, 2026-09-15) : `confirme` / `refuse` sur **la réponse
  du serveur**, tirés pour toute mutation par le `MutationCache` de `main.tsx` — ⚠️ jamais
  au tap d'une écriture (pas d'annulation) ; `tick` léger sur un visage ou un métier (le
  legacy vibrait 100 ms partout). Dossier § « Vibration ».
- **Plein écran** (`display: 'fullscreen'`, 2026-09-15) : pas de barre d'état du téléphone.
  ⚠️ Un changement de manifeste n'atteint un téléphone installé qu'au rafraîchissement de sa
  WebAPK (jusqu'à un jour) — réinstaller. Rien en `fixed` par-dessus la liste : la version
  vit dans un `<footer>` blanc de la colonne flex. ⚠️ Espace haut = classe `.safe-top`,
  jamais `env(safe-area-inset-top)` en ligne (Chrome rapporte la barre masquée : bande vide).
- `atelier.intra.etsmalterre.com` a son propre bocal à cookies ; le cookie du téléphone est
  `Secure` en prod seulement (`appareilCookieOptions`), pour qu'un téléphone du LAN puisse
  taper un serveur de dev en HTTP.
- Le legacy Android n'est pas PCS-compressé : `C:\Mes Projets\MPS\Android\dbg\Compile\`
  est la spec **bonnetier** (instantané du 24/03/2026) et ⚠️ **`Android\gen\Compile\` est
  le build RÉGLEUR** (`Appli_Regleur`, 25/05/2026, avec `FEN_Reglage_Machine` et
  `FEN_Historique`) — les blocs `<COMPILE SI Appli_Regleur>` du build bonnetier sont vides.
- **Maille LONGUE sur un OF ouvert au large = un rail, pas une consigne** (2026-11-26, LIVA #1395) :
  « Maille » demande toujours sa taille ; ⚠️ **seules « Plus de 3m » / « Toute la pièce »
  prennent le rail** (LIVA #1455, une petite maille se déclare et se répare comme partout, et
  ne compte pas) — 1ʳᵉ longue de la pièce « Laisser couler la maille »
  (écrite déjà récupérée, « Maille coulée » au visitage), 2ᵉ « Couper le rouleau » puis la
  confirmation Fin de pièce s'ouvre seule (jamais « Terminer OF »). ⚠️ Règle, seuil et textes
  dans **un** fichier de l'API (`lib/maille-ouvert-large-trm.ts`), servis sur
  `GET /atelier/of/:id` (`maille`) et revérifiés à l'écriture (409 `conduite_maille_changee`) ;
  ne pas remettre la phrase « Max 1 maille… » dans la consigne des OF (le legacy le faisait,
  décision de Vincent de l'en sortir). Dossier § « Maille sur un OF ouvert au large ».
- **Tâches (`/taches`) : récurrentes + ponctuelles** (2026-11-10). Onglets Récurrentes ·
  Ponctuelles · Mes demandes ; une ponctuelle vise un **groupe** (bonnetiers / régleurs), jamais
  une personne. ⚠️ **Celui qui fixe l'échéance est le seul à la bouger** (règle API
  `actionsPonctuelle`), le rouge n'est imposé (`TachesRougesGate`) qu'à lui, et **une tâche faite
  quitte toutes les listes** (undo = bandeau 8 s). Dossier § « Tâches ».
- **Côté régleur (2026-09-08)** : liste avec état / alerte (`?regleur=1`), fiche de réglage
  + « Lancer OF », consigne écrite depuis le téléphone, fil `message_of`. **Le rôle vient du
  téléphone enrôlé** (identité fixe, ci-dessus) depuis le 2026-09-15 — hors « Régleur login »
  du serveur de dev ; l'API vérifie `bonnetier.regleur = 1`. Historique non porté. **Depuis le
  2026-09-15 la consigne se modifie / supprime depuis la fiche de réglage** (`ConsigneSheet`,
  supprimer = PUT vide, mutation unique `lib/consigne.ts`) et l'écran Consigne a un onglet
  « Notes » (`obs_ref_ecru` lu sur `/of-trm/:id/observations-ref`, lecture seule). Dossier
  § « Le côté régleur ». ⚠️ **La cloche de la liste n'est pas la fréquence horaire du
  legacy** (`FrequenceArret` divise par l'intervalle jusqu'à **minuit** — `DateSys` —, ×3,8
  à 17 h) : depuis le 2026-09-14 c'est l'« arrêts / pièce » de la tablette TRS, lecteur
  partagé `lib/arrets-par-piece-trm.ts`, alerte au-dessus de 1. Ne pas réintroduire.

## TRS — la tablette murale de l'atelier (`apps/trs`)

Port de `Appli_TRS` : **une tablette au mur** montrant le plan du parc, une tuile par métier,
état lu **dans la base** (jamais l'automate). **Troisième app**, hôte **`trs.intra.etsmalterre.com`**
(en ligne), port dev **5177**, version propre. Passive, lecture seule, **aucune identité ni
cookie**. API `GET /api/trs/atelier` (`routes/trs.ts`), calcul pur et testé dans
`lib/trs-trm.ts`, poll 10 s. Conception : `~/.claude/plans/trs-atelier.md`.
**Dossier complet : `claude_doc/trs-tablette.md`** (formule, deltas assumés, plan du parc,
tuile, barèmes, ⓘ, bandeau, logo, `--u`).

- **La formule est celle de `FI_TRS`** : `TRS = marche / (temps d'OF − déductibles)` sur
  l'équipe en cours (5–13 / 13–21 / 21–5), déductibles = min(60 s, arrêt) + 3 min par
  Nettoyage (6 avec lycra) + 5 min par fin de pièce (8 avec lycra). ⚠️ **Le TRS dépasse
  100 %** quand les forfaits dépassent l'arrêt réel — pas un bug.
- ⚠️ **Le plan est tourné de 180°** à l'écran (1A en haut à droite) et la rotation vit dans
  `plan.ts`, jamais en CSS. **1B est un emplacement vide.**
- ⚠️ La pastille « arrêts / pièce » n'est **pas** le compte d'équipe : moyenne sur les 3
  dernières pièces terminées de l'OF actif, cachée par (OF, ids) — lecteur
  `lib/arrets-par-piece-trm.ts` (API), **partagé avec la cloche de la liste régleur de la
  PWA depuis le 2026-09-14** : le mur et le téléphone montrent le même chiffre. Trois barèmes sont des
  approximations (`lib/affichage.ts`, dossier §4.3) ; les seuils 1 min / 5 min ne
  s'harmonisent pas.
- ⚠️ **Aucun chiffre du dialogue ⓘ n'est un littéral** : `lib/regles.ts`, dont le test
  importe directement `ETM/apps/api/src/lib/trs-trm.ts`.
- En dev les chiffres sont faux (instantané de mars) : juger la parité sur la prod avec
  `scripts/probe-trs-trm.ts`.
- **Bandeau (LIVA #1194, 2026-09-23)** : visages des pointés à droite du logo, sans libellé,
  et kg de l'équipe à gauche du TRS. ⚠️ Ce kg est la carte « Production » de l'ERP (pièces
  terminées dans l'équipe, **poids nominal**, même `kpiEquipe()`), pas le poids pesé au visitage.

## Pointage — la tablette pointeuse (`apps/pointage`)

Remplace la pointeuse WinDev : **tablette murale partagée, enrôlée**, visages → un ou deux
boutons. **Quatrième app**, port dev **5178**, hôte prévu `pointage.intra.etsmalterre.com`
(pas encore en ligne). API `/api/pointage` (`ETM/apps/api/src/routes/pointage.ts`).
**Dossier : `claude_doc/pointage-pwa.md`.**

- ⚠️ **Autre base HFSQL `pointage`** → `pointageDb` (`lib/hfsql-pointage.ts`), jamais le client
  par défaut : le `mps` de dev a de vieilles copies de `lst_horaire`. Base de dev :
  `copy-pointage-prod-to-dev.ts --write`.
- ⚠️ **Les boutons viennent du serveur** (`lib/pointage-etat.ts`) et **un seul module écrit**
  (`lib/pointage-ecritures.ts` : `lst_horaire` → `lst_pointage` par `debut` → `mps.pointage`).
- ⚠️ **Cookie `mps_pointeuse`**, appareil de type `pointeuse` émis dans Paramètres ›
  Utilisateurs › Appareils ; 5178 doit être dans le `CORS_ORIGIN` de dev. **Pas d'enrôlement
  en dev local** (API hors production + base locale, `lib/pointage-dev.ts`).
- Fidèle au legacy (code donné par Vincent) : « En poste » = lignes ouvertes, en **cartes sans
  photo** (liseré vert / carte ambre en pause / rouge non fermé — pas de photo, pastille ni
  en-têtes de colonnes, essayés et retirés le 2026-09-21) ; « Semaine N » = la semaine
  **précédente**, « Solde annuel » (ex-« Cumul ») = Σ lissage − Σ prev − Σ info, signé, « HH:MM ».
- ⚠️ **Pas de « temps hors prod »** (retiré des deux côtés le 2026-09-21, mesure abandonnée) ;
  **plein écran demandé au premier tap** (`lib/plein-ecran.ts`) car un « Installer » sur
  `localhost` n'est pas un WebAPK et garde la barre d'état.
- **« 7 derniers jours » sous le salarié** (2026-09-24) : ses jours jugés par **les règles du rapport
  email**, via le même `analyserJours()` que l'email (jamais une copie), jusqu'à hier. Écran de la
  tablette, **pas** de l'ERP (essayé dans le tiroir Salariés, retiré).

## Pointage — le menu de l'ERP (port d'Admin Pointage)

Le bureau corrige ici ce que la tablette a pointé : menu **« Pointage »** (`screen_pointage`,
fermé par défaut, **pas de seed**), écrans **Horaires** (`/pointage/horaires`), **Semaines**
(`/pointage/semaines`, grille de l'année + lissage), **Prévisionnel** (`/pointage/previsionnel`, heures prévues +
Variables), **Paie** (`/pointage/paie`, repas et heures de nuit d'une plage de semaines, export xlsx) et
**Salariés** (`/pointage/salaries`). ⚠️ **Le menu est tout le droit** (LIVA #1196, 2026-09-23) : qui a
`screen_pointage` lit et corrige tout, et l'API vérifie ce même grant sur chaque route (`trmUserHasMenu`) —
`view_pointage` / `edit_pointage` retirés, ne pas les réintroduire.
API **`/api/pointage-admin`** (`routes/pointage-admin.ts`), séparée de la tablette. Horaires et Salariés
construits le 2026-09-21, Semaines, Prévisionnel et Paie le 2026-09-22 ; Tableau annuel et ratio de production
abandonnés (2026-09-22). **Dossier : `claude_doc/admin-pointage.md`** ; code legacy récupéré dans
`~/.claude/plans/admin-pointage.md` § 7.

- ⚠️ **Une heure se saisit « HH:MM » et c'est le serveur qui la place** (`lib/pointage-admin.ts`,
  testé) : pas strictement après le début ⇒ **lendemain** (règle du legacy), début jamais vide,
  case vidée = 0 (vider la fin rouvre le poste), ordre des heures contrôlé (écart assumé).
- ⚠️ **Une correction suit dans `lst_pointage` ET dans `mps.pointage`** (décision A du
  2026-09-21, le legacy ne le faisait pas) : écritures dans `lib/pointage-ecritures.ts` avec le
  verrou et la `jumelle()` de la tablette ; supprimer un poste flague vérité + jumelle, journal
  intact. Garde : `scripts/check-pointage-admin.ts` (copie de dev).
- « Présence » = fin − début **brute**, pauses terminées seules (le SQL du legacy) ; un message
  vise **un** salarié ; le login (3 car.) est unique sur toutes les lignes, supprimées comprises.
- ⚠️ **Lissage = plancher au quart d'heure** (`cumul − cumul mod 15`), pas « le plus proche » ; type
  du jour proposé par l'heure du premier début (M < 07:00, J < 11:00, A < 16:00, sinon N) ; une semaine
  validée se rouvre. Lettres M/A/N/J/E → repas jour (M, A, E) / nuit (N) / aucun (J).
- ⚠️ **Une Variable se saisit comme effet sur le solde et se stocke négée** (`info = −effet`, le signe du
  legacy) ; solde annuel = Σ lissage − Σ prev − Σ info ; « Initialiser l'année » refuse une année déjà remplie.
- Paie : **un repas ne compte que si le jour lissé fait ≥ 6 h** (jour = M/A/E, nuit = N, rien pour J) ; heures
  de nuit = Σ des jours N ; semaines validées seules.

## Rapports de pointage par email (ex-n8n) — automates, onglet Destinataires

Deux emails remplacent les workflows n8n « pointage » et « Bilan des Heures Annualisées »
(2026-09-22) : **Rapport de pointage** (lun–ven 9 h, la veille ; le lundi vendredi → dimanche)
et **Bilan des heures annualisées** (mardi 9 h). **Destinataires choisis dans l'onglet
« Destinataires » de chaque automate** (Agents IA › Automates, 2026-10-02 — l'onglet Notifications
de Paramètres › Utilisateurs est retiré, `/api/notifications-trm` aussi ; même store), réservé à
qui a le menu « Pointage » (`screen_pointage`). **Dossier : `claude_doc/rapports-pointage-email.md`.**

- ⚠️ **Le rapport quotidien ne liste que les pointages à vérifier** (2026-10-02) : salariés
  conformes absents, **aucun e-mail quand tout est conforme** (l'exécution dit « Rien à
  signaler »). Le filtre est dans `contenuRapportPointage`, jamais dans `analyserJours()`
  (la tablette montre aussi les jours conformes). Le bilan du mardi reste complet.

- ⚠️ **La minuterie vit dans l'API et ne tourne qu'en production** (`NODE_ENV=production`,
  `lib/rapports-pointage-envoi.ts`) : un API de dev ou de worktree n'envoie jamais rien ; journal
  écrit avant l'envoi = une fois par jour au plus. Expéditeur `tricotbot@etsmalterre.com`.
- Règles dans `lib/rapport-pointage.ts` (pur, testé) : **en équipe** = une ligne
  `planning_bonnetier` ce jour-là (20 min de pause), sinon **journée** 09:00–12:00 /
  14:00–18:00 ; retard > 5 min, départ anticipé > 5 min (une règle, 2026-12-08), avance / dépassement > 10 min, repas
  ± 10 min de son horaire (2026-10-05) ; ⚠️ jamais compensés entre eux. Une sortie oubliée entre
  deux lignes est signalée. Lu sur `lst_horaire`.

## Fournitures — aiguilles et platines (LIVA #1263)

Menu **« Fournitures »** (`screen_fournitures`, **`seed: false`**) : Références · Stock · Gestion,
écrans **propres à TRM** (« Fils » reste celui d'ETM, intouché) + l'onglet Aiguilles d'Atelier ›
Maintenance. API `/api/fournitures-trm` (`routes/fournitures-trm.ts`), règles pures
`lib/fournitures-trm.ts`. Remplace le sheet « Stock aiguille » de Nicolas, repris par
`seed-fournitures-trm.ts`. **Dossier : `claude_doc/fournitures.md`.**

- ⚠️ **Tables `trm_fourniture_*`** : le legacy Confection a déjà `fourniture_fournisseur` & co.
- ⚠️ **Le stock est un registre signé** (`trm_fourniture_mouvement`, par article × constructeur,
  NULL = non ventilé) ; **« Changer le jeu » sort le stock sans jamais refuser** (stock du
  constructeur, puis non ventilé, puis négatif — un inventaire corrige).
- ⚠️ Un métier tourne avec TOUTES ses références ; une référence est **partagée** par ses métiers.
- ⚠️ **« Vers le stock tampon »** (LIVA #1285) sort du stock ce que le régleur met dans la boîte
  de l'atelier ; **la boîte elle-même n'est pas suivie** (marqueurs orange / rouge physiques —
  décision de Vincent, ne pas la modéliser).
- Droits `edit_fournitures` (catalogue, stock, stock tampon, fournisseurs) et `edit_maintenance` (le métier, le jeu).

## Agents IA — les agents et automates de TRM

⚠️ **Plus un menu de TRM depuis le 2026-10-27 : dans la Console Administration**
(`admin.intra.etsmalterre.com`, repo `admin-malterre`, vue TRM `/agents/trm` et `/automates/trm`),
réservée aux membres `admin` (ETM `claude_doc/auth_permissions.md` § Console). Les anciennes
adresses `/agents-ia/*` redirigent (`ConsoleRedirect`). Ce qui suit reste vrai des écrans.

Anciennement menu **« Agents IA »** (`screen_agents_ia`, **`seed: false`**) : Agents (`/agents-ia/agents`,
« Planning atelier » depuis LIVA #1296) et **Automates** (`/agents-ia/automates`, le Rapport de pointage et le
Bilan des heures annualisées, venus du menu d'ETM le 2026-10-01). **Les écrans sont ceux
d'ETM** (`@etm/pages/AgentsIa`, `@etm/pages/Automates`), la seule différence est la prop
`basePath` (`/agents-ia-trm`, `/automates-trm`). **Dossier : `claude_doc/agents-ia.md`.**

- ⚠️ **Un agent / automate appartient à une app par `app: 'trm'` dans son catalogue**
  (API `lib/agents/catalog.ts`, `lib/automates/catalog.ts`, absent = ETM) ; chaque montage
  ne liste que les siens et répond 404 aux autres. Le moteur les fait tous tourner.
- **« Planning atelier » (LIVA #1296)** ne tourne jamais seul (`declenchement: { type: 'ecran' }`) :
  bouton Tricobot « Faire le planning » d'Atelier › Planning sur une semaine vide, consignes d'Isa,
  semaine écrite puis « Valider le planning » = son retour. ⚠️ À l'arrêt par défaut : le passer **En
  service** dans Agents IA, sinon le bouton n'apparaît pas. Dossier `claude_doc/atelier-planning.md`.
- **« Ajuster le planning » (LIVA #1444)** sur une semaine déjà planifiée : ⚠️ une **proposition**, rien
  d'écrit avant « Accepter » / « Modifier » (« Refuser » et « Demander autre chose » demandent pourquoi) ;
  rien avant demain ne bouge ; Tricobot lit les **arrêts RH** des fiches reliées (dates seules, la grille et
  le PDF écrivent « Arrêt de travail », **jamais la nature**) et une ligne rouge signale un absent encore
  planifié. Dossier `claude_doc/atelier-planning.md`.
- Droits `edit_agents_ia` / `evaluer_agents_ia` du **store TRM** (`permission-keys-trm.ts`),
  vérifiés sur chaque écriture des montages TRM.

## Production / deploy

- **Host**: `https://trm.intra.etsmalterre.com` (HTTPS only since 2026-09-10; Caddy `10.10.20.5` terminates TLS) → nginx on `mps-webapps` (`10.10.20.4`, hostname `mfprod-erp` until 2026-09-09), dist at `/home/debian/mps_trm/dist`, `/api/` proxied to the MPS API (`10.10.20.3:8081`).
- **Deploy ownership**: this repo's `/trm_deploy` skill ships the **TRM web bundle only**. The shared API (and `etm.intra.etsmalterre.com`) is deployed exclusively from the ETM checkout with its `/etm_deploy`. If a TRM feature needed API changes, the API deploy (from ETM) must happen **before or with** the TRM web deploy — and that ETM leg is part of the job: on `/trm_deploy`, go run `/etm_deploy` in the ETM checkout rather than handing the deploy back to the user (see `trm_deploy` §Scope).

## Branding

Identical to ETM — same colors, same design system:

| Color | Hex | Usage |
|-------|-----|-------|
| **Primary Blue** | #143D6B | Sidebar, navigation, headers |
| **Vivid Gold** | #F2B80A | CTAs, highlights, active states |
| **Accent Blue** | #3B7DC9 | Links, alternative accent |

Full design system: **`../ETM/.claude/skills/mps_designer/SKILL.md`** — the one and only
copy. This repo's `.claude/skills/mps_designer/SKILL.md` is a short **pointer** to it, not a
duplicate: it used to be a full copy with a "re-sync when it changes" note, that never
happened, and by 2026-07-30 it was 709 lines behind and teaching patterns ETM had already
replaced. Never restore the copy — improve ETM's file instead.

The `public/logo-*.png` files are currently the ETM logos as placeholders — replace with TRM logos when available.

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | React 18 + TypeScript 5.7, Vite 6, Tailwind CSS 3.4 |
| UI | Radix primitives (shadcn-style), Lucide icons |
| State | TanStack React Query 5 |
| Monorepo | pnpm + Turborepo (apps/web only for now) |
| API (external) | ETM Express API on HFSQL — see Architecture above |

## Navigation Structure

Mirrors the legacy WinDev app in Tricotage Malterre mode (top → bottom):

1. **Tableau de bord** (`/`, `/tableau-de-bord/:id`) — implemented, the ETM widget grid shared verbatim (see "Tableau de bord" below). Widgets propres à TRM : **Poids des pièces** et **Pièces à visiter**, plus les quatre widgets financiers d'ETM sur la partition société 2.
2. **Clients** — **Commandes** (`/clients/commandes`, implemented — voir "Commandes clients" ci-dessous), **Expéditions** (`/clients/expeditions`, implemented — TRM-specific, NOT shared, see below), **Facturation** (`/clients/facturation`, implemented — TRM-specific, NOT shared, see below), **Gestion** (`/clients/gestion`, implemented — see "Clients › Gestion" below), Planning
3. **Fils** — **Références** (`/fils/references`, shared verbatim with ETM), **Stock** (`/fils/stock`, implemented — TRM-specific, NOT shared, see "Fils › Stock" below), **Fournisseurs** (`/fils/fournisseurs`, shared verbatim with ETM)
3b. **Fournitures** — Références, Stock, Gestion (`/fournitures/*`, TRM-only — see « Fournitures » above)
4. **Tombé Métier** — **Références** (`/tombe-metier/references`, implemented — shared verbatim with ETM, see "Shared screens" below), Échantillons, **Stock** (`/tombe-metier/stock`, implemented — TRM-specific, NOT shared, see below). Menu icon is the custom `TmRollIcon`.
5. **Production** — **Bilan bonnetiers** (`/production/bilan-bonnetiers`, Vincent seul — see below), **Ordres de fabrication** (`/production/of`, implemented — see "Production › Ordres de fabrication" below), **Planning** (`/production/planning`, implemented — see "Production › Planning" below), **Visitage** (`/production/visitage`, implemented — see "Production › Visitage" below), **Prime** (`/production/prime`, implemented — see "Production › Prime" below), **TRS** (`/production/trs`, implemented — see "Production › TRS" below)
6. **Atelier** — **Maintenance** (`/atelier/maintenance`, implemented — see "Atelier › Maintenance" below), Bonnetier, **Planning** (`/atelier/planning`, implemented — weekly bonnetier grid over `planning_bonnetier` + desiderata dialog + Tricobot « Faire le planning »; API route `ETM/apps/api/src/routes/planning-atelier.ts`; dossier `claude_doc/atelier-planning.md`)
7. **Qualité** — Défauts récents, **Retour client** (`/qualite/retour-client`, implemented — the menu’s index redirect, see "Qualité › Retour client" below), Analyse
8. **Rapports** — **Finance** (`/rapports/finance`, implemented — the menu's only screen, shared verbatim with ETM; see "Rapports › Finance" below). The Production / Lots de fils / État stock fil / Analyse placeholders were removed with it.
9. **Pointage** — Horaires, Semaines, Prévisionnel, Paie, Salariés (see « Pointage — le menu de l'ERP »).
10. ~~Agents IA~~ and ~~Paramètres~~ — **moved to the Console Administration on 2026-10-27** (`admin.intra.etsmalterre.com`, repo `admin-malterre`, TRM view `/agents/trm`, `/automates/trm`, `/utilisateurs/trm`, `/outils/trm`; membership `admin`, ETM `claude_doc/auth_permissions.md` § Console). Old URLs redirect (`@etm/components/layout/ConsoleRedirect`); the profile menu links to it. What follows describes those screens as they were mounted here.
11. (former) **Paramètres** — **Utilisateurs** (`/settings/utilisateurs`, implemented, admin-only — see "Paramètres › Utilisateurs" below), **Outils** (`/settings/outils`, given in Écrans › Paramètres — no action key, the API checks the screen grant): the weekly Sage balance import, ETM's `SettingsOutils.tsx` through `@etm` with `basePath="/outils-trm/import-sage"` — edit it in ETM (rules + refusal of an ETM file: ETM `screen_notes.md` § 14). `/settings` lands on the first Paramètres screen the viewer may open (`@etm/pages/SettingsIndex`).

All other screens are `PagePlaceholder`s for now. Legacy references for each domain: `FEN_Gestion_des_OF.wdw`, `FEN_Machines.wdw`, `FEN_Rapport_de_production.wdw`, etc. in `C:\Mes Projets\TRMPROD\` and the main MPS WinDev project (`FI_Planning_Atelier.wdw`, `FEN_Desiderata.wdw` in TRM mode).

### Urgence demandée par Ets Malterre (2026-11-16)

Une commande de tricotage d'ETM arrive **sans date** : TRM donne son délai (sous 1 jour ouvré).
La seule date qu'ETM demande est celle d'une **urgence** (« Passer en urgence » côté ETM, MPS API
`lib/urgence-sst.ts`, ETM `claude_doc/doctrine_delais.md` §5 quinquies). Sur Clients › Commandes :

- la commande miroir porte la **sirène** (`@etm/components/sst/UrgenceIcon`, ETM mps_designer §47 :
  l'icône de l'urgence dans toutes les applis, jamais un autre glyphe) ;
- tant que la réponse est due (`urgence_a_repondre` sur la liste, `urgence.etat` ≠ `repondue` sur la
  ligne), la carte est **rouge** (« Urgence demandée : répondre ») : ici c'est à TRM d'agir ;
- TRM répond par le **délai** (la fenêtre existante ; une date plus tôt que le délai déjà donné est
  acceptée tant que l'urgence attend, refusée sinon) ou par **« impossible »**
  (`POST /commandes-trm/lignes/:id/urgence/refus`, troisième écriture qu'un miroir accepte après
  l'état et le délai). Répondue, la ligne reste « Urgent » jusqu'à sa livraison.

`tailwind.config.js` lit `ETM_WEB_SRC` dans `.env.local` comme `vite.config.ts` : un fichier
partagé qui n'existe encore que dans un worktree ETM jumelé est scanné lui aussi.

### Commandes clients data model (legacy, shared HFSQL)

`commande_client` / `ligne_commande_client` scopés `IDsociete = 2` ; une ligne TRM est
`TYPE = 1` en Kg (écru) ou **`TYPE = 4` en pièces (rectiligne : cols / bandes, `ref_rectiligne`,
LIVA #1185 — pas d'OF ni de pièce, les chemins « rouleaux » répondent 409 `ligne_rectiligne`)**.
**Une ligne rectiligne se LIVRE par quantité** (LIVA #1381, 2026-11-20) : « Livrer » dans son
tiroir crée un avis dont la ligne porte le compte (`ligne_expedition.quantite`, 0 sur toute
ligne de rouleaux), et la facture part de cet avis — pas d'OF pour les cols (décision de
Vincent). Dossier § « Livrer des cols / bandes ». Suivi par la production : `ordre_fabrication.IDligne_commande_client` →
`stock_ecru.IDLigne_Commande_TRM` → `ligne_expedition` via `IDligne_expedition_TRM`.
**Dossier complet : `claude_doc/commandes-clients.md`** (modèle, tarif, tiroir Progression,
« Créer un OF », confirmation Imprimer / Email).

- ⚠️ **`IDcommande_ETM > 0` = miroir d'une commande sous-traitant ETM, LECTURE SEULE ici**
  (93 % du registre) ; l'API refuse en 409 `commande_miroir_etm`. **Sauf l'état** (LIVA #1100,
  2026-09-02) : TRM solde un miroir une fois tous ses OF terminés et tous ses rouleaux expédiés
  (`cloture` sur le détail, 409 `commande_non_terminee`) ; ETM le voit « Soldée par TRM » et
  clôture sa propre commande — personne n'écrit le drapeau de l'autre société. **Et sauf le
  délai** (LIVA #1123, 2026-09-07) : `PUT /lignes/:id/delai` écrit `date_livraison` sur la
  ligne TRM **et** sur la ligne sous-traitant ETM (`sstDelaiSets`, `lib/sst-shared.ts` : gel
  de la date d'origine, `Attente_Delai` → `En_Cours`) — bouton horloge de la stat « Délai »
  de la carte de ligne, actif sur un miroir. **La liste de gauche se colore sur le délai**
  (§30 : rouge = à faire de notre côté — sans délai ou dépassé ; ambre = sous 3 jours), la
  pastille compteur compte les rouges ; la phase reste dans sa pastille.
- **« Solder » se confirme** (LIVA #1171, 2026-09-17) : `SolderDialog` en bandeau §18.D,
  une phrase (miroir ≠ native), « Rouvrir » direct. La commande soldée quitte « En cours »
  aussitôt — voulu ; ne pas réintroduire le « ghost » ni les tuiles de bilan (essayés,
  retirés). Dossier § « Solder ».
- ⚠️ **Un miroir peut disparaître sous les yeux de TRM** (LIVA #1399) : ETM supprime sa
  commande sst, le miroir part avec. Un **404** sur l'état ou le détail = « supprimée par
  Ets Malterre » (`lib/commande-etat-error.ts`, `dropGoneCommande`), jamais la phrase sur
  les OF / rouleaux, réservée au 409 `commande_non_terminee`.
- **Tarif suggéré = `max(PrixDeRevientTRM / 0,7, ref_ecru.prix)`**, la base retenue telle
  quelle quand elle gagne — **la même règle que `trmLinePrix`** (sous-traitance ETM → TRM,
  colle au WinDev) depuis le 2026-09-11 (LIVA #1151). La règle « base = plancher sur le coût »
  (`max(cost, base) / 0,7`) du 2026-08-26 est retirée ; ne pas la réintroduire. La pastille
  de marge s'explique au survol (`PrixTooltip`).
- ⚠️ **L'onglet Stock de fil est scopé au client de la commande** (`IDclient`, `IDMagasin = 1`,
  `terminé = 0` — les trois, `stock > 0` ≠ `terminé = 0`). TRM tricote à façon. **Sauf sur
  un miroir : les lots affectés sur la ligne sst ETM passent quel que soit leur propriétaire**
  (LIVA #1273 — fil Sigvaris ; jamais « tous les lots du client d'ETM »).
- ⚠️ **Une composition est une liste de POSITIONS D'ALIMENTATION, pas de fils** : lignes en
  double légitimes, clés par `IDcomposition_ecru`, jamais regroupées par couple (fil,
  coloris). Le test de manque de lot est **par lot**, jamais par ligne.
- « Créer un OF » (`CreateOfDialog.tsx`, partagé avec Production › OF, sous `edit_of`)
  n'apparaît que si chaque fil de la composition a un lot coché ; « Ajouter un fil » sert à
  tricoter hors fiche **et** à servir une part depuis plusieurs lots (badge « hors réf »
  neutre). `obs_ref_ecru` y est en lecture seule. ⚠️ **Sur le miroir d'une sst ETM, un OF ne
  tricote que des fils AFFECTÉS sur la ligne ETM** (LIVA #1159, décision du 2026-09-14) :
  `lookups/composition` renvoie `affectation` (lot affecté = lot par défaut, « affecté » dans
  le picker), le dialogue barre « Créer l'OF » avec un encart rouge nommant le fil manquant,
  et l'API répond 409 `fil_non_affecte` (`POST /of-trm`, `PUT /of-trm/:id/composition`). Le
  fil (réf + coloris) est imposé, pas le lot ; une commande TRM native n'est jamais bloquée.
  ⚠️ **La sélection suit le droit de l'action** (2026-09-22) : sans `edit_of` l'onglet Stock
  de fil n'a ni cases ni clic de ligne, sans `edit_expeditions` l'Affectation non plus — une
  case qu'aucun bouton ne consomme passe pour un bouton cassé. Tout futur multi-select §44
  gardé par un droit cache ses cases sous la même clé.
- `ligne_commande_client.prix` est un réel 4 octets : arrondir le bruit flottant à l'affichage.
- Le PDF de confirmation est `CommandeClientPdf.tsx` d'ETM rendu avec `company: companyTrm`,
  disponible aussi sur les miroirs, pas de CGV, journal `envoi_email` `IDtype_doc = 7`.

### Clients › Expéditions data model — why it is NOT a shared screen

`expedition` partitionné `IDsociete = 2` mais marchandise différente d'ETM : écran propre
(`ClientsExpeditions.tsx`, `routes/expeditions-trm.ts` → `/api/expeditions-trm`). Pièces =
`stock_ecru.IDligne_expedition_TRM`, pool libre `IDLigne_Commande_TRM`, Textile seulement,
avis d'expédition = `BonLivraisonPdf` `variant: 'trm'` (`companyTrm`).
**Dossier : `claude_doc/clients-expeditions.md`.**

- ⚠️ **Handover rule** : c'est **« Expédier » côté TRM** (pas la réception ETM — sondé sur le
  legacy le 2026-09-02) qui stampe `lot = 'trm<IDexpedition>'` sur tout rouleau expédié et
  bascule `stock_ecru.IDsociete` 2 → 1 quand le client est Ets Malterre
  (`stampShippedPieces` / `releaseShippedPieces`). **Les lectures ne filtrent jamais
  `IDsociete`** ; un rouleau ne revient à TRM que si ETM n'y a pas touché, sinon 409.
- **« Expédier » depuis Clients › Commandes** (LIVA #1109) : tiroir Progression › Affectation,
  sélection §44, `POST /commandes-trm/:id/lignes/:ligneId/expedier` — un avis, une ligne.
  L'onglet Expédition du même tiroir **imprime et envoie l'avis** (LIVA #1221), mêmes
  endpoints et même dialogue que l'écran Expéditions, et s'ouvre sur l'avis juste créé.
- Validé / dévalider retiré ; « facturée » ⇒ toute écriture 409. `envoyé_client` /
  `envoyé_sst` accentués, jamais nommés en SQL.
- **Écritures sous `edit_expeditions`** (fermé par défaut — `seed-edit-expeditions-trm.ts --write`
  sur le serveur avant le déploiement web), « Expédier » compris.

### Clients › Facturation — partitioned, but the SAME object as ETM's

`facture` / `facture_prov` : même objet des deux côtés, donc **une fabrique montée deux
fois** — `createFacturesRouter(scope)` → `/api/factures` + `/api/factures-trm`. Écran
`ClientsFacturation.tsx`. **Dossier : `claude_doc/clients-facturation.md`.**

- Deltas : code comptable exposé (« Vente à façon » vs « … internationale ») ; **pas de
  liseré « non envoyé »** (TRM n'envoie pas ses factures par email).
- ⚠️ La proforma lit `stock_ecru.IDligne_expedition_TRM` (ETM : `_ETM`) — la mauvaise
  colonne facture le poids d'une autre expédition.
- Test pour tout futur écran sur table partitionnée : « même objet ? » → fabrique de
  routeur ; sinon route propre (patron `stock-ecru-trm.ts`).

### Tombé Métier › Stock data model — why it is NOT a shared screen

`stock_ecru` société 2 est un **autre objet** que la moitié ETM (tricoté en interne, OF →
métier, pas de magasin, expédié au client). Écran `TombeMetierStock.tsx`, API
`routes/stock-ecru-trm.ts` → `/api/stock/ecru-trm`, lecture seule.
**Dossier : `claude_doc/tombe-metier-stock.md`.**

- Réservation client = `IDLigne_Commande_TRM` ; « en stock » = `IDligne_expedition_TRM = 0` ;
  filtres Disponible / Affecté / Tous. `resolveClientReservations` et
  `fetchDefectsByEcru` sont **exportés** de `stock-ecru.ts`, pas dupliqués.
- Le tiroir réimprime l'étiquette Dymo via `GET /visitage-trm/etiquettes?ids=` (désactivé
  si `IDordre_fabrication` nul) — ⚠️ cet endpoint a **deux appelants**, poste compris.
- ~1 000 pièces : le double rendu §27 est gardé par `useIsDesktop()` (voir React rules).
- **Depuis le 2026-09-02 (LIVA #1108) les observations d'un rouleau s'écrivent depuis le
  tiroir**, sous `edit_stock_ecru` (catégorie « Tombé Métier », fermé par défaut — à accorder
  à Nicolas Antonino après déploiement) : `PATCH /api/stock/ecru-trm/:id { observations }`,
  `z.strict`, partition `IDsociete = 2` sur la ligne. **Et depuis le 2026-09-11 (LIVA #1150)
  le choix**, sous sa propre clé `edit_choix_stock_ecru` (même PATCH, `second_choix`,
  chaque champ vérifié contre sa clé) : ⚠️ **le numéro n'est pas renuméroté** (identité du
  rouleau, tout le code lit le drapeau), la réservation suit (2ᵉ → ligne 0, 1er → ligne de
  l'OF), 409 sur un expédié, trace `evenement_piece`, bandeau « étiquette à réimprimer ».
  Le poids reste ce que le poste de visitage a pesé.

### Clients › Gestion (`/clients/gestion`) — port of `FI_Gestion_Client_TRM.wdw`

Classeur §39, `ClientsGestion.tsx`, API `routes/clients-trm.ts` (`/api/clients-trm`, 27
clients). Plomberie serveur partagée dans `lib/clients-common.ts` (importée par les deux
apps). **Dossier : `claude_doc/clients-gestion.md`.**

- ⚠️ Champs TRM-only : `rib`, `domiciliation`, `IDtransporteur`, **`bloqué`** (accentué →
  `setClientFlag`, réinsertion positionnelle). **Ne jamais nommer** dans un UPDATE les champs
  de la fiche ETM (`client_interne`, `IDsecteur_activite`, `journal_commercial`…).
- `tva` / `code_comptable` partitionnés : toujours `/clients-trm/lookups/*`.
- Deux lacunes assumées (legacy PCS-compressé) : pas de radio « En Attente » sur Stocks de
  fil, colonne « Marge Brute » rendue vide.
- ⚠️ **Client français à 0 % = mention légale obligatoire** (LIVA #1248) : carte « Exonération
  de TVA » de l'onglet Info (+ attestations du client), imprimée sous les totaux de tous les PDF
  client ; UE / hors UE prennent leur article du pays (`ETM/apps/api/src/lib/tva-mention.ts`).

### Production › Ordres de fabrication (`/production/of`) — port of FEN_Gestion_des_OF.wdw

Fiche + pill §29, `ProductionOf.tsx`, API `routes/of-trm.ts` (`/api/of-trm` — les tables OF
n'ont **pas d'`IDsociete`**). Droit `edit_of` sur toutes les routes d'écriture. Dossier plan :
`~/.claude/plans/golden-petting-shell.md`.
**Dossier complet : `claude_doc/production-of.md`** (mapping du formulaire, file d'attente,
recherche, onglets, Observations régleur).

- File : `priorite` par métier (1 = en cours, 0 = terminé), un `est_actif` par métier ;
  Terminer re-classe et active la tête si `auto_activation = 1` — **une seule voie**,
  `terminerOf()` dans `ETM/apps/api/src/lib/of-queue-trm.ts`, web et PWA. ⚠️ L'app
  Android legacy (toujours en service) ne bascule qu'`est_actif` : l'ERP lisait le
  reliquat « En attente » et le visitage ouvrait l'ancien OF (LIVA #1128) ;
  `healHandedOverOfs()` le ferme à la lecture (OF, visitage). Ne jamais écrire
  `est_actif` / `est_termine` / `priorite` ailleurs.
- **« Réactiver l'OF »** (LIVA #1197) : un OF terminé revient « En attente » en tête de
  file, jamais « en cours » — `reactiverOf()`, même module. ⚠️ Il **vide `arret_prod`**,
  sinon `healHandedOverOfs()` le referme ; refusé sur une commande soldée (409).
- **Un métier est libellé par `machine.emplacement`, `nom` en repli** (`machineLabel()`,
  API + `lib/machine.ts` ; LIVA #1102 : le 1G s'affichait « Beck »). **Sur tous les
  écrans TRM depuis LIVA #1199 (2026-09-24)** : toute route lit le libellé via
  `resolveMachineLabels()` (`lib/production-trm.ts`), jamais `machine.nom` seul.
- **Recherche identique dans les trois onglets** ; Terminés via `?q=`, `searchTermineIds`
  en JS (LIKE HFSQL ne replie pas les accents). ⚠️ Un nombre est à la fois n° d'OF et
  référence plausible : l'OF exact en tête, puis les libellés.
- ⚠️ **L'onglet Obs. lit `obs_ref_ecru` (consignes durables de la référence, par métier et
  coloris), empilé avec `message_of`** — pas `message_of` seul (corrigé le 2026-08-27).
  Scope lu sur l'OF (ses `IDref_ecru` / `IDcolori_ecru`), pas sur la ligne de commande.
  Saisie via `components/of/ObsRefEcru.tsx`, sous `edit_of` + mode édition ; INSERT
  positionnel (`DATE` réservé) ; une modification ne re-date pas la ligne.
- ⚠️ L'écran Tombé Métier › Références (fichier ETM) reçoit l'éditeur par la prop
  `obsOfEditor` (un composant injecté depuis `router.tsx`), jamais une URL TRM.
- ⚠️ **Stock de fil = le LOT choisi, jamais la paire (fil, coloris)** (LIVA #1147) : colonne
  « Stock » de Tricoter, barre « Réalisable » et « Finir le fil » partagent une règle,
  `lib/realisable-fil-trm.ts` (API) = `lib/realisable-fil.ts` (web, test de parité).
- Deux colonnes du corps de fiche au-dessus de ~780 px de **panneau** (`useElementSize`),
  jamais un palier Tailwind ; en-tête sur une ligne ; consigne en bandeau rouge §46.
- Approximations signalées : % par pièce, filtre faux-arrêts 120 s ; Imprimer (ETAT_OF)
  toujours placeholder.
- **« Ajouter un fil » / « Ajouter un lot » sont un DIALOGUE** (`AjouterFilDialog`,
  `components/of/FilPickers.tsx`, LIVA #1160, 2026-09-16), empilé sur `CreateOfDialog` ; les
  deux champs d'emblée, lot obligatoire en mode `lot` seulement. Ne pas réintroduire le
  panneau qui grandissait dans la carte. Dossier § « Ajouter un fil / lot ».

### Production › Bilan bonnetiers (`/production/bilan-bonnetiers`, 2026-12-08)

Mesures par bonnetier pour l'entretien individuel, **Vincent seul** (`view_bilan_bonnetiers`, fermé,
toutes les routes). API `/api/bilan-bonnetiers-trm` (règles pures `lib/bilan-bonnetiers-trm.ts`), mise en
page « Charge opérationnelle » de la Console. **Dossier : `claude_doc/bilan-bonnetiers.md`.**

- ⚠️ Horaires décalés : la **part prise** se juge à l'instant de chaque tâche, 1/*n* par bonnetier pointé.
- ⚠️ Pointeuse lue par `analyserJours()` (règles de l'email), jamais une copie ; > 60 min du planning = non jugé.
- Exclus : régleurs + Olivier (`trm_bilan_exclu`) ; objectifs **datés** (`trm_bilan_objectif`) ; pas de rouge.
- Nicolas, Mickaël, Olivier (horaire de journée, `HORAIRES_FIXES`) se sélectionnent aussi : fiche et PDF **« À l'heure » seuls** (`VueJournee`, `FicheJournee`).

### Production › Planning (`/production/planning`) — port de `FI_Planning_Commande` (LIVA #1250)

Métiers à gauche, chaque ligne de commande TRM encore à tricoter sur une frise ; la fin de sa
dernière barre est sa **« fin prévue »**, reprise sur la carte de ligne de Clients › Commandes.
API `/api/planning-prod-trm` (`ETM/apps/api/src/lib/planning-prod-trm.ts`, pur et testé).
**Dossier : `claude_doc/production-planning.md`.**

- ⚠️ **Les dates se calculent à chaque lecture, jamais stockées** : un glisser enregistre le
  métier et le rang (`planning_prod_ligne`), rien d'autre. Les colonnes legacy
  `IDmachine_planning` / `planning_*` ne sont ni lues ni écrites.
- ⚠️ **Calendrier = le planning des bonnetiers tant qu'il est rempli (21 j max), puis le régime**
  (3×8 par défaut, 2×8, 2×7 = 6–20, personnalisé — `planning_prod_reglage`, migration
  `0006` à passer avant l'API). **Rendement MESURÉ par métier** (facteur de calibration,
  dépasse 100 %), pas le 17 × 0,6 du legacy (~40 % optimiste).
- Droit **`edit_planning_prod`** (placer une ligne, régime) ; déplacer un OF reste sous
  `edit_of`.

### Atelier › Maintenance (`/atelier/maintenance`) — port de `FI_Maintenance.wdw`

Fiche §4–§9, `AtelierMaintenance.tsx` + `MaintenanceGauge.tsx`, API
`routes/maintenance-trm.ts`. Spec récupérée dans le **cache de compilation WinDev**
(`MPS.cpl/<user>/00000000/FI_Maintenance.*.wcw`). Droit `edit_maintenance`.
**Dossier : `claude_doc/atelier-maintenance.md`.**

- ⚠️ « Description » = `machine.commentaire`, **pas** `nom`. Vraies fautes de colonnes :
  `observation_maintenace`, `comm_pulsonque`. Le `SET` ne nomme que la maintenance.
- Compteur rouloir : **seuil 15 000 Kg** — constante de module ; si elle change, table
  datée comme `BAREMES_PRIME`.
- **Depuis le 2026-10-01 (Mickaël)** : Ventilateurs / Couronnes / Fuites d'air **par métier**
  (migration PG `0007`, `operation_maintenance.portee` + `operation_maintenance_metier`), entretiens
  d'atelier à part (sidebar « Atelier », extensibles), onglet Rouloir retiré, et **kg tricotés depuis
  chaque entretien** = rouleaux pesés (`lib/maintenance-trm.ts`) — le compteur rouloir aussi.
- **Onglet Aiguilles (LIVA #1263, 2026-10-07)** du panneau de droite : références du métier par
  position, **« Changer le jeu »** (sort le stock). Données = module Fournitures, voir ci-dessous.
- **Historique par élément (2026-10-07)** : ligne cliquable hors édition → `HistoriqueDialog` ;
  « Effectué ce jour » prend un commentaire. Table PG `trm_maintenance_journal` (migration `0013`) ;
  ⚠️ la date + commentaire stockés d'un élément sont la **copie de sa dernière ligne**, et le mode
  édition ne corrige que celle-là.

### Production › Visitage (`/production/visitage`) — port of `FI_Visitage.wdw`

Layout **« Poste » (§45)**, `ProductionVisitage.tsx`, API `routes/visitage-trm.ts`
(`/api/visitage-trm`), helpers `lib/production-trm.ts`. Droit `saisie_visitage` (bouton
Valider + route d'écriture seulement). Dossier plan : `~/.claude/plans/visitage-tombe-metier.md`.
**Dossier complet : `claude_doc/production-visitage.md`** — le plus long, à lire en entier
avant de toucher `POST /valider`, la carte rouleau ou l'étiquette.

- ⚠️ **`POST /valider` est le seul écrit, sans transaction** : crée les `stock_ecru`,
  convertit les défauts (`Type_Reference` 1 → 2, origine sur `Type_Spotteur`), trace
  l'événement, **décrémente le fil** (Σ poids × `pourcentage/100`, déclassés compris).
  `?dry_run=1` pour les gardes.
- ⚠️ **Sérialisé côté API (`validerLock`, `lib/serial-lock.ts`) et tiré une fois côté web
  (`createLatch`)** depuis l'incident du 2026-08-28 (double POST → rouleaux en double).
  `isPending` ne suffit pas. Le même patron « check, MAX+1, INSERT » sans verrou existe
  dans les autres routes d'écriture TRM.
- **Valider se confirme ; Entrée = Valider** (LIVA #1195) : bouton et Entrée ouvrent
  `ValiderDialog`, Entrée, Entrée valide et imprime. ⚠️ Une touche tenue ne confirme jamais
  (répétitions ignorées, `entreeOuvreValidation`, testé) — ne pas l'assouplir.
- Deux séquences par OF (1er choix `< 1000`, déclassé dès **1001**) ; pièce isolée offerte
  7 jours (`ORPHAN_MAX_AGE_DAYS`, dur) ; quantité d'un défaut corrigible au poste, **champ
  vide = ne touche à rien, jamais 0** (`qteDigits` / `qteCommit`, testés).
- ⚠️ **Un déclassé sort sans réservation** (`IDLigne_Commande_TRM = 0`, affecté à la main à
  l'expédition) ; seul le 1er choix porte la ligne de l'OF. Le poste a réservé ses déclassés
  sa première semaine (LIVA #1129, corrigé le 2026-09-07) : `fix-choix2-affectation-trm.ts
  --write` sur le serveur après l'`/etm_deploy`, `probe-visitage-trm.ts` §6 surveille.
- La carte rouleau porte sa teinte sur son corps : rien de posé dessus ne peut être un
  lavis de la même teinte. Identification par visage (`VisiteurGate`, local à l'écran).
- **Étiquette Dymo** à la validation (`EtiquetteEcruPdf.tsx`, port de `ImprimeEtiquetteTM`,
  `printPdf()` via blob + iframe) : ⚠️ **noir et blanc par construction** (une Dymo est
  thermique, jamais de couleur au poste — le test refuse toute autre couleur ; bande de
  gauche = un « tampon », M mono + métier en réserve) ; ⚠️ `SAFE_RIGHT = 26` pt est une
  **zone imprimable**, ne pas rééquilibrer ; le poste lance Chrome avec `--kiosk-printing --user-data-dir=
  "C:\visitage-profile" --app=https://trm.intra.etsmalterre.com/production/visitage`.
- Scripts : `probe-visitage-trm.ts`, `check-visitage-trm.ts`, seeds dev-only.

### Production › TRS (`/production/trs`) — port de `FI_TRS.wdw`

Tableau de bord d'équipe : bonnetiers **pointés**, quatre KPI dépliables, timeline par
métier. `ProductionTrs.tsx` + `components/trs/*`, lib `lib/trs-equipe.ts` ; API
`GET /api/trs/equipe?debut=` (`lib/trs-equipe-trm.ts`, **le même `calculerTrs` que la
tablette**). Droit **`view_trs`, fermé par défaut, accordé à la main** ; `/trs/atelier`
reste ouvert. Dossier plan : `~/.claude/plans/curried-nibbling-wave.md`.
**Dossier : `claude_doc/production-trs.md`.**

- ⚠️ Les bonnetiers viennent de `pointage`, pas du planning ; les régleurs sont affichés
  (delta assumé). Une seule réponse par équipe, ~15 requêtes bornées, cache 10 min pour
  les équipes passées.
- Barèmes = FI_TRS verbatim (`SEUILS_FI_TRS`), différents de la tablette ; le test importe
  le fichier de l'API (`ETM_API_TRS_TRM=… pnpm test` en worktree).
- ⚠️ Cellules de grille en `min-w-0 overflow-hidden`, sinon le SVG fige la colonne.
- Sonde `probe-trs-equipe-trm.ts --debut …` à rejouer sur la prod contre la capture du 28/08.

### Paramètres › Utilisateurs (`/settings/utilisateurs`) — TRM's own permission store

`SettingsUtilisateurs.tsx` : Profil (stores partagés) · **Écrans** · **Permissions**.
**Permissions are TRM's own** : `/api/permissions-trm/*`, catalogue
`lib/permission-keys-trm.ts`, store `data/permissions-trm.json` — jamais `/api/permissions`.
**Dossier : `claude_doc/parametres-utilisateurs.md`.**

- ⚠️ **Une clé nommée par un écran TRM mais absente de `TRM_PERMISSION_KEYS` échoue en
  SILENCE** (bouton invisible pour tout non-admin, inaccordable). Garde :
  `check-permission-keys-trm.ts --web <TRM/apps/web/src>`.
- ⚠️ **Le store est un argument explicite des gardes partagées** (`requirePermission(scope)`,
  `FacturesScope.permissions`, `FinanceScope.hasPermission`), jamais un défaut.
- ⚠️ `expeditions-trm.ts` (6 routes) et `planning-atelier.ts` (7) n'ont **aucune garde** ;
  `attachUser()` est best-effort, il n'y a pas de garde globale — toute nouvelle route
  d'écriture porte la sienne.
- **Écrans** : menu = grant (`screen_<menu>`, fermé par défaut), écran = hide
  (`hide_<menu>_<screen>`), clés dérivées de `mainNavigation` ; ⚠️ **hide keys via
  `hasRaw()`, jamais `has()`**. Rideau (`useScreenGuard`), pas un verrou. ⚠️ Nouveau menu
  = `seed-screen-access-trm.ts --menu screen_<menu> --write` sur la prod **avant** le web deploy — ⚠️ **jamais sans `--menu`** : le script nu redistribue TOUS les menus, ceux retirés à la main compris (2026-09-22, 16 menus rendus à cinq comptes, défaits dans l heure).
- ⚠️ **L'écran est celui d'ETM** (`@etm/pages/SettingsUtilisateurs`, 2026-09-30) : ne jamais le
  forker, les différences TRM sont des props (`permissionsPath`, `NotificationsTab`, onglet
  Appareils). **Liste = les membres de TRM** (table `utilisateur_app`, API
  `lib/utilisateur-apps.ts`) — un compte appartient à ETM, à TRM ou aux deux ; un non-membre est
  refusé par la porte (`UserPickerGate app="trm"`) et n'a aucun droit TRM. L'allowlist `TRM_STAFF`
  n'existe plus. Clés livrées : `edit_commandes_client`, `edit_of`, …

### Qualité › Retour client (`/qualite/retour-client`) — port de `FI_Retour_ClientTRM.wdw`

Classeur §39, `QualiteRetourClient.tsx`, API `routes/retours-client-trm.ts`, primitives
`lib/retour-client-trm.ts`, PDF `RetourClientPdf.tsx`. **L'autre bout de Qualité › Dossiers
d'ETM** : une FNC envoyée d'ETM arrive ici comme `retour_client` (`IDdossier_qualite > 0`).
Droit `edit_retour_client`. **Dossier : `claude_doc/qualite-retour-client.md`.**

- ⚠️ **La réponse remonte, le reste non** : `PUT /:id` republie sur
  `dossier_qualite.reponseFNC` via `writeFncReponse()` (un seul propriétaire de l'encodage).
  Affectation et clôture ne remontent jamais.
- ⚠️ `Type_Reference '2'` = `stock_fini.lot` ici, **lot de fil** sur `dossier_qualite`.
  `archivé` seule colonne accentuée (`rcReadCol` / `patchArchive`, filtre en JS) ; `DATE`
  réservé ; `impact_prime` et `defaut` sont mortes.
- Onglet Documents **dégradé en prod** (`doc_qualite` PK/FK accentuées) — `degraded: true`.
- `components/shared/PieceEvents.tsx` est sorti de `ProductionOf.tsx` pour cet écran.

### Fils › Stock (`/fils/stock`) — port of `FI_Stock_Fil_TRM.wdw`

Tableau §27, `FilsStock.tsx`, API `routes/stock-fil-trm.ts` (`/api/stock/fil-trm/*`).
`stock_fil` **n'est pas partitionné** : TRM liste tout, `IDclient` = propriétaire du fil.
Droit `create_stock_fil` (Nouveau lot · Diviser · Archiver — accordé au poste `Visitage`).
**Dossier : `claude_doc/fils-stock.md`.**

- ⚠️ **« Géré par ETM » (`stock_fil.gere_par_etm`, LIVA #1293)** : seul ce drapeau (plus le fil d'Ets Malterre, client 1) fait apparaître un lot chez ETM. Posé à la saisie d'après la liste « Fils gérés par ETM » du client (Clients › Gestion › Stocks de fil, en édition), modifiable sur le lot, recalculé si le client change ; règle API `lib/fil-gere-etm.ts` (repo ETM).
- ⚠️ `stock` / `dernier_mouvement` ne sont **jamais écrits par le web** ; lot = `MAX+1`
  numérique **en JS** ; `controle_titrage` en INSERT positionnel dans l'ordre runtime
  `IDcontrole_titrage, titrage, nb_fil, nb_brin, IDstock_fil, IDunite_titrage, date`.
- ⚠️ **Freinte = `stock_initial − Σ(pièces × pourcentage/100) − Σ fil_incorpore.poids`** :
  la pondération est porteuse et **le fil incorporé est de la consommation, pas de la
  freinte** (décision 2026-08-26, `check-freinte-incorpore-trm.ts`), affiché sur sa propre
  ligne. Seuils : freinte ≤ 10 % vert ; 2nd choix 0 / ≤ 5 % / rouge.
- ⚠️ **Windows ODBC** : tout SELECT nommant une colonne memo-binaire (`certif_bio`,
  `certif_recyclé`) ou `SELECT *` sur `stock_fil` / `client` rend **zéro ligne**. `controlé`
  est un drapeau mort.
- ⚠️ `pnpm dev` d'`apps/web` **force `VITE_API_URL=:8080`** via cross-env : pour une API de
  worktree, `VITE_API_URL=http://localhost:808N/api pnpm exec vite --port 5175`.

### Production › Prime (`/production/prime`) — port of `FI_Prime.wdw`

Lecture seule, `ProductionPrime.tsx`, API `routes/prime-trm.ts`. Spec = le WLanguage en
commentaires de `GWDFFEN_Prime.java`. Semestres 15/06 – 15/12 ; sommes sur
`stock_ecru.date_saisie` scopées `IDordre_fabrication > 0` (pas d'`IDsociete`).
PDF `PrimePdf.tsx` (`companyTrm`). **Dossier : `claude_doc/production-prime.md`.**

- ⚠️ **Les taux sont datés** (`lib/bareme-prime-trm.ts`, `BAREMES_PRIME`) : +0,055 / −0,40
  dès S2 2026, +0,05 / −0,20 avant ; une révision = ligne datée sur une frontière de
  semestre, jamais une édition en place. Affichage à trois décimales quand il en porte.
- ⚠️ **Les régleurs participent** (pas de filtre `regleur`, ni `archivé`) ; prorata borné à
  min(aujourd'hui, fin, sortie) — les partages historiques ne matchent plus le versé.
- Semaine = la semaine courante, rendue seulement sur le semestre courant ; déclassements
  = une ligne par rouleau 2nd choix, même population que la tuile. `taille_cm` n'est **pas**
  des centimètres. Comparaison au semestre précédent **entier** (décision 2026-08-24).
  Tuile « Retour client » morte à 0.

### Rapports › Finance (`/rapports/finance`) — ETM's screen, TRM's partition

`<RapportFinance basePath="/rapports-trm/finance" />` importé d'`@etm/pages` — `basePath`
est la seule différence. API déjà là : `createFinanceRouter(FINANCE_SCOPE_TRM)` sur
`/api/rapports-trm`. Droits `view_rapport_finance` (+ `edit_compte_description`) ; sans la
clé le menu Rapports disparaît. **Dossier : `claude_doc/rapports-finance.md`.**

- Règle : montant(compte, année) = `debit − credit` du dernier upload de l'année civile ;
  classe 7 exclue. ⚠️ `releve_compta` n'a pas d'`id_societe` : toute route `:id` sur la
  fabrique vérifie l'appartenance du compte.

### Atelier planning data model (legacy, shared HFSQL)

- `planning_bonnetier` — `IDplanning_bonnetier`, `date_debut`/`date_fin` (DATETIME, one row per bonnetier per worked day), `IDbonnetier`. No équipe column: the shift (Matin/Après-Midi/Nuit) is derived from the start hour. Overnight (Nuit) shifts end on the next day.
- `bonnetier` — accented columns `prénom`/`archivé` (HFSQL accent rules apply). Grid rows = `archivé=0 AND regleur=0`; regleurs are excluded (roles in `role_employe`: apprenti/bonnetier/visiteur/regleur).
- `desiderata` — `DATE` (reserved word → returns uppercased; 8-char YYYYMMDD), `description`, `IDbonnetier`, `justifie`, `declare`. Writes use positional INSERT (max+1 PK) to avoid naming the reserved column. ⚠️ **Since 2026-12-08 a desiderata carries its absence, `debut` / `fin` (PG timestamps, migration `0105`), both required on create**; `date` = its first day, old rows have no period; "En cours" = up to its last day. Read by Tricobot and the Bilan bonnetiers (a covered day is not judged on punctuality). Dossier `claude_doc/atelier-planning.md`.
- ⚠️ **Le numéro de semaine = la semaine ISO du LUNDI de la grille** (`lib/semaine-iso.ts`, testé), le même que le PDF de l'API. La grille commence le dimanche : ancrer la semaine 1 sur la semaine dimanche-samedi du 4 janvier décale toute l'année quand le 4 janvier tombe un dimanche (2026 — LIVA #1166/#1167). Ne pas recalculer à la main dans un écran.

## Ticket widget (LIVA issue tracker) — feature version 1.3.0

Widget `components/tickets/` (miroir verbatim d'ETM — améliorer là-bas et recopier, seul
delta `useTickets.ts` → `/api/tickets-trm`), proxy = fabrique `routes/tickets.ts` montée
`/api/tickets-trm`, scopée par `ISSUE_TRACKER_PRODUCT_SLUG_TRM=trm-erp` (**exigence d'env
en prod**). Spec : skill `issue_tracker_integration`. **Dossier : `claude_doc/tickets.md`.**

- Jamais pointer le widget sur `/api/tickets` : le slug par montage sépare les « Mes tickets ».
- **Un compte sans email envoie quand même** (v1.3.0) : adresse synthétique
  `utilisateur-<id>@mps.malterre.invalid`, suivi email forcé à faux ; le poste de visitage
  accole le nom de la visiteuse (`reporterHint.ts`). ⚠️ Associer un email plus tard change
  l'identité tracker ; ne jamais mettre l'adresse d'une vraie personne sur le compte-poste.
- Suivi par email (v1.2.0) : `PATCH /:id/follow`, drapeau côté tracker ; ⚠️ le tracker doit
  porter la migration `follow_up` avant le web TRM.

## Shared screens (live cross-repo link with ETM)

Some screens are pixel-identical in both apps and hit the same non-partitioned data (e.g. Tombé Métier → Références over `/references-ecru`). Those are **not copied** — TRM imports the ETM source file directly, so editing the one file updates both apps:

- **Import**: `import { TombeMetierReferences } from '@etm/pages/TombeMetierReferences'` in `router.tsx`. The `@etm` alias points at `../../../ETM/apps/web/src` (vite.config.ts + tsconfig paths) — the two repos **must stay sibling directories** under `C:\dev\etsmalterre\` (worktrees like `TRM-ref-tm` are siblings too, so they work).
- **`@/` imports inside a shared screen resolve to THIS app's src** — the screen uses TRM's local copies of components/lib/hooks. Keep those copies in sync with ETM (the only intended deltas are in `lib/api.ts`: the `API_URL` dev fallback and `err.body` on failed calls; anything else is drift — `popover-select.tsx` sat one bug fix behind ETM for a month and that was ticket #1160). Verbatim mirrors of ETM files, copied when a screen needed them — improve them **in ETM** and re-copy, never fork: `components/email/SendEmailDialog.tsx`, `components/ui/signature-preview.tsx`, `lib/email.ts`, plus the `components/ui/*`, `lib/*` and `hooks/*` that predate them.
- **The source of truth lives in ETM** — improve the screen there (or from here via the alias path, it's the same file). Never fork a TRM copy of a shared screen.
- **A per-app difference is a PROP, never a fork.** Three precedents, in increasing strength: `RapportFinance basePath` (a string), `TombeMetierReferences obsOfEditor` (a whole **component** TRM injects, so the shared file never learns a TRM endpoint — see « Observations régleur »), and on the backend `createFinanceRouter(scope)`. Default the prop to the ETM behaviour and the other app is untouched. ⚠️ A shared screen's lookup over an `IDsociete`-partitioned table (e.g. `client`) is ETM's ledger by default — TRM passes its own path (`TombeMetierReferences clientsLookupPath`, LIVA #1201: the Client combo listed ETM clients).
- **Adding a new shared screen**: (1) import it via `@etm/pages/...` in `router.tsx`; (2) add its file path to the `content` array in `tailwind.config.js` (explicitly — no globs — or its Tailwind classes won't be generated); (3) check the data it touches is either non-partitioned or already TRM-scoped; (4) if it needs modules TRM doesn't have yet, copy those from ETM first.
- **Guardrails already in vite.config.ts** — `server.fs.allow` (serves out-of-root files in dev) and `resolve.dedupe` (prevents a second React copy from ETM's node_modules, which would crash hooks). Don't remove either.
- Consequence: TRM builds require the ETM checkout to be present at the sibling path.
- **Changing a shared file from a paired worktree.** The alias targets the ETM *main* checkout, so an edit made in an NG worktree (`ETM-<feature>`) is invisible here until it lands on ETM master. For the dev loop, repoint the alias per worktree — gitignored, never committed: `apps/web/.env.local` with `ETM_WEB_SRC=../../../ETM-<feature>/apps/web/src` (read by `vite.config.ts` via `loadEnv`; restart the dev server) and `apps/web/tsconfig.local.json` extending `tsconfig.json` with the same `@etm/*` path, checked with `tsc --noEmit -p tsconfig.local.json`. The committed `tsconfig.json` / `pnpm build` keep pointing at ETM master, so the TRM branch only builds cleanly once the NG branch has landed — which is the landing order anyway.

## Tableau de bord — the ETM widget grid, shared verbatim

The screen is ETM's (`import { Dashboard } from '@etm/pages/Dashboard'`): same react-grid-layout grid, same edit mode (header "Personnaliser" slot, drag/resize, hidden-widget tray, several named dashboards as header tabs — ETM's `CLAUDE.md` § Navigation documents the mechanics). What makes it TRM's:

- **`src/components/dashboard/registry.tsx` is TRM-local** and is the whole catalog: `WIDGET_REGISTRY` (TRM widgets only) plus **`DASHBOARD_APP = 'trm'`**. The shared shell reaches it because ETM's `Dashboard.tsx` and `useDashboardLayout.ts` import the registry and types through `@/components/dashboard/…` (never `./…`), which resolves to *this* app's `src`. The other files in that folder (`types.ts`, `WidgetFrame.tsx`, `DashboardContextMenu.tsx`, `useDashboardLayout.ts`) are one-line `export * from '@etm/…'` shims — keep them shims. `WidgetDef` lives in ETM's `types.ts`, not its registry, precisely so TRM can type its registry without dragging ETM's widgets into the type-check.
- **Layouts are stored per app.** The hook calls `GET/PUT /api/user-profiles/me/dashboard?app=trm`; the store keeps `dashboards_trm` next to ETM's `dashboards` for the same `IDutilisateur` (`ETM/apps/api/src/lib/user-profiles.ts`). No `?app=` means ETM — every pre-existing client.
- **Widget permissions are TRM keys** (`ETM/apps/api/src/lib/permission-keys-trm.ts`, category « Tableau de bord », one `dashboard_*` key per widget, granted from Paramètres › Utilisateurs). The TRM `PermissionsContext` reads `/permissions-trm/me`; admins see every widget.
- **Plumbing TRM had to grow for the shell**: `contexts/HeaderActionsContext.tsx` (verbatim ETM mirror; `AppShell` wraps in its provider, `Header` owns the slot div and swaps the dashboard submenu for `useDashboardTabs()`), the `.dashboard-grid` block at the end of `index.css` (verbatim), `react-grid-layout` in `package.json` + `resolve.dedupe`, the `process.env.DRAGGABLE_DEBUG` define in `vite.config.ts`, `DASHBOARD_ROUTE_PREFIX` in `navigation.ts`, and the three ETM files in `tailwind.config.js` `content`.
- **Adding a widget** = one registry entry + its component in `src/components/dashboard/` + a key in `permission-keys-trm.ts` + an endpoint in `ETM/apps/api/src/routes/dashboard-trm.ts` (`/api/dashboard-trm`, one router for every TRM widget, gated with `trmUserHasPermission`). `dashboard-trm.ts` is for widgets with **no ETM equivalent**; a widget that mirrors an ETM one over a partitioned table gets a scoped router factory instead — see the finance widgets below.

### Widgets TRM — finance · « Poids des pièces » · « Pièces à visiter » · « Rapport de production » · « Utilisation fil »

**Dossier complet : `claude_doc/dashboard-widgets.md`.**

- **« Rapport de production »** (`FI_Rapport_de_production_période`, LIVA #1132) : Σ
  `stock_ecru.poids` sur `date_saisie` entre deux date-heures — presets d'équipe (5–13–21),
  jour, semaine, mois, ou bornes libres — avec la répartition par métier / référence et le
  2nd choix ; `GET /dashboard-trm/rapport-production`, calcul pur `lib/rapport-production-trm.ts`.
  ⚠️ `IDordre_fabrication > 0` (même écart que Prime), pas d'`IDsociete`. Droit
  `dashboard_rapport_production`, fermé par défaut.
- **« Utilisation fil »** : copie **verbatim** du widget ETM sur **le même endpoint**
  (`/references-fil/:id/utilisation`, catalogue commun, clés React Query sans préfixe).
  Droit `dashboard_utilisation_fil`. « Fils en attente de réception » **n'est pas porté**
  (commandes fournisseur de fil = ETM).

- **Widgets financiers** (Charges · CA · Analyse · Évolution du CA) : miroirs verbatim des
  composants ETM sur `createFinanceRouter(FINANCE_SCOPE_TRM)` → `/api/rapports-trm`, clés
  `dashboard_charges` / `dashboard_ca` / `dashboard_finance` / `dashboard_evolution_ca`,
  React Query keys préfixées `trm-`. ⚠️ `/finance` est un any-of gate (`dashboard_charges`
  **et** `view_rapport_finance` dans `financeKeys`). Le donut CA garde chaque client (98 %
  du CA à Ets Malterre). La carte Charges compare au prorata de l'année écoulée depuis le
  2026-08-26. Pas de BFR possible (aucun compte < 600000). Sonde `probe-finance-trm.ts`.
- **« Poids des pièces »** (`FI_Mauvais_Compteur`) : unité = le rouleau `stock_ecru` ;
  valide ⇔ `poids_piece ≤ poids ≤ poids_piece + 0,7` ou `poids ≤ 0,65 × poids_piece`, sur
  les doubles bruts ; OF `est_actif = 1` avec ≥ 1 rouleau ; rouge `< 0,6`, orange `< 0,8`.
  Le SQL vient du **cache de compilation WinDev** (`MPS.cpl/<user>/00000000/*.wcw`) — la
  piste pour tout futur port TRM.
- **« Pièces à visiter »** (`FI_PiecesAVisiter`) : pièces finies sans rouleau dans les 24 h ;
  **rouge ≥ 3 h, orange ≥ 2 h**, calculé dans le navigateur à la minute (testé) ; lecture
  seule. ⚠️ L'équipe se dérive de l'heure **parsée**, jamais du `SUBSTR` legacy. Lecteur
  partagé avec le poste : `awaitingPieces()` dans `lib/production-trm.ts` — améliorer, ne
  pas forker. Dérogation dev `PIECES_A_VISITER_WINDOW_HOURS`.

## Design system rule

**Before building or modifying any user-facing screen, component, button, tab, card, dialog, or interaction pattern, you MUST invoke the `mps_designer` skill (`Skill(skill: "mps_designer")`).** Not optional — same rule as ETM. The skill is a pointer, so its first instruction is to `Read` ETM's canonical file — do that before writing code, not after.

**Before inventing a pattern, grep the ETM gold-standard reference screens** (`C:\dev\etsmalterre\ETM\apps\web\src\pages\`): `Entreprises.tsx`, `FilsGestion.tsx`, `FilsStock.tsx`, `FilsCommandes.tsx`, `EtudesColoris.tsx`. Reuse the exact same icons, strings and dialog structures.

Key invariants (full detail in the skill):
- Panel backgrounds `bg-zinc-100/80` (list/sidebar) / `bg-zinc-200/50` (header/footer) / `bg-white` (cards); `scrollbar-transparent` on scrollable panels. **Never hardcode hex values.**
- OS system font stack only — **no web fonts** (`@import`/`<link>`/`@font-face` are banned in `index.css`).
- "Modifier" CTA is always `<Button variant="gold">`.
- 3-panel `MasterDetailLayout` for master-detail screens; table-centric pattern (§27) for row-list screens; unsaved-changes guard (§28) on every edit-mode screen.
- Native `<select>` is banned — use `PopoverSelect` / `SearchableCombobox`.

## React / frontend rules (inherited from ETM)

- **Hooks before early returns** — violating crashes production builds (React error #310).
- **Shared `apiFetch`** (`src/lib/api.ts`) for every API call — sets `credentials: 'include'` for cookie auth. Never duplicate per page.
- **SW denylist for `/api/`** in `vite.config.ts` — never remove.
- **Never revert web build to `tsc -b`** — emitted `.js` in `src/` shadows `.tsx` sources in Vite. Build is `tsc --noEmit && vite build`.
- HFSQL booleans are `0`/`1` — always `!!value &&` in JSX to avoid rendering `0`.
- ⚠️ **Le double rendu `hidden md:flex` / `md:hidden` des écrans §27 se paie sur les
  LONGUES listes.** Le patron table-centric rend chaque ligne **deux fois** — une table
  desktop et une carte mobile — et en cache une en CSS : gratuit sur 30 lignes, cher sur
  une vraie liste. Tombé Métier › Stock porte ~1 000 pièces, donc le navigateur
  construisait, stylait et disposait ~2 000 sous-arbres de ligne (~40 000 éléments) pour
  en montrer 1 000. Les deux branches se gardent donc aussi sur **`useIsDesktop()`**
  (`hooks/useIsDesktop.ts`, `matchMedia` au breakpoint `md`, valeur initiale lue
  **synchroniquement** — un défaut posé en `useEffect` monterait la mauvaise branche une
  fois et paierait le coût quand même). Les classes Tailwind restent : elles portent la
  mise en page, le hook porte le montage. **C'est un patron, pas un correctif local** —
  tout écran §27 dont la liste peut atteindre les centaines de lignes le veut, dans les
  deux applications (les écrans §27 d'ETM ont exactement le même piège, non traité à ce
  jour). Ne pas le poser à l'aveugle sur les listes courtes : le hook coûte un rendu de
  plus au franchissement du breakpoint.
- **`accent` IS the gold, so a ghost/outline button that forces `hover:text-accent` goes gold
  on gold** — `variant="ghost"` hovers `bg-accent` (solid gold) + `text-accent-foreground`,
  and the override keeps the text gold: the label vanishes (LIVA #1180, « Non expédiées »).
  Pair it with `hover:bg-accent/10` (the design system's « + Nouveau » footer pattern). ETM
  still has two (`TariffsSection.tsx`, the délai clock in `SousTraitantsCommandes.tsx`).
- **`<Badge className="badge-warning">` renders navy, not amber.** The `.badge-*` helpers live in `@layer components` while the Badge's own `bg-primary` is a plain utility, and utilities beat components — the helper silently loses. For a coloured badge, pass `variant="outline"` plus explicit utilities (`bg-amber-500/15 text-amber-800 border-amber-500/30`). Applies to ETM's copy of `badge.tsx` too.

## Versioning

Mirrors ETM exactly (`ETM/CLAUDE.md` §Versioning) — same mechanism, **separate version
numbers**: the two apps ship independently, so TRM started its own count at **0.0.1** on
2026-08-26 (ETM was at 0.2.4). Do not try to keep them in step.

- **Single source of truth**: `version` in the **root** `package.json`. The web build
  injects it as `__APP_VERSION__` (`define` in `apps/web/vite.config.ts`, declared in
  `apps/web/src/vite-env.d.ts`) and the header profile menu displays it under the
  « Actualiser l'application » button.
  - ⚠️ **`vite-env.d.ts` était `.gitignore`-é et jamais commité** jusqu'au 2026-08-27 :
    la règle `apps/web/src/**/*.d.ts` (qui existe pour empêcher un `tsc -b` d'éclipser les
    sources) l'avalait. Le fichier n'existait donc que dans le checkout principal, où il
    avait été créé à la main — et **tout worktree neuf échouait au build** sur
    `TS2304: Cannot find name '__APP_VERSION__'`, alors que `/trm_deploy` depuis le
    principal passait. Corrigé en reprenant la négation qu'ETM avait déjà
    (`!apps/web/src/vite-env.d.ts`) et en commitant le fichier. Ne pas ré-ignorer.
- Unlike ETM there is **no `vitest.config.ts`** here — vitest reads `vite.config.ts`, so
  the one `define` covers the test run too. If a vitest config is ever added, the define
  must be duplicated into it or every test touching the Header fails on an undefined global.
- The per-package `apps/*/package.json` versions are displayed **nowhere** — leave them
  alone, don't keep them in sync.
- To release: bump the root version, commit `chore(release): X.Y.Z`, then `/trm_deploy`.
  The skill takes an optional version argument (`/trm_deploy v0.0.2`) that does this for you.
- **« Actualiser l'application »** (`lib/sw-refresh.ts`, a verbatim mirror of ETM's — improve
  it in ETM and re-copy) waits for the new service worker to *take over* before reloading.
  A plain `registration.update()` + reload races the install and re-serves the old build —
  that was ETM's « click twice to get the new version » bug. This matters more here than in
  ETM: the bonnetiers' shop-floor devices run the installed PWA and rarely get closed.

## Conventions

- ⚠️ **Landing a worktree**: `/feature-complete` runs when Vincent types it, or when he asks for a deploy that needs a worktree a Claude session created for that work: the deploying session lands it first (skill § « When it runs », 2026-12-08). Never otherwise: « fix it on prod » with no deploy asked is not it, nor a worktree carrying other work.
- **Code**: English. **UI**: French. **Comments**: English.
- **"check last screenshot"** → read the latest file in `%USERPROFILE%\Pictures\Screenshots`.
- Git remote: `github.com/etsmalterre/TRM` (etsmalterre account).

## Quick Start

```bash
pnpm install
pnpm dev          # web on http://localhost:5175

# The MPS API must be running (dev port 8080):
#   cd C:\dev\etsmalterre\ETM && pnpm dev
```

## Business Domain (Quick Reference)

Same glossary as ETM (`C:\dev\etsmalterre\ETM\claude_doc\business_glossary.md`).

| French | English |
|--------|---------|
| Tricotage | Knitting |
| Métier | Knitting machine |
| OF (Ordre de fabrication) | Production order |
| Tombé métier | Greige fabric off the machine |
| Visitage | Piece inspection |
| Bonnetier | Knitter (machine operator) |
| Fonture | Needle bed |
| Jauge | Gauge |
