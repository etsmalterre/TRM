# Production › Bilan bonnetiers

> Construit le 2026-12-08 (worktrees appairés `target-bonnetier` : ETM pour l'API, TRM pour
> l'écran). Demande de Vincent : « des mesures, pas des reproches ». Comparer les bonnetiers
> entre eux avant de fixer des objectifs, puis imprimer le bilan de chacun, en pourcentage
> face à l'objectif, pour l'entretien individuel.

## Où vit le code

| Morceau | Fichier |
|---|---|
| Règles pures + tests | `ETM/apps/api/src/lib/bilan-bonnetiers-trm.ts` (+ `.test.ts`) |
| Lectures (PG natif + `analyserJours()`) | `ETM/apps/api/src/lib/bilan-bonnetiers-trm-charge.ts` |
| Routes `/api/bilan-bonnetiers-trm` | `ETM/apps/api/src/routes/bilan-bonnetiers-trm.ts` |
| PDF (une page par bonnetier) | `ETM/apps/api/src/lib/pdf/BilanBonnetierPdf.tsx` |
| Migration `0104_bilan_bonnetiers_trm` | `ETM/apps/api/src/lib/mps-schema.ts` |
| Contrôle (dev) | `ETM/apps/api/src/scripts/check-bilan-bonnetiers-trm.ts` |
| Écran | `TRM/apps/web/src/pages/ProductionBilanBonnetiers.tsx` |
| Données, périodes (+ tests) | `TRM/apps/web/src/components/bilan-bonnetiers/donnees.ts` |
| Bonnetiers suivis | `TRM/apps/web/src/components/bilan-bonnetiers/ReglagesDialog.tsx` |
| Graphiques | `TRM/apps/web/src/components/bilan-bonnetiers/graphiques.tsx` — **miroir verbatim** de `admin-malterre/apps/web/src/components/charge-ops/graphiques.tsx` |

## Décisions de Vincent (2026-12-08)

- **Exclus** : les régleurs (`bonnetier.regleur = 1`, toujours) et **Olivier Petit (19), magasinier**.
  Olivier est la première ligne de `trm_bilan_exclu`, posée par la migration ; la liste se change
  dans le dialogue « Bonnetiers suivis ». Une tâche d'un exclu ne compte pour personne.
- **Accès : Vincent seul.** Clé TRM `view_bilan_bonnetiers` (catégorie Production, fermée par défaut,
  jamais seedée) sur **toutes** les routes, lectures comprises ; l'entrée de menu est cachée sans elle.
  ⚠️ Un admin passe toujours (`trmUserHasPermission`) : « Vincent seul » vaut tant qu'il est le seul
  admin membre de TRM.
- **Retirés** : les redémarrages de métier (l'automate n'enregistre pas qui relance) et le TRS par
  bonnetier (jugé non pertinent).
- **Forme** : un écran dédié dans Production, pas des widgets du Tableau de bord (période commune,
  vue d'un bonnetier, objectifs, impression). Mise en page = « Charge opérationnelle » de la Console.

## Les indicateurs (tous en %)

- **Part prise** (fins de pièce, nettoyages, défauts notés au métier, pièces visitées / pesées) :
  les horaires sont **décalés** (5–12, 9–16, 13–20 mesurés sur la prod), jamais des binômes fixes ;
  une tâche faite quand *n* bonnetiers suivis sont pointés (pauses déduites) en « doit » 1/*n* à
  chacun. Part = fait / dû × 100 ; **100 = sa part**, au-delà = il en a pris plus. Une tâche de
  quelqu'un qui n'était pas pointé n'est due que par lui.
- **Part du travail** : la même chose pondérée (`POIDS_MIN`) : fin de pièce 5 et nettoyage 3
  (forfaits du TRS), visite 5 et défaut 1 (estimations). ⚠️ **Jamais affichée en heures** (Vincent
  2026-12-08) : ces « heures » sont des forfaits × comptes, pas du temps passé, et se liraient comme
  un temps de travail mesuré. L'écran et le PDF montrent le % global et les quatre parts par tâche ;
  le camembert compte des tâches.
- **Pauses** (refait le 2026-12-08, Vincent) : tous tournent autour de 19-21 min, l'ancien « 20 ± 5 min »
  donnait 99 % à chacun et cachait qui fait 21 min tous les jours. On mesure donc **la minute** :
  l'indicateur (celui de l'objectif) = **jours à 20 min ou moins**, et l'onglet Pauses classe la **pause
  moyenne au dixième** (jauge 15-25 min, trait à 20), courbe en minutes (`MoisBilan.bonnetiers[].pauseMin`,
  ligne à 20), et la carte « Ses pauses, jour par jour » répartit ses jours en < 18 / 18-20 / 21-22 / > 22.
  Colonne **« Solde »** (table Pointeuse, « En chiffres ») = Σ (pause − 20), **signé** (+ = plus de pause
  que prévu) : une pause courte compense une longue (Vincent 2026-12-08 ; l'ancien « Au-delà » ne faisait
  qu'additionner les dépassements).
  ⚠️ **Seul le bouton Pause compte** (`LigneRapport.pauseBoutonMin`) : l'écart entre deux lignes, que le
  rapport du matin compte comme pause pour un salarié en équipe, est une **sortie** (arrangement : 2 h 15
  le 12/11 pour Daunovan) ou une erreur que Laetitia corrige — jamais une pause ici, et un jour à sortie
  sans pause pointée est **ignoré**. Un jour sans aucune pause pointée sort des chiffres, compté à part
  (« sans pause pointée » : ni le rapport du matin ni le logiciel de pointage ne le signalent).
  ⚠️ **Pas de fenêtre 15-25 min** (proposée, écartée le 2026-12-08) : sur 398 jours, la plus longue pause au
  bouton fait 28 min — la dérive à voir — et les 8-13 min sont de vraies pauses ; 45 min reste un simple
  garde-fou (`PAUSE_ABERRANTE_MIN`, jamais atteint au bouton). Lecture du 2026-12-08 (semestre) :
  Daunovan 20,3 min et 36 % des jours au-delà, les autres 18,8 à 19,7.
- **Jours à l'heure** : arrivée
  ≤ planning + 5 min et départ ≥ fin − 5 min (constantes importées du rapport du matin, « plus de 5 minutes » des deux côtés depuis le 2026-12-08), seulement les jours au planning ; ⚠️ un jour à plus
  de **60 min** du planning n'est pas jugé (« hors planning ») : sur la prod ce sont des échanges
  d'équipe que le planning n'a jamais reçus (70 à 111 min de « retard » moyen sinon). Les jours
  viennent d'**`analyserJours()`**, le lecteur du rapport de pointage du matin : jamais une copie.
- **Horaires de journée dans « À l'heure »** (Vincent 2026-12-08) : Nicolas, Mickaël et Olivier (les
  `HORAIRES_FIXES` du rapport du matin) sont classés avec les bonnetiers **dans cet onglet seulement**,
  jugés contre leur horaire avec la même règle des 5 min (`ReponseBilan.journee`, `MoisBilan.journee` ;
  web `avecJournee()`). Une demi-journée (parti avant la reprise, arrivé après midi) n'est pas jugée. Pas de pauses (ils
  ont le repas, contrôlé par le rapport du matin). **Ils se sélectionnent aussi** (Vincent 2026-12-08, le
  soir) : en fin de liste du sélecteur et en cliquant leur ligne de « À l'heure », leur fiche
  (`VueJournee`) ne montre **que les jours à l'heure** et leur courbe mois par mois, sans sélecteur
  d'indicateur ; « Imprimer son bilan » sort la même chose (`FicheJournee` du PDF, `b=<id>` accepte un id
  de `bilan.journee`). « Imprimer les bilans » (tous) reste les bonnetiers seuls. ⚠️ Mickaël sort à 40 % sur 12 mois (9 h 06-9 h 09, 17 h 48-17 h 53) : vérifier
  son horaire réel avant d'en parler — un arrangement se corrige dans `HORAIRES_FIXES`, pas ici.
- **Pas d'indicateur « pièces laissées »** (retiré par Vincent le 2026-12-08 après trois versions : départs
  sans pièce laissée, pièces par poste, part des postes à 5 pièces ou plus). Il recoupait la pointeuse et
  les pièces (binôme qui part ensemble, départs décalés : flou) et classait les bonnetiers exactement comme
  l'onglet **Visites**, qui est un fait saisi par le bonnetier : on garde la cause, pas l'effet. S'il faut
  un jour répondre à une plainte précise, ce serait une **liste des postes chargés** (date, équipe, pièces),
  pas un pourcentage. La table `piece_production` n'est plus lue par le bilan.
- **Plus aucun objectif à saisir** (Vincent 2026-12-08) : chaque mesure se lit contre **sa règle** —
  100 % = sa part (tâches), **20 min** (pause), 100 % des jours à l'heure (5 min à l'arrivée comme au
  départ). Le bouton « Objectifs » est devenu **« Bonnetiers suivis »** (le dialogue ne garde que les
  exclusions). `AVEC_OBJECTIF` est vide ; `trm_bilan_objectif` et `objectifsAu` restent (jamais lus), la
  route `PUT /reglages` n'accepte plus que `exclus`. Ne pas réintroduire d'objectif réglable : la règle
  est l'objectif.

## L'écran

Barre collante : vue (tous / un bonnetier), période (semestre de la Prime 15/06 → 14/12 par défaut,
préréglages ou deux dates), « Bonnetiers suivis », « Imprimer ». Ligne de section : sélecteur d'indicateur
que toutes les cartes suivent (`?ind=`). Tout est dans l'URL (`b`, `p`, `du`, `au`, `ind`).

- **Tous** : classement avec jauge (100 % en trait gris ; sous chaque ligne les
  comptes « fait pour dues » et, pour « Travail », la part par tâche) · courbes mois par mois (clic
  sur un mois = la période) · table Pointeuse **sur les onglets Pointeuse seulement** (retirée des onglets
  Production le 2026-12-08, Vincent : le classement y prend toute la largeur). Sur À l'heure, une carte de
  barres brutes (retards) s'ajoute ; sur Pauses, la carte « Ses pauses, jour par jour ».
  Le sélecteur est en deux groupes, **Production** (Travail + tâches) et **Pointeuse** (Pauses, À l'heure). Un clic sur un bonnetier ouvre sa vue.
  ⚠️ **Pas de camembert « qui a fait » sur les onglets de tâches** (retiré par Vincent le
  2026-12-08) : un compte brut suit la présence, pas l'effort, et son « 27 % du total » se lisait
  contre le « 107 % de sa part » du classement. Ne pas le remettre.
- **Un bonnetier** (refait le 2026-12-08, Vincent) : à gauche « Le bilan de X » en **deux sections,
  Production et Pointeuse**, chaque mesure contre sa règle (écart en points, ou en minutes pour la pause
  moyenne, jauge 15-25 min) ; à droite la **courbe de la ligne choisie**, avec la règle (100 % / 20 min)
  en trait gris. ⚠️ **Pas de moyenne des bonnetiers** : le bilan d'un bonnetier ne dépend pas des autres.
  Plus de carte « En chiffres » ni de courbe en bas. **Peu de texte, des cases** (même jour, deuxième essai — le
  rail en retrait a été jugé « moche ») : la Part du travail est une grande case, **une seule encre grise** (ardoise `#71717A`, le gris presque noir essayé avant pesait plus que le chiffre)
  (`COULEUR_TRAVAIL` ; la barre empilée des quatre couleurs essayée le même jour ne se lisait pas), trait
  foncé à 100 % qui dépasse ; dessous, quatre petites cases **chacune sa couleur** (`COULEUR_TACHE` : vert,
  violet, rose, brun — jamais bleu, rouge ni ambre), pastille, %, barre fine. ⚠️ **Le bleu est réservé à la
  Pointeuse** (`COULEUR_POINTEUSE`) : bleu = une affaire d'horaire, jamais de production. Pointeuse = deux
  cases. Clic sur une case = sa courbe à droite (dans la couleur de la tâche) ; le détail est en info-bulle.
  Sous le nom, les jours pointés seulement (plus les heures de présence). Le PDF suit (sections, colonne « Règle », sans
  « Équipe » ni « En chiffres »). La comparaison entre bonnetiers reste la vue « Tous ».
- **Absence prévue = jour non jugé à l'heure** (Vincent 2026-12-08) : un jour dont le planning
  chevauche l'absence d'un desiderata (`desiderata.debut` / `fin`, voir `atelier-planning.md`) n'est pas
  jugé (`JourPointe.absencePrevue`, compté dans `ponctualite.absencesPrevues`). Les desiderata d'avant
  n'ont pas d'heures : ils ne neutralisent rien. ⚠️ **Ne jamais compter les desiderata dans le bilan**
  (avis donné le même jour : santé, enfants, vie de famille n'ont rien à faire dans un entretien).
  ⚠️ Paramètres de date en natif : `${x}::text::timestamp`, jamais `${x}::timestamp` (décalage d'une
  heure, postgres.js) ; `planning-prod-trm-charge.ts` a encore la forme fautive, non corrigé ici.
- **Mois courts grisés** (Vincent 2026-12-08, août = 6 jours travaillés contre 17-22) : un mois où
  l'atelier a tourné moins de `JOURS_MOIS_COURT` = 10 jours (jours où un bonnetier suivi a pointé,
  `MoisBilan.joursAtelier` / `court`) garde ses chiffres mais porte une **bande grise** sur les courbes et
  « Mois court : N jours travaillés, à lire avec prudence » dans l'info-bulle (`Axe.notes`, miroir admin).
  Règle par seuil, jamais « août » en dur : le mois en cours et une longue fermeture se grisent seuls.
- **Aucun rouge, aucun ambre** (règle Malterre des couleurs) : rien ici n'est une action due.
- **PDF** : sous le titre, une **note de lecture** (Vincent 2026-12-08) : une tendance, pas une mesure exacte ;
  quatre tâches seulement, le reste du travail (garnir, nettoyer l'atelier) supposé partagé ; quelques points ne
  disent rien ; côté pointeuse, jour sur d'autres horaires que le planning (échange d'équipe) ou absence déclarée non jugé. `GET /pdf?du&au[&b=id]`, cadre Malterre (`companyTrm`), chaque bonnetier sur une nouvelle
  feuille (tous si `b` absent). Refait le 2026-12-08 (Vincent) en deux parties : **« Le bilan de X »** = la
  carte de l'écran sur papier (Part du travail en grande case grise, quatre tâches en couleur, Pointeuse en
  bleu ; **le chiffre et sa barre seuls** : ni écart, ni compte, ni sous-titre, retirés par Vincent le même
  jour) ; puis **« Évolution mois par mois »** dans la même hiérarchie : Production = Part du travail sur
  toute la largeur, puis les quatre tâches deux par deux ; Pointeuse = pause et à l'heure côte à côte. Règle
  en pointillés, mois courts grisés et nommés sous la grille. Le tableau mois par mois est retiré. ⚠️ Les
  couleurs sont recopiées de l'écran (`COULEUR_*`) : les changer des deux côtés. Deux pages par bonnetier.

## Déploiement (à faire)

1. `/etm_deploy` (migration `0104` appliquée par `deploy-api`, route, clé).
2. `/trm_deploy`.
3. Rien à accorder si Vincent est admin ; sinon accorder `view_bilan_bonnetiers` à lui seul.
4. Vérifier sur la prod que la liste des suivis = Anaïs, Angélique, Daunovan, Marie.
5. Landé avec : la branche `feat/axe-pourcent` d'**admin-malterre** (worktree `admin-malterre-axe-pourcent`) porte le
   « % » sur l'axe des courbes, déjà recopié dans le miroir `graphiques.tsx` ; la lander aussi, sinon le
   prochain re-copie du miroir le perd.
