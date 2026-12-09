# Atelier › Planning (`/atelier/planning`) — grille des bonnetiers + Tricobot

Port de `FI_Planning_Atelier.wdw` / `FEN_Desiderata.wdw` : une ligne par bonnetier actif (régleurs
exclus), dimanche → samedi, un créneau par jour. Écran `pages/AtelierPlanning.tsx`, API
`ETM/apps/api/src/routes/planning-atelier.ts` (lectures et écriture partagées dans
`lib/planning-bonnetier.ts` depuis LIVA #1296). Modèle de données : `CLAUDE.md` § « Atelier planning
data model ».

## Comment l'atelier fait son planning (enquête LIVA #1296, 2026-10-21)

Lu sur `planning_bonnetier` de juin 2025 à octobre 2026, plus ce que Vincent a dit :

- **Binômes** : les deux membres d'un binôme font la même équipe toute la semaine ; **les équipes
  tournent chaque semaine** (matin ↔ après-midi) ; **les binômes sont recomposés toutes les 4
  semaines** (vérifié S35–S38 {Angélique, Daunovan}{Anaïs, Marie} → S39–S42 {Angélique, Anaïs}
  {Daunovan, Marie}). Avec une nuit, ordre matin → nuit → après-midi (dit par Vincent, pas
  lisible proprement dans les données).
- **Horaires** en 2 équipes (7 h) décalés d'une heure dans le binôme : 05–12 / 06–13 et 13–20 /
  14–21 ; en 3×8 : 05–13, 13–21, 21–05. Lundi → vendredi, la nuit saisie sur son jour de début.
- **Les nuits viennent par blocs** de 4 à 6 semaines (sept.–oct. 2025, févr., avr.–mai, juin
  2026) puis disparaissent : **décision humaine** (charge), comme le passage 7 h / 8 h.
- **Desiderata** : ~100 lignes depuis 2024, presque toutes des rendez-vous (médecin…) en texte libre
  avec l'heure ; rarement une demande d'équipe. **Depuis le 2026-12-08 (Vincent) un desiderata porte
  son absence, du jour + heure au jour + heure, obligatoires** (colonnes PG `desiderata.debut` / `fin`,
  migration `0105_desiderata_periode` ; `date` = le premier jour, pour les lecteurs qui ne connaissent que
  lui). Les anciens restent jour + texte (`debut` NULL). Lu par Tricobot (« absent du … au … » devant le
  texte, un desiderata compte pour chaque semaine qu'il touche) et par le Bilan bonnetiers (jour couvert
  non jugé à l'heure). « En cours » = jusqu'à son dernier jour. ⚠️ Écrit en natif (`mpsPg`) avec
  `${x}::text::timestamp` : `${x}::timestamp` avec une chaîne décale d'une heure (postgres.js la sérialise
  comme une date).
- Le planning se fait le mercredi pour la semaine d'après la suivante (Vincent).

## Tricobot « Faire le planning » (LIVA #1296)

Décision Vincent 2026-10-21 : **l'agent ne tourne jamais seul** (pas de minuterie du mercredi) —
Isa clique « Faire le planning » sur une semaine vide et tape ses consignes (nuit, 8 h, absent…).

- **Bouton** (barre d'outils, mascotte) : seulement sur une semaine **sans aucun créneau** sur une
  ligne de la grille, à partir de la semaine en cours, et si l'agent « Planning atelier » est en
  service (Agents IA). L'API refuse aussi une semaine non vide (409 `semaine_deja_planifiee`) :
  « Faire » ne remplace jamais un planning, c'est le rôle d'« Ajuster » ci-dessous.
- **« Ajuster le planning » (LIVA #1444, 2026-12-09)** : même bouton sur une semaine **déjà
  planifiée** qui a encore un jour après aujourd'hui, avec un **pourquoi obligatoire**
  (`POST /tricobot` `ajuster: true`). ⚠️ **Un ajustement est une PROPOSITION, rien n'est écrit**
  (décision Vincent) : run `statut 'simule'` + `resultat.proposition.etat 'en_attente'` (pas de
  nouveau statut : la console Agents IA d'admin-malterre liste les statuts en dur). La grille
  montre les cellules proposées (ancien barré, nouveau en pointillé) et le bandeau offre
  **Accepter** (écrit, réussite), **Modifier** (écrit, puis retouches à la main : « Valider le
  planning » demande pourquoi), **Demander autre chose** (pourquoi → échec de cette proposition +
  nouvelle proposition qui reçoit l'ancienne et la remarque) et **Refuser** (pourquoi → échec, rien
  écrit). Routes `/tricobot/:id/accepter|refuser|redemander`.
  Tricobot part de la semaine **telle qu'elle est** et ne change que ce qu'imposent le pourquoi,
  les arrêts RH et les desiderata. ⚠️ **Rien avant demain ne bouge** (`premierJourAjustable`,
  `fusionAjustement`) ; accepter **revérifie que la grille n'a pas bougé** depuis la proposition
  (409 `semaine_modifiee`) et n'écrit qu'à partir de demain au moment de l'acceptation. Garde-fou :
  un bonnetier changé **sans raison** (ni nommé, ni en arrêt, ni desiderata, ni coéquipier de l'un
  d'eux) renvoie la grille une fois, puis point d'attention (`changesSansRaison` ; un pourquoi qui
  ne nomme personne vaut pour tous). Le pourquoi d'un ajustement n'est jamais repris comme consigne
  pré-remplie de « Faire le planning ».
- **Conflits, repérés par le code (pas de modèle)** : `GET /tricobot` renvoie `conflits` — un
  bonnetier encore planifié, à partir de demain, un jour de son arrêt RH ou sur **toute** la durée
  d'une absence desiderata (un rendez-vous au milieu d'une équipe n'en est pas un). **Ligne rouge**
  (règle rouge = à faire maintenant) avec « Voir la proposition de Tricobot », qui lance la
  proposition sans pourquoi (la raison est le conflit). Tricobot ne tourne jamais tout seul
  (décision du 2026-10-21 maintenue, choix de Vincent du 2026-12-09).
- **Arrêts de travail RH (LIVA #1444)** : Tricobot lit les arrêts des fiches RH **reliées à un
  bonnetier** (`arretsDesBonnetiers`, dates seules, jamais la nature ni la note) dans les deux
  modes, et le code **retire** tout créneau tombé sur un jour d'arrêt (`retirerArrets`). RH
  injoignable = planning quand même + point d'attention. `GET /tricobot` renvoie `arrets` : le
  dialogue montre ce que Tricobot va voir. ⚠️ Un bonnetier sans fiche reliée n'a pas d'arrêt
  visible : Isa l'écrit dans sa consigne.
- **La grille écrit « Arrêt de travail »** dans la case vide d'un jour d'arrêt RH (2026-12-09,
  demande de Vincent ; `arrets[].IDbonnetier` de `GET /tricobot`). ⚠️ **Jamais « maladie »** ni
  une autre nature : le planning est vu (et imprimé) par tout l'atelier, la nature reste dans RH.
  Le clic sur la case ajoute toujours un créneau. **Le PDF imprimé l'écrit aussi** (`PlanningAtelierPdf` `rows[].arrets`,
  lu par `arretsDeLaSemaine` dans `buildPlanningPdfData`).
- **Consignes pré-remplies** avec celles de la fois précédente (ce qui reste vrai se reporte).
- **Bandeau** au-dessus de la grille tant que la semaine n'est pas validée : équipes (calculées sur
  les créneaux écrits, jamais sur la prose du modèle), explication, points d'attention, compteur
  de créneaux modifiés (recalculé à chaque modification de la grille), bouton « Valider le planning ».
- **Valider** : rien n'a bougé → réussite directe ; sinon dialogue « Former Tricobot » listant les
  changements (calculés par l'API, `regles.ts ecarts`) + pourquoi obligatoire → échec avec
  `corrections`. Une semaine jamais validée = réussite (`confianceParDefaut`). Revalider remplace.
- Garde : le **menu Atelier** (`trmUserHasMenu('/atelier')`) sur les trois routes `/tricobot`.

### Ce que le modèle reçoit, et ce que le code décide

`lib/agents/planning-atelier/` (repo ETM) : `agent.ts` (prompt, écriture, retour), `regles.ts`
(pur, testé). Le modèle **comptait mal** le roulement sur l'historique brut (essais du 2026-10-21 :
binômes non recomposés, même équipe deux semaines, nuit inventée) ; le code lui donne donc les
**faits** (`faitsDuRoulement`) : régime de la dernière semaine, binômes en cours et depuis combien
de semaines, recomposition due ou non, **binômes jamais formés / les moins récents**, cycles
précédents. Le modèle écrit un `raisonnement` avant la grille (gardé sur le run, jamais montré à
l'atelier).

- ⚠️ **Sans consigne, le régime ne change pas** : une proposition qui change les équipes ou la
  durée des journées (`regimeDe`, lu sur l'horaire *habituel* de chacun — un jour atypique ne
  compte pas) repart une fois au modèle avec la raison, puis reste avec un point d'attention.
- `validerReponse` écarte (et liste dans le run) : bonnetier inconnu, jour hors semaine, heure hors
  quart d'heure, durée hors 4–10 h, deux créneaux le même jour. Rien d'utilisable → rien d'écrit.
- Coût ~0,01 € et 5–13 s par semaine (Mistral Medium) ; sous le timeout nginx de 60 s.
- Agent au catalogue avec `declenchement: { type: 'ecran' }` : le minuteur l'ignore, « Lancer
  maintenant » n'existe pas pour lui (409 côté API), l'écran Agents IA a son dialogue de run.
