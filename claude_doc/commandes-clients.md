# Clients › Commandes — modèle de données, « Créer un OF », confirmation de commande

> Dossier de fonctionnalité, sorti de `CLAUDE.md` le 2026-09-02 (le fichier dépassait la limite de 150 k caractères). Contenu repris tel quel ; `CLAUDE.md` n'en garde que le résumé et les pièges majeurs. **Le mettre à jour ici**, pas dans `CLAUDE.md`.

## Commandes clients data model (legacy, shared HFSQL)

- Le registre TRM, c'est `commande_client` / `ligne_commande_client` **scopés `IDsociete = 2`** — les mêmes tables que l'écran ETM, autre partition. Une ligne TRM est `TYPE = 1` (écru, en Kg — le tombé métier des machines circulaires) **ou `TYPE = 4` (rectiligne, en pièces — les cols et bandes de la machine plate)**.
  - **Rectiligne (LIVA #1185, 2026-09-23)** : `IDreference` = `ref_rectiligne`, `IDcolori` = `coloris_rectiligne` — jamais l'écru, dont les ids se chevauchent (R006-38 s'affichait « LTP02 » quand l'API lisait le type 4 comme de l'écru). Les 175 lignes legacy sont toutes des miroirs de lignes sst type 4 ; le dialogue de ligne offre aussi Circulaire / Rectiligne sur une commande native (le `SEL_TypeRef` de `FEN_Gestion_d_une_référence_de_commande_client`), prix prérempli depuis la référence, pas de tarif suggéré (le modèle de coût est circulaire). **Le legacy ne suit rien après la commande** (0 OF, 0 pièce, 0 expédition sur 175 lignes) : pas d'OF (`/of-trm` : absente du picker, 409 sur composition et création) ni de pièce, les chemins « rouleaux » (Affectation, « Expédier ») répondent 409 `ligne_rectiligne` ; une ligne rectiligne ne bloque jamais le solde. **Depuis LIVA #1381 elle se LIVRE par quantité** — voir « Livrer des cols / bandes » plus bas : la carte porte « Livré » et sa jauge, le tiroir liste les livraisons. Une commande dont toutes les lignes sont rectilignes est « En production » (jamais « À lancer » : il n'y a rien à lancer). La liste sépare `total_kgs` / `total_pieces`. Libellés partout via `resolveTrmLineLabels` (`commandes-trm.ts`). Dossier ETM : `screen_notes.md` § 4 et § 7.
- ⚠️ **Une commande dont `IDcommande_ETM > 0` est un miroir d'une commande sous-traitant ETM, et elle est en LECTURE SEULE ici.** ETM pilote son entête et ses lignes et les redescend ; il n'y a **pas** de synchro retour, donc une écriture côté TRM diverge en silence. C'est le cas courant, pas le cas limite : 93 % du registre. L'écran masque Modifier / l'édition des lignes, et l'API refuse en 409 (`commande_miroir_etm`). Seules les commandes natives (`IDcommande_ETM = 0`) sont éditables.
  - **Sauf l'état, qui est celui de TRM** (LIVA #1100, décision avec l'atelier le 2026-09-02) : « Solder » un miroir veut dire « le tricotage de cette commande est fini ». Le bouton du pied §29 est donc actif sur un miroir, mais **seulement quand tous ses OF sont terminés et tous ses rouleaux expédiés** — `GET /commandes-trm/:id` renvoie `cloture { possible, of_ouverts, rouleaux_non_expedies }` (null sur une commande native, qui garde son bascule libre), l'onglet Info nomme ce qui bloque (« 1 OF non terminé · 30 rouleaux non expédiés »), et `PUT /:id/etat` refuse en 409 `commande_non_terminee` avec les mêmes compteurs. Rouvrir est toujours libre. Un miroir sans aucun OF est soldable (ETM a annulé, TRM ferme). **Ça ne clôture PAS la commande sous-traitant ETM** : ETM la voit passer en phase « Soldée par TRM » (pastille sarcelle, `trm_soldee`) et la clôture lui-même après avoir vérifié réceptions et délais — deux sociétés qui se parlent, aucune n'écrit le drapeau de l'autre. Avant ça, un miroir n'était soldable **nulle part** (la clôture ETM n'écrit que `commande_sous_traitant`), donc chaque commande clôturée côté ETM depuis la mise en service restait « En cours » ici — c'est le ticket. `ETM/apps/api/src/scripts/probe-cloture-miroir-trm.ts` compte ces miroirs et dit lesquels Nicolas peut fermer d'un clic.
  - **Sauf le délai, qui est la réponse de TRM** (LIVA #1123, 2026-09-07) : la date de fin de fabrication d'une ligne. Le legacy la portait par ligne dans la boucle de `FI_Commande_TRMV2` (`ATT_delai`, à côté de Commandé / Expédié / Prix) et c'est ce que Nicolas donne quand il traite une commande : l'autre bout de l'« Attente délai » d'ETM. Sur la carte de ligne, la stat « Délai » porte un bouton horloge (droit `edit_commandes_client`, hors mode édition, commande non soldée — donc **sur un miroir aussi**, qui n'a pas de mode édition) qui ouvre un dialogue §18.A à un champ. `PUT /commandes-trm/lignes/:id/delai { date_livraison }` (`z.strict`, YYYYMMDD ou vide) écrit **les deux registres** : `ligne_commande_client.date_livraison` (ce que la carte et le PDF de confirmation montrent) et, sur un miroir, `ligne_commande_sous_traitant.date_livraison` par le back-pointer `IDligne_commande_ETM`, avec les **mêmes règles que le `PUT /lignes` d'ETM** — `date_delai` gèle la date d'origine au premier report (capture-once) et `Attente_Delai` passe `En_Cours` (`Non_Envoye` reste : le bon de commande n'est pas parti). Les règles vivent une seule fois dans `lib/sst-shared.ts` (`sstDelaiSets`, pure, testée) et les deux routes l'appellent. Le détail expose par ligne `attente_delai` (badge jaune « Attente délai » = ETM attend la date) et `date_delai_initiale` (rendue « (initial : …) » comme la carte ETM). Un échec du demi-écrit ETM ne cache rien : `sst_status: 'failed'` dans la réponse, message à l'écran, la date TRM reste posée. Route à part plutôt qu'un trou dans `refuseIfMirror` : la règle « le contenu est à ETM » tient, et chaque exception (état, délai) est nommée, gardée et documentée. Garde : `check-commandes-trm-delai.ts` (**écrit sur la base dev, localhost seulement, restaure tout**). Mesuré sur la prod : les deux registres portent la même date sur 2 311 des 2 545 lignes miroir, 646 lignes ont une date d'origine gelée.
    - **La liste de gauche se colore sur le délai, plus sur la phase** (décision du 2026-09-07, même ticket) : liseré + anneau §30 — **rouge = quelque chose à faire de notre côté** (aucun délai sur au moins une ligne, commande sans ligne, ou délai le plus proche aujourd'hui ou dépassé), **ambre = à traiter avant que ça passe rouge** (dans les 3 jours), rien sinon ni sur une soldée. `commandeUrgency(row)` sur `earliest_delivery` + `lignes_sans_delai` (nouveau champ de la liste). La pastille de phase (À lancer / En production) garde l'état d'avancement ; la pastille compteur de la barre de recherche (§41) compte et filtre **les rouges**, plus les « À lancer ». C'est l'inverse de l'exception §30.5 du design system (l'écran ETM reste neutre par défaut) : ici la commande vit par son délai, et sur un miroir « à lancer » sans date, le rouge est exactement l'appel à donner un délai.
  - ⚠️ **`cloture` est un verdict sur un état qui bouge hors de cet écran** (OF terminé dans Production › OF ou depuis le téléphone, rouleaux expédiés). Sous le `staleTime` global de 5 min (`main.tsx`), la fiche rouverte juste après « Terminer l'OF » disait encore « Solder impossible : 1 OF non terminé » jusqu'à un rechargement (LIVA #1134, 2026-09-07). Depuis : `['commande-trm', id]` est en `staleTime: 0` (refetch à la sélection et au retour sur l'onglet), et le `invalidateAll` de `ProductionOf.tsx` invalide aussi `commandes-trm` / `commande-trm` / `commande-trm-ordres`. Toute nouvelle écriture qui change l'état d'un OF ailleurs doit faire pareil.
  - **« Solder » demande confirmation (LIVA #1171, 2026-09-17)** : `SolderDialog`, bandeau §18.D (navy / or, identité de la commande), une phrase — miroir : « ETM la verra « Soldée par TRM » », native : « La commande passera en « Soldée » » —, pied Annuler / Solder. Pas de bilan (tuiles Produit / Expédié essayées et retirées : la fiche derrière montre déjà les chiffres). « Rouvrir » reste direct, c'est l'annulation. **La commande soldée quitte bien « En cours »** au refetch et l'auto-select passe à la suivante — un « ghost » qui la gardait à sa place a été essayé et retiré le même jour (décision Vincent) : la confirmation est la sécurité, la liste reste une liste à faire. Seed dev pour rejouer : rouvrir (`est_soldee = 0`) quelques commandes soldées dont tous les OF sont terminés et tous les rouleaux expédiés — c'est exactement ce que « Rouvrir » écrit.
  - ⚠️ **Un miroir peut DISPARAÎTRE sous les yeux de TRM** (LIVA #1399, 2026-11-30) : quand ETM supprime sa commande sous-traitant, le miroir part avec (tant que TRM n'a ni OF, ni rouleau, ni livraison dessus, et ne l'a pas soldé). Le 26/11/2026 Isabelle a supprimé la 9192 à 14:45:14, Nicolas a cliqué « Solder » sur la 2942 à 14:45:31 : l'API a répondu 404, l'écran a affiché la phrase sur les OF et les rouleaux (le `onError` n'en connaissait qu'une) et la carte est restée dix minutes, jusqu'au rafraîchissement de la liste (cache 5 min). Depuis : `lib/commande-etat-error.ts` (pur, testé) lit le refus — **404 = supprimée**, **409 `commande_non_terminee` = la règle du miroir avec ses compteurs**, le reste = « réessayez » — et `dropGoneCommande()` retire la carte de toutes les listes en cache, passe à la suivante (§25.2) et dit « Ets Malterre l'a supprimée de son côté » (`NoticeDialog`, un seul bouton « Fermer » : rien à annuler). Le même verdict tombe quand **le détail** répond 404 (retour sur l'onglet, re-sélection : `staleTime 0`, pas de retry sur un 404). Le message n'apparaît que pour une commande **déjà affichée** ; un lien `?commande=` mort retombe sur la liste sans rien dire. Un refus d'état relit toujours l'écran (`invalidateAll`). Les autres écritures de l'écran sur une commande disparue (délai, expédier, livrer) gardent leur message à elles ; c'est le détail en 404 qui les rattrape.
- Le suivi d'une ligne passe par la **production**, pas par la réservation de stock comme côté ETM : `ordre_fabrication.IDligne_commande_client` → pièces sur **`stock_ecru.IDLigne_Commande_TRM`** (surtout pas `IDligne_commande_client`, qui reste à 0 sur les lignes TRM) → `ligne_expedition` via `IDligne_expedition_TRM`. « Produit » = somme des poids de ces pièces ; « expédié » = celles dont `IDligne_expedition_TRM > 0`.
- La pastille « 37 % » de la fiche ligne du legacy est la **marge** : `(prix − PrixDeRevientTRM) / prix`. Elle vit dans `ETM/apps/api/src/lib/pricing-trm.ts`, comme le calcul du tarif suggéré — mais ce sont deux fonctions distinctes, pas interchangeables.
  - **La pastille s'explique au survol depuis LIVA #1151 (2026-09-11)** : `PrixTooltip` sur `ligne.tarif` (calculé par ligne dans le détail de la commande) — le panneau `TarifAssiettes` partagé avec le dialogue de ligne (Prix calculé = coût + 30 % / Prix de base / Retenu), l'écart entre le prix saisi et la règle quand il y en a un, et la marge contre le coût de revient à la quantité de la ligne. L'en-tête dit qui a tarifé (« Tarif de la commande ETM » sur un miroir, « Tarif suggéré » sur une ligne native). Le ticket : 2,30 € = le prix de base de la fiche 180 retenu tel quel (coût 1,16 € à 2 000 kg, marge 50 %), lu comme « 40 % de marge » sans rien à l'écran pour le dire. ⚠️ `retain()` comparait la base au coût **nu** : une ligne dont le coût tombe entre base × 0,7 et la base annonçait « base » en portant coût / 0,7 — corrigé, test dans `pricing-trm.test.ts`.
- **Le tarif suggéré à la saisie d'une ligne = `max(PrixDeRevientTRM / 0,7, ref_ecru.prix)`**, la règle legacy et **la même que `trmLinePrix`** (sous-traitance ETM → TRM, vérifiée 15/15 sur les lignes miroir récentes, ex. réf. 4 @500 kg stockée à 2,07 € = la base nue) : `ref_ecru.prix` est un plancher sur le *prix de vente*, retenu tel quel quand il gagne. **Décision du 2026-09-11 (LIVA #1151)**, qui retire la règle du 2026-08-26 (`max(PrixDeRevientTRM, ref_ecru.prix) / 0,7`, la base lue comme un plancher sur le *coût*, ~+39 %) : sur la réf. 180, le même « prix » de fiche donnait 2,30 € sur le miroir ETM et 3,29 € en suggestion native, et personne ne lit 2,30 € comme un coût. Le prix de transfert intercompany ne bouge pas (le pont était déjà sur cette règle). Le dialogue affiche laquelle des deux assiettes a été retenue.
  - ⚠️ **Le legacy, lui, ne calcule rien sur cet écran** : l'événement « sélection d'une ligne » de `COMBO_Reference` dans `FEN_Gestion_d_une_référence_de_commande_client` lit `ref_ecru.prix` et s'arrête là (récupéré du cache de compilation WinDev). D'où un tarif proposé visiblement plus bas côté legacy — c'est attendu, pas une régression. Les lignes natives historiques sont de toute façon négociées : sur 491 lignes type 1 avec prix, 315 sont *sous* le prix catalogue et 158 au-dessus.
- `ligne_commande_client.prix` est un **réel 4 octets** : un prix enregistré à 2,88 se relit 2.880000114440918. Tout champ de saisie qui le réaffiche doit arrondir le bruit flottant (4 décimales suffisent — les lignes miroir ETM portent de vrais prix à 4 décimales).
- Autres sources du tiroir Progression : `composition_ecru` → `stock_fil` (onglet Stock de fil ; le « potentiel » est borné par le composant le plus rare du mélange) et `ref_ecru_machine` → `machine.nom` (le « Compatible sur : 1H, 3F… » du pied de page).
- ⚠️ **Les fils proposés viennent de la composition DU COLORIS de la ligne** (`composition_ecru` avec `IDcolori_ecru` = le coloris), celle de la référence n'étant qu'un repli. Une référence dupliquée garde les compositions par coloris de sa source : « ech 55 », copiée de 029, proposait le coton de 029 (LIVA #1205, 2026-09-24). Elles se voient et se corrigent dans Tombé Métier › Références, carte Coloris (écran ETM partagé), badge « ≠ composition » quand elles divergent.
- ⚠️ **L'onglet Stock de fil est scopé au CLIENT DE LA COMMANDE.** TRM tricote **à façon** :
  le fil est fourni par le client, donc une commande ne peut tourner que sur les lots que
  *son* client possède. `stock_fil` n'est pas partitionné par société — `IDclient` est la
  seule chose qui dit à qui appartient un lot. Les trois filtres sont ceux de la requête
  legacy, verbatim : `IDclient = <client de la commande>`, `IDMagasin = 1` (le magasin
  TRM), `terminé = 0`. Sans eux, l'onglet proposait le lot 10131 (Ets Malterre) sur la
  commande 2799 (Bonneterie Gautier) — et l'inverse aussi, des lots Gant Maille ou La
  Gentle Factory sur des commandes Ets Malterre (remonté par l'utilisateur le 2026-08-26,
  garde `ETM/apps/api/src/scripts/check-stock-fil-commande-trm.ts` : 5 lots retirés sur
  4 des 15 lignes ouvertes, tous appartenant à un autre client).
  - ⚠️ **`stock > 0` n'équivaut PAS à `terminé = 0`** : 3 lots sont archivés avec du stock
    dessus. Les deux filtres sont nécessaires.
  - **Exception (LIVA #1273, 2026-10-08) : sur un miroir de sst ETM, les lots AFFECTÉS à la
    ligne sous-traitant ETM sont proposés quel que soit leur propriétaire.** Le client du
    miroir est Ets Malterre, mais le fil peut être celui du client d'ETM (polyamide Sigvaris
    de la 180102) : filtré, le mélange n'était jamais complet et « Créer un OF » n'apparaissait
    pas. Seuls les lots affectés à cette ligne-là, jamais « tous les lots du client d'ETM »
    (décision Vincent, même jour : on proposerait du fil mis de côté pour une autre commande).
    Magasin et archivage s'appliquent toujours. La garde `check-stock-fil-commande-trm.ts`
    compte ces lots à part.
  - `terminé` est accentué, donc lecture **scindée par plateforme** (`archivedLotIds`) :
    Windows accepte l'identifiant dans un WHERE mais rend zéro ligne sur `SELECT *` (colonnes
    memo-binaires), le pont Linux est l'exact inverse. Aucune forme ne marche des deux côtés.
  - Conséquence assumée : sur ces 4 lignes l'onglet est désormais **vide**, et c'est la
    vérité (le client n'a pas fourni de fil pour cette référence). L'état vide nomme donc le
    client — « Aucun lot de fil de Bonneterie Gautier pour cette composition » — sinon il se
    lit comme un écran cassé, le fil étant bien au magasin mais sous un autre propriétaire.

### « Créer un OF » depuis l'onglet Stock de fil

Le tiroir Progression d'une ligne : on coche les lots de fil à tricoter dans l'onglet
**Stock de fil**, un bouton **Créer un OF** apparaît dans le pied de l'onglet, et il ouvre le
dialogue de création avec la ligne imposée et les lots affectés aux positions de la
composition qu'ils peuvent alimenter. Port du bouton legacy en bas à droite du même onglet.

- **Le bouton est sous `edit_of`**, la clé de Production › Gestion des OF — pas
  `edit_commandes_client`, qui garde la commande et non la production. C'est la même clé que
  `POST /of-trm` exige, sinon le bouton ouvrirait le dialogue pour finir en 403.
  **Et la sélection aussi** (2026-09-22) : sans `edit_of` l'onglet n'a ni colonne de cases ni
  clic de ligne — cocher un lot ne sert qu'à créer l'OF, une sélection sans bouton passait
  pour un bouton cassé. Même règle que les rouleaux de l'onglet Affectation, sélectionnables
  seulement sous `edit_expeditions` (`canShip`). Un lecteur (sans les deux clés) voit les
  deux onglets en pure lecture.
- **Le bouton n'apparaît que si CHAQUE fil de la composition a un lot coché** (décision
  utilisateur du 2026-08-26) : un OF à qui il manque un de ses fils n'est pas tricotable, et
  le dialogue s'ouvrirait avec un composant sans lot. La couverture se teste contre
  `composants` — la liste complète des couples (fil, coloris) de la référence renvoyée par
  `/stock-fil`, **y compris ceux dont ce client n'a aucun lot**, cas que `lots` ne sait pas
  exprimer. Tant que ce n'est pas couvert, le pied de l'onglet nomme le fil manquant au lieu
  de laisser le bouton mystérieusement absent.
- **Le dialogue est partagé, pas dupliqué** : `apps/web/src/components/of/CreateOfDialog.tsx`,
  ouvert aussi par Production › Gestion des OF (« Nouveau », où l'utilisateur choisit la
  ligne). La différence entre les deux entrées est une prop (`presetLigneId` +
  `presetLotIds`), jamais une copie. Il a été sorti de `ProductionOf.tsx` pour ça et porte
  toute la fenêtre legacy : visitage, nettoyage, finir le fil, ouvert au large, maille
  d'ouverture, sonneter, consigne, **Ajouter un fil** et **Incorporer un fil**. Les deux
  sélecteurs de fil vivent dans `components/of/FilPickers.tsx`, partagés avec la fiche OF —
  **un dialogue depuis le 2026-09-16** (`AjouterFilDialog`, modes `fil` / `lot`, empilé sur
  celui-ci), plus un panneau qui grandissait dans la carte : LIVA #1160 et décision de
  Vincent le même jour, « ça a l'air compliqué ». Les deux champs sont visibles d'emblée, le
  lot désactivé tant qu'aucun fil n'est choisi, obligatoire en mode `lot` seulement.
- **Écran scindé, comme la fenêtre legacy** (`mps_designer` §18.C, `max-w-5xl`) : à gauche
  **l'OF lui-même** — ses réglages (métier, poids/pièce, quantité, nb pièces, visitage,
  nettoyage, options) et ses fils ; à droite **ce que le régleur lit puis écrit** — les
  « Commentaires historiques » de la référence, la consigne au bonnetier et l'activation
  automatique. La consigne est juste sous les commentaires : elle s'écrit le plus souvent
  en réponse à eux. Sous `lg`, les colonnes s'empilent et le corps défile d'un bloc.
- **Trois niveaux de fond, tous chauds** (décision utilisateur du 2026-08-26, après deux
  essais refusés — corps zinc « nulle part dans les logiciels Malterre », puis blanc pur
  « agressif ») : feuille de gauche `bg-secondary` (38 12% 96 %), panneau de droite
  `bg-sand` (38 20% 93 %, un cran plus foncé pour qu'il se lise comme un panneau), et
  **blanc pur par-dessus** — les cartes, les champs, les tableaux. Les bandeaux d'en-tête
  et de total des tableaux sont en `bg-sand`, jamais en zinc : le gris froid est le langage
  des tiroirs et des panneaux d'écran, il vire boueux sur une feuille chaude.
- **Chaque section est une `Card` `card-premium` de l'app**, pas une mise en page maison :
  même surface blanche arrondie, même ombre bleutée, même en-tête (icône dorée 4×4 +
  `CardTitle text-sm font-semibold`), mêmes libellés de champ que le `KV` de la fiche OF.
  Une version intermédiaire regroupait par « titre + filet », ce qui organisait la même
  chose correctement mais dans un vocabulaire que l'app n'emploie nulle part — c'est ce qui
  faisait que le dialogue ne ressemblait pas au reste. Les deux déclencheurs « Ajouter »
  vivent dans l'en-tête de leur carte (`action`), à la manière de la barre d'outils legacy.
- **Le sélecteur de métier ne liste que les métiers compatibles** (`ref_ecru_machine`, la
  même source que le « Compatible sur : … » du tiroir). Sur les 11 références des commandes
  ouvertes, aucune n'est sans fiche machine et 8 en listent 1 à 3 — contre 37 métiers au
  parc : proposer le parc entier revenait à faire chercher 3 lignes dans 37. Repli s'il
  n'existe aucune fiche pour la référence : le parc complet, et le champ dit pourquoi
  (sinon l'OF serait tout simplement impossible à créer).
- **La composition est un brouillon éditable, pas le seed relu.** % modifiable, ligne
  retirable, fil ajoutable hors fiche écru — et c'est nécessaire : `POST /of-trm` exige au
  moins une ligne, donc une référence sans `composition_ecru` ne serait **pas lançable** si
  le dialogue ne servait que le seed. Le total des pourcentages passe en ambre dès qu'il
  s'écarte de 100 (le legacy affiche le même total).
- **Les fils incorporés se posent à la création** : `POST /of-trm` accepte un tableau
  `incorpore` (mêmes lignes que `PUT /:id/incorpore`), sinon il aurait fallu créer l'OF
  puis le modifier dans la foulée.
- **« Observations Régleur » = `obs_ref_ecru`, PAS `message_of`.** Ce sont les consignes
  durables portées par la **référence écru** (« Attention risque de trous », « Faire
  impérativement des pièces de 21 kgs minimum »), écrites dans l'onglet « Obs OF » de la
  fiche référence du legacy, et **portées par métier et par coloris** — `IDmachine = 0` vaut
  « Toutes », `IDcolori_ecru = 0` vaut « Tout coloris ». Le lancement est le moment où elles
  comptent : le régleur voit l'historique de cette référence sur ce métier et le répercute
  aux bonnetiers. Endpoint `GET /of-trm/lookups/observations?ligne=&machine=`, dont le
  prédicat est celui du legacy récupéré **verbatim dans le cache de compilation WinDev**
  (`FEN_Gestion_d_un_OF` / `FI_Gestion_OF`) :
  `IDref_ecru = :ref AND (IDmachine = :machine OR IDmachine = 0) AND (IDcolori_ecru = :colori
  OR IDcolori_ecru = 0) ORDER BY date DESC`. Tant qu'aucun métier n'est choisi, `machine = 0`
  ne fait donc remonter que les observations « Toutes » — le dialogue le dit au lieu de
  laisser croire qu'il n'y en a aucune. `date` est un mot réservé (aliasé au SELECT), et les
  libellés sont résolus à plat, jamais par le JOIN du legacy (le pont Linux mange les accents
  en jointure).
  - **La saisie est portée depuis le 2026-08-27** — voir « Observations régleur » plus bas.
    Le dialogue de création, lui, reste en **lecture seule** sur ce bloc : on lance un OF,
    on n'écrit pas la doctrine de la référence au même moment.
- ⚠️ **« Ajouter un fil » sert à DEUX choses**, confirmées par le régleur puis dans le
  registre (2026-08-26) — la seconde avait été ratée au premier port :
  1. **Tricoter un fil absent de la fiche écru**, comme variation volontaire de la
     référence (souvent pour écouler du stock interne sans impact client). 271 OF sur
     3 175 en portent un ; par année 37 % en 2020, puis 2,8 / 4,7 / 1,6 / 5,5 % de 2023 à
     2026 — le pic ancien est surtout de la dérive de composition, le résidu récent est du
     vrai écart. La traçabilité que ça demande **existe déjà** : l'OF fige sa propre
     `asso_fil_of` et ne relit jamais `composition_ecru`.
  2. **Servir une même part du mélange depuis PLUSIEURS lots.** Sur 105 groupes
     (OF, fil, coloris) à 2 lignes ou plus dans `asso_fil_of`, **83 sont sur le même lot**
     (vraies positions d'alimentation dupliquées, cf. la règle ci-dessous) et **22 sur des
     lots différents**, dont 18 portent plus de lignes que la référence n'en déclare, le
     pourcentage étant **éclaté** et non dupliqué : réf 97 % → OF 70 + 27 ; réf 95 % →
     47,5 + 47,5 ; réf 31 % → 15,5 + 15,5. Le dialogue le permet déjà (ajouter deux fois
     le même fil, un lot par ligne).
  Ne pas confondre le cas 2 avec la règle des positions d'alimentation plus bas : les deux
  produisent des lignes en double sur le même couple (fil, coloris), et c'est **le lot**
  qui les distingue.
- **Les deux usages ont chacun leur affordance** (livrés le 2026-08-26, à la demande de
  l'utilisateur après retour du régleur) :
  - **« compléter » sur une ligne courte** (icône `Split`, le vocabulaire de « Diviser »
    de Fils › Stock) : quand le lot choisi ne couvre pas le besoin, le bouton éclate la
    ligne en deux — la première garde ce que le lot couvre (`stock / quantité × 100`,
    arrondi au centième), la seconde reçoit le reste sans lot, et **hérite de la liste de
    lots de sa source** pour que son sélecteur soit prêt sans second appel. La sœur
    s'insère juste sous sa source, pas en fin de tableau. N'existe **que dans le dialogue
    de création** : la ligne d'édition de la fiche OF ne connaît pas la quantité, donc ni
    le besoin ni « court ».
  - ⚠️ **Le test de manque est par LOT, jamais par ligne.** Deux lignes peuvent
    légitimement tirer du même lot (positions d'alimentation : 83 des 105 groupes en
    double du registre), donc « ce lot est-il pris deux fois ? » est la mauvaise question ;
    la bonne est « les lignes lui demandent-elles ensemble plus qu'il ne contient ? ».
    Tant que le test était par ligne, un « compléter » repointé sur son propre lot source
    s'affichait au vert alors que les deux moitiés tiraient sur le même stock — 54,2 +
    45,8 Kg pris à un lot de 54,2 Kg (remonté par l'utilisateur le 2026-08-26). D'où
    `besoinParLot` / `besoinAilleursParRow` dans le dialogue : une ligne dont le lot est
    partagé affiche **« reste X Kg »** (ce qu'il lui laisse) au lieu de « stock X Kg », et
    le sélecteur annonce « déjà N Kg pris par une autre ligne » sur les lots concernés.
    **Ne jamais “corriger” ça en interdisant le doublon** : ça casserait les positions
    d'alimentation.
  - Reste ouvert : la même surconsommation reste possible depuis l'onglet composition de
    la **fiche OF** (`CompositionEditRow`), qui n'a aujourd'hui aucun contrôle de stock —
    lacune préexistante, pas une régression.
  - **badge « hors réf »** (`components/of/HorsRefBadge.tsx`, partagé par le dialogue et
    la fiche) sur tout fil absent de `composition_ecru`. Sans lui l'information n'existait
    que dans la base : l'OF fige bien sa composition, mais rien ne la montrait, ni au
    lancement ni six mois après — or c'est précisément l'intérêt de tracer une variation.
    Côté fiche c'est l'API qui décide (`composition[].hors_ref` dans `GET /of-trm/:id`,
    porté dans le brouillon d'édition) ; côté dialogue c'est calculé sur le seed, parce
    qu'une ligne peut devenir hors réf et le redevenir pendant la saisie.
    - **Neutre (`bg-accent/10`), jamais ambre** : une variation est une décision normale,
      pas une anomalie — et sur les OF d'avant 2022 le marqueur attrape surtout de la
      dérive de composition (la fiche de la référence a changé depuis), donc l'ambre
      crierait au loup sur l'historique.
    - **`false`, jamais `null`, quand la référence ne déclare aucune composition** :
      « tout est hors réf » serait du bruit, pas de l'information.
    - Garde : `ETM/apps/api/src/scripts/check-hors-ref-trm.ts` — 316 lignes marquées sur
      5 064, 271 OF sur 3 175, et par année 37 % en 2020 → 1,6 / 5,5 % en 2025-2026.
- **Le champ Lot ne porte que le numéro de lot ; son poids est un libellé à droite du
  champ** (« stock 168,8 Kg », en rouge + ⚠ « · manque » quand le lot ne couvre pas le
  besoin). Décision utilisateur du 2026-08-26 : on choisit un lot, et *ensuite* on lit son
  poids comme une information. Concrètement le poids voyage en **`description`** de
  `PopoverSelect` (rendu dans les lignes du popover seulement), **jamais en `secondary`**
  — `secondary` est aussi concaténé sur le bouton, ce qui donnait un champ fermé lisant
  « 10131 — 168,8 Kg ». Même règle dans les trois endroits qui listent des lots :
  `CreateOfDialog`, `FilPickers.AjouterFilDialog` et le `CompositionEditRow` de la fiche OF.
- Sélection multi-lignes = **`mps_designer` §44** (ancre en `useRef`, MAJ+clic pour une
  plage, `select-none` sur la ligne). `PanelTable` a gagné `selectedIds` + l'événement
  transmis à `onRowClick` pour ça.
- L'OF naît **en attente, en fin de file du métier** (c'est `POST /of-trm` qui le décide,
  comme le flux legacy) : la création ne démarre rien, l'activation reste un acte distinct.
- Un lot coché qui n'entre dans aucune position de la composition est **annoncé et ignoré**
  (le cas normal : la sélection couvre deux écrus différents).

### Livrer des cols / bandes (LIVA #1381, 2026-11-20)

Nicolas (ticket du 18/11/2026) : « expédier des pièces ou un lot de pièces quand j'ai une
commande de bandes et de cols, histoire de solder en allant les lignes ». Jusqu'en septembre
une commande de cols n'avait qu'une ligne, la solder suffisait ; les trois dernières en ont
4, 14 et 7 (commande 2925, la capture du ticket). Décision de Vincent le 2026-11-20 :
**des livraisons par quantité, pas d'ordres de fabrication** (4 à 11 k€ et 6 500 à 18 500
pièces par an : reconstruire OF / pièces / TRS « en pièces » ne se justifie pas), et **la
facture part de ces livraisons**.

- **Une livraison = un avis d'expédition de la commande**, avec une `ligne_expedition` par
  ligne livrée qui porte le compte : colonne **`ligne_expedition.quantite`** (migration PG
  `0082`), à 0 sur toute ligne de rouleaux. Règles pures et testées :
  `ETM/apps/api/src/lib/livraison-rectiligne.ts` (livré = Σ quantite, reste = commandé − livré,
  ligne « livrée » quand tout est parti).
- **Écran** : la carte d'une ligne rectiligne affiche Commandé · **Livré** · jauge
  « Livré 49 / 149 U · 1 livraison » et une coche verte « Livrée » ; la liste de gauche lit
  « 83 / 907 U ». Un clic ouvre le tiroir **Livraisons** (`LivraisonDrawer` : le même panneau
  Expédition que les rouleaux, avec Imprimer / Envoyer de chaque avis, sans les onglets
  Affectation / Fil / OF) ; son pied porte **« Livrer »**, qui ouvre
  `components/commandes/LivrerDialog.tsx` : **une fenêtre très simple, pour cette ligne
  seule** — la référence, un champ « Quantité à livrer » prérempli avec le reste, Annuler /
  Livrer. ⚠️ Deux versions plus riches ont été refusées par Vincent le jour même : un tableau
  de toutes les lignes rectilignes de la commande (« toute référence et tout coloris »), puis
  un lien « Livrer aussi d'autres lignes ». Ne pas y revenir : une livraison = une ligne = un
  avis. `POST /commandes-trm/:id/livrer { lignes: [{ IDligne_commande_client, quantite }] }`
  (la route accepte une liste, l'écran n'en envoie qu'une).
- **Pas d'étape « affecter »** : il n'existe aucun stock de cols (`stock_rectiligne` n'a jamais
  reçu une ligne) et rien n'est transféré à Ets Malterre — les cols arrivent dans le « stock de
  divers » d'ETM, que TRM n'écrit pas.
- ⚠️ **Livrer plus que le reste est permis** (un lot sort avec quelques pièces de plus) : le
  dialogue le dit sous le champ (« 2 de plus que le reste »), l'API ne refuse pas. **Et la
  commande reste soldable à tout moment** : une ligne livrée court ne bloque rien, le solde
  reste l'acte qui ferme.
- Mêmes règles qu'« Expédier » : droit **`edit_expeditions`**, permis sur un miroir, refusé sur
  une commande soldée (409), sérialisé sur le même verrou ; un seul POST par ouverture du
  dialogue (un second Entrée créerait un second avis).
- **Corriger** : Clients › Expéditions, la carte d'une ligne rectiligne ouvre « Quantité
  livrée » (`PUT /expeditions-trm/:id/lignes/:lccId/quantite`, 0 retire la ligne de l'avis) ;
  supprimer l'avis annule la livraison. Tout est refusé une fois l'avis facturé.
- **Suppression** : une ligne qui figure sur un avis ne se supprime plus (409 `ligne_expediee`
  côté TRM, et côté ETM la ligne sst / la commande sst d'un miroir déjà livré : « Tricotage
  Malterre a déjà livré des pièces dessus »).
- Gardes : `check-livrer-trm.ts` (`API_BASE=http://localhost:808N/api` — **crée puis supprime
  un avis sur la base de dev, jamais la prod** ; il ouvre sa propre session admin, l'ancien
  cookie signé des scripts d'avant ne passe plus) et `check-rectiligne-lines.ts` (une ligne
  d'avis de type 4 porte une quantité, une ligne de rouleaux jamais).
- **Non fait, à décider** : ETM ne voit pas ces livraisons sur sa ligne sous-traitant (son
  statut ne bouge toujours pas) et son stock de cols reste tenu à la main.

### Confirmation de commande (Imprimer · Envoyer par email)

Les deux boutons de l'entête de la fiche, sur `GET /commandes-trm/:id/pdf`,
`GET /:id/email-defaults`, `POST /:id/email`.

- **Le PDF n'est PAS un template TRM** : les deux sociétés confirment une commande de la
  même façon, donc c'est `ETM/apps/api/src/lib/pdf/CommandeClientPdf.tsx` — celui de l'écran
  ETM — rendu avec **`company: companyTrm`** (obligation légale : TRM signe, donc pied de
  page au SIRET / TVA / capital de Tricotage Malterre). Le composant a gagné pour ça deux
  champs optionnels, `company` et la `designation` par ligne : améliorer ce fichier dans ETM,
  ne jamais en forker une copie TRM. Précédent identique : `FacturePdf.data.company`.
- **Deux écarts assumés avec le legacy** (ce sont les choix du document ETM) : le tableau
  porte une colonne montant et un bloc de totaux (HT · remise · TVA · TTC) que le legacy
  n'imprime pas, et la désignation écru s'affiche sous la référence à la place de la ligne
  « V/ref ». La TVA vient de la fiche client (`loadClientTvaRate`) — un client export à 0 %
  doit être confirmé à 0 %.
- **Disponible aussi sur les commandes miroir.** La règle du miroir porte sur les
  *écritures* : lire ce qu'ETM a commandé à TRM et le lui confirmer, c'est exactement ce
  qu'est une confirmation de sous-traitance, et le legacy les imprime aussi. Les trois
  routes 404 en revanche sur un id de société 1 — `commande_client` est un seul espace d'ids,
  donc c'est le seul garde-fou de partition (script `check-commande-trm-pdf.ts`).
- **Pas de CGV en pièce jointe**, contrairement à la confirmation ETM : ce sont les
  conditions d'ETS Malterre, TRM n'a pas les siennes. L'envoi journalise dans `envoi_email`
  avec `IDtype_doc = 7` (`notes` vide, comme la confirmation ETM) — aucun écran TRM ne le
  relit aujourd'hui, c'est de la traçabilité.


### Où vivent « Commandé » / « Produit » (LIVA #1125, décision du 2026-09-07)

Les kilos commandés et produits se lisent à **deux** endroits, pas trois : la carte de la
liste de gauche (`394 / 600 Kgs`, la somme de la commande — utile dès qu'une commande a
plusieurs lignes) et **chaque ligne** de la fiche (Commandé · Produit · Expédié · jauge).
L'onglet Info du panneau de droite portait une troisième carte « Production » avec les
mêmes deux sommes ; Nicolas l'a signalée en doublon et elle a été retirée. Ne pas la
remettre : le panneau de droite est pour ce qui n'est pas déjà sur la ligne (client,
dates, paiement, commentaires, journal, fiche client).
