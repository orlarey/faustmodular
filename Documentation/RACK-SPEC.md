---
title: Les racks
subtitle: Des modules côte à côte, à la même hauteur, déplacés et enregistrés ensemble
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 28 décembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — ranger les modules d'un instrument comme dans un synthétiseur modulaire.
- **Le modèle** — un rack, sa liste de modules, les règles.
- **La hauteur** — celle du module le plus haut, 480 pixels au moins.
- **Le dessin** — le cadre, la place libre, les câbles qui pendent.
- **La barre de titre** — marche et arrêt, le nom, les presets, débrancher, exporter.
- **Les entrées et les sorties audio** — les modules Input et Output, le volume général.
- **Arrêter un rack** — le fondu, l'état gelé, la reprise.
- **Les gestes** — créer, ranger, sortir, déplacer, supprimer.
- **Les commandes existantes** — sélection, copie, zoom, loupe, historique.
- **Le stockage** — le document, le fichier exporté, les anciennes scènes.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions** — les choix retenus.
- **Critères d'acceptation** — ce que les tests vérifient.
- **Plan de réalisation** — les étapes, dans l'ordre.
:::

# Objet

Un **rack** est une liste de modules Faust, placés côte à côte de gauche à droite dans un cadre. Il leur donne à tous la même hauteur, celle du plus haut. On le déplace d'un geste, et la scène l'enregistre.

Ranger un module dans un rack en marche est une affaire de disposition. **Cela ne change ni le son, ni les câbles, ni le code des modules** : rien n'est recompilé et l'audio n'est pas coupé.

Avec ses entrées et ses sorties, un rack est un **objet sonore autonome**. On l'arrête, on le remet en marche, on l'emporte dans une autre scène.

Une scène contient autant de racks que l'on veut, et des modules libres à côté.

![Maquette d'un rack de six modules](images/rack.png)

*Maquette : six modules de la famille Modular dans un rack. Sequencer, le plus haut, donne sa hauteur au rack ; les cinq autres sont étendus vers le bas.*

# Le modèle

```adt
Scene  ::= Scene(modules, connections, racks)
Rack   ::= Rack(id, name, x, y, on, modules, presets)   (* modules : liste ordonnée ; on : en marche *)
Preset ::= Preset(name, values)                     (* values : module → réglage → valeur *)
```

**K1 — Un seul rack.** Un module est libre, ou dans un seul rack, à une seule place.

**K2 — Tous les modules.** Tout module peut entrer dans un rack. L'entrée et la sortie audio sont des modules Faust comme les autres.

**K3 — Pas de trous.** Deux modules voisins se touchent. Retirer un module rapproche ceux qui suivent, en ajouter un les écarte.

**K4 — La place se déduit.** Le rack a une position ; ses modules n'en ont pas d'autre que leur rang. Leurs coordonnées sont calculées.

**K5 — La hauteur s'adapte.** La hauteur utile d'un rack est celle de son module le plus haut, et au moins 480 pixels au zoom 100 %.

**K6 — Une seule taille.** Un module garde sa taille dans un rack. Une prise, un bouton ou un texte a donc la même taille dans toute la scène.

# La hauteur

La hauteur naturelle hᵢ d'un module est celle qu'il a hors du rack. La hauteur utile du rack est :

H = max(480, h₁, …, hₙ)

Le panneau d'un module moins haut que H est **étendu vers le bas**. Ses réglages restent en haut. Ses prises sont fixées au bas du panneau : elles descendent avec lui, et s'alignent d'un module à l'autre.

Le module mᵢ est placé à la distance w₁ + … + wᵢ₋₁ du bord gauche de la partie utile, où wⱼ est la largeur du module mⱼ.

**La hauteur naturelle change** quand le code du module est modifié, quand l'écran d'un Scope change de taille, quand le module passe en Orbit, ou quand on le minimise. Le rack recalcule alors sa hauteur et les places de ses modules. Son coin supérieur gauche ne bouge pas.

**Ce que donne le minimum de 480.** Sur les 236 modules livrés avec faustmodular 3.71.0, mesurés dans Chromium, 179 (76 %) tiennent dans 480 pixels. Un rack fait de ces modules a la hauteur minimale, et ces racks s'empilent. Dans les familles les plus utiles en rack, six modules dépassent :

```tsv
module	hauteur
Sequencer	865
Mixer4to2	556
Scope (forme d'onde)	548
VCO	539
MidiCV	501
OctoSpat	485
```

Leur interface sera reprise pour tenir dans 480 pixels, à part de ce travail.

# Le dessin

- **Le cadre** a une barre de titre en haut, un rail en bas et deux montants. Il est en métal gris, avec la même lumière et la même ombre que les panneaux.
- **La place libre** : à droite du dernier module, une bande sombre de 70 pixels montre le fond du rack. C'est là que l'on dépose un module à la suite. Un rack vide a 300 pixels de place libre.
- **Les plans.** Les modules d'un rack sont tous sur le même plan, celui du rack. Les modules libres sont devant, le module que l'on déplace devant eux, et les câbles devant tous.
- **Les câbles pendent.** Un câble, audio ou de modulation, dans un rack ou non, est un cordon pesant tenu par ses deux bouts. Sa longueur est 1,12 fois la distance qui les sépare, plus 20 pixels. Il est élastique : quand un module bouge, il le suit, se balance, puis s'immobilise. Un câble peut passer devant une prise ou un réglage, qui restent utilisables à travers lui.

# La barre de titre

- **Marche et arrêt** : un bouton, tout à gauche, vert quand le rack est en marche.
- **Le nom** est à côté. Un double clic le change : Entrée le garde, Échap l'abandonne. Deux racks d'une scène ont des noms différents.
- **Les presets** sont au centre : le preset courant, les flèches qui passent de l'un à l'autre, et **+** qui en crée un avec les réglages actuels. Un point signale que les réglages ont changé depuis. Le menu du preset permet de l'enregistrer de nouveau, de le renommer et de le supprimer.
- **Les commandes** sont à droite : débrancher, exporter, dupliquer, supprimer le rack avec ses modules.

**P1 — Le contenu d'un preset.** Un preset retient les réglages de tous les modules du rack et la profondeur de leurs modulations. Il ne retient ni les câbles, ni les modules, ni l'état des boutons que l'on tient pressés.

**P2 — Le rappel.** Rappeler un preset écrit des valeurs, sans rien recompiler. Un réglage ou un module absent est ignoré. Un module ajouté après le preset garde ses réglages.

**Débrancher** retire tous les câbles du rack, y compris vers l'extérieur et ceux des modulations. Le menu du rack propose aussi de ne retirer que les câbles internes.

**Exporter** écrit un fichier `.jfaust` avec les modules, leurs réglages, les câbles internes, le nom et les presets. Ouvert ou déposé sur une scène, ce fichier **ajoute** le rack à la scène.

# Les entrées et les sorties audio

L'entrée et la sortie audio d'une scène sont deux modules de la bibliothèque, **Input** et **Output**, écrits en Faust. Ils se rangent dans un rack, se dupliquent, se suppriment et se modifient comme les autres. Leurs réglages entrent dans les presets et peuvent être modulés : une enveloppe sur le niveau d'Output en fait un fondu.

![Maquette de deux racks avec leurs entrées et leurs sorties](images/rack-io.png)

*Maquette : le rack « Basse acide » est en marche et contient sa sortie. Le rack « Voix » a son entrée et sa sortie ; il est à l'arrêt. Le volume général est dans la barre d'outils.*

```tsv
module	prises	réglages
Input	deux sorties, gauche et droite	gain de −20 à +40 dB, muet, paire de canaux, deux vumètres
Output	deux entrées, gauche et droite	niveau de 0 à 100 %, muet, paire de canaux, deux vumètres
```

Le niveau v d'Output donne le gain (v / 100)², comme le volume général : 1 à 100 %, environ −12 dB à 50 %.

**E1 — La liaison avec la carte son.** Deux déclarations relient un module à la carte son, sans prise ni câble visible :

- `declare microphone "8";` : les 8 dernières entrées du programme reçoivent les canaux 1 à 8 du micro ;
- `declare speakers "8";` : les 8 dernières sorties du programme vont aux canaux 1 à 8 de la carte son.

Tout module peut les employer. On peut donc écrire sa propre sortie, avec un filtre ou un compresseur.

**E2 — Les canaux.** Le choix de la paire (1 + 2, 3 + 4, 5 + 6, 7 + 8) est fait par le code Faust du module. Une paire que la carte son n'a pas ne peut pas être choisie. Si une scène venue d'ailleurs l'utilise, le module est muet, et le signale par une bordure rouge et une bulle d'aide. Un micro à un seul canal alimente les canaux 1 et 2.

**E3 — Plusieurs sorties.** Les sorties d'une scène s'additionnent, canal par canal, avant le volume général.

**E4 — Plusieurs entrées.** Toutes les entrées reçoivent le même micro. Le navigateur le demande quand un câble part d'un module Input en marche. Il est refermé une seconde après que le dernier de ces câbles est retiré.

**E5 — Le volume général** est dans la barre d'outils : un curseur, et un haut-parleur qui coupe ou rend le son d'un clic. Il est propre au navigateur, et n'est pas enregistré dans la scène. Le limiteur de sécurité le suit et protège l'ensemble des sorties ; le haut-parleur devient corail quand il agit.

**E6 — Une scène neuve** contient un module Output libre. Input s'ajoute depuis la bibliothèque. Une scène sans Output est permise, et muette.

**E7 — *Relier aux haut-parleurs*,** dans le menu d'un module ou d'une prise, choisit la sortie dans cet ordre :

1. l'Output du rack où se trouve le module ;
2. l'Output libre le plus proche ;
3. un nouvel Output, placé à droite du module.

# Arrêter un rack

Le bouton de marche arrête le rack entier. À l'arrêt, ses modules sont assombris et leurs vumètres éteints ; ses câbles restent en place.

**A1 — La frontière.** Les signaux coupés sont ceux qui sortent du rack : les liaisons de ses modules avec la carte son, et ses câbles vers l'extérieur, modulations comprises. Un module extérieur reçoit alors zéro.

**A2 — Le fondu.** À la frontière, les signaux descendent à zéro en une demi-seconde. Ils remontent de même à la remise en marche. Un nouvel appui pendant un fondu l'inverse, depuis la valeur atteinte.

**A3 — Le gel.** Une fois le fondu terminé, les modules du rack sont suspendus : ils ne sont plus calculés, et gardent leur état. À la remise en marche ils reprennent où ils en étaient.

**A4 — L'horloge partagée.** Un module relié à l'horloge de la scène la retrouve à sa position courante. Un rack qui joue sur cette horloge reprend donc en mesure.

**A5 — Pendant l'arrêt,** on peut tourner les boutons, rappeler un preset, câbler et modifier le code. Les changements s'entendent à la remise en marche.

**A6 — Changer de rack.** Un module rangé dans un rack à l'arrêt s'arrête, avec le même fondu. Un module sorti d'un rack à l'arrêt se remet en marche. Défaire un rack à l'arrêt remet ses modules en marche.

**A7 — L'état est enregistré** avec la scène et dans le rack exporté. Arrêter et remettre en marche sont des étapes de l'historique. Un rack à l'arrêt dans une scène que l'on ouvre, collé ou rétabli par l'historique est muet dès le premier instant.

**A8 — Le micro.** Un module Input à l'arrêt ne le demande pas. Le micro se referme quand le dernier Input qui l'utilise s'arrête.

**Ce que l'arrêt économise.** Mesure faite dans Chromium sur un Mac M1, avec douze modules de 60 oscillateurs filtrés chacun :

```tsv
situation	charge du processeur audio
douze modules en marche	44 %
leur rack à l'arrêt	moins de 1 %
```

Pendant l'arrêt, un compteur placé dans un module n'avance plus ; il reprend ensuite de la valeur où il s'était arrêté.

# Les gestes

**Créer un rack.**

- *Nouveau rack*, dans le menu contextuel de la scène, crée un rack vide sous le pointeur.
- *Mettre en rack*, dans le menu contextuel des modules, crée un rack avec les modules sélectionnés, dans leur ordre de gauche à droite. Il prend la place du coin supérieur gauche de la sélection.

**Ranger un module.** On le fait glisser au-dessus du rack. Un trait montre la place, entre deux modules ou à la fin, d'après la position du pointeur. Au relâchement, les modules suivants s'écartent. Plusieurs modules glissés ensemble sont rangés à la suite, dans leur ordre de gauche à droite.

**Ajouter un module neuf.** L'ajout rapide (double clic) et le dépôt depuis le menu Modules rangent le module dans le rack quand ils visent sa place libre.

**Changer l'ordre.** On fait glisser un module dans son rack, avec le même trait. Sa place reste vide jusqu'au relâchement : un petit geste ne change donc rien.

**Sortir un module.** On le fait glisser hors du rack. Il reprend sa hauteur naturelle, et le point saisi reste sous le pointeur.

**Déplacer le rack.** On le prend par sa barre de titre, son rail ou un montant. Tous ses modules le suivent. Il s'aligne sur les autres racks et sur les modules libres, comme un module.

**Supprimer.**

```tsv
commande	effet
Supprimer un module du rack	les modules suivants se rapprochent
*Défaire le rack*, ou la touche Suppr, le rack sélectionné	le cadre disparaît, les modules restent
*Supprimer le rack et ses modules*	tout disparaît, câbles compris
```

Quand un rack est défait, ses modules restent à leur place et reprennent leur hauteur naturelle.

# Les commandes existantes

- **Sélection.** Un clic sur le cadre sélectionne le rack. Un module dans un rack se sélectionne comme un module libre.
- **Dupliquer.** La copie d'un module d'un rack est rangée à sa droite. La copie d'un rack est placée dessous, avec ses modules et les câbles qui les relient.
- **Copier, couper, coller** s'appliquent à un rack sélectionné, d'une scène à l'autre aussi.
- **Historique.** Chaque geste est une étape : créer, ranger, sortir, déplacer, défaire. Annuler rend au rack sa place et son ordre.
- **Zoom ajusté à la fenêtre et barres de défilement** : le rack compte avec son cadre.
- **Loupe** : elle fonctionne dans un rack comme sur un module libre.
- **Export en Faust.** Le programme produit est le même avec ou sans rack. Les canaux du micro deviennent ses entrées, et ses sorties sont la somme des modules Output. Les racks à l'arrêt n'y sont pas.

# Le stockage

Le document et le fichier exporté (`.jfaust`) reçoivent une table `racks` :

```json
"racks": [
  { "id": "r1", "name": "Basse", "x": 60, "y": 110, "on": true, "modules": ["m3", "m7", "m4"],
    "presets": [ { "name": "Doux", "values": { "m3": { "/VCF/Cutoff": 800 } } } ],
    "preset": "Doux" }
]
```

- La table est absente quand la scène n'a pas de rack. `on` est absent quand le rack est en marche.
- Input et Output sont enregistrés comme les autres modules, avec leur code et leurs réglages. Le format prend le numéro suivant : 6 pour le fichier, 7 pour le document. Une version de faustmodular qui ne le connaît pas refuse la scène.
- **À l'ouverture**, un identifiant inconnu, ou déjà présent dans un autre rack, est ignoré avec un avertissement. Le reste de la scène s'ouvre.
- **Les formats précédents** ont une entrée et une sortie fixes. Elles sont converties à l'ouverture :
    - la sortie devient un module Output, à la même place, avec les mêmes câbles ;
    - ses canaux au-delà de 2 deviennent d'autres modules Output, un par paire utilisée, placés dessous ;
    - l'entrée devient un module Input si un câble en part, et disparaît sinon.

  Le son produit est le même.

# Hors périmètre

- Reprendre l'interface des modules de plus de 480 pixels.
- Des racks à plusieurs étages.
- Une couleur pour chaque rack, des panneaux vides entre les modules.
- Le rack exporté en un seul programme Faust, en plugin ou en application.
- Le concert : la durée du fondu, un niveau par rack, l'arrivée d'un rack à l'arrêt sur la scène, la préécoute au casque.
- Publier un rack dans un magasin, comme un instrument prêt à l'emploi.

# Décisions

- La hauteur utile est celle du module le plus haut, et au moins 480 pixels. Aucun module n'est réduit.
- Les modules se touchent, sans trous.
- Défaire un rack conserve ses modules.
- Tous les câbles pendent, selon la même règle.
- L'entrée et la sortie audio sont des modules Faust de la bibliothèque, en autant d'exemplaires que l'on veut.
- Le volume général et le limiteur sont dans la barre d'outils, uniques.
- Une scène neuve a un Output et pas d'Input.
- Arrêter un rack coupe tout ce qui en sort, puis gèle ses modules.

# Critères d'acceptation

- [ ] Ranger un module pendant que la scène joue : aucun échantillon ne change au rendu, et rien n'est recompilé.
- [ ] Un module de 219 pixels (VCA) et un de 865 (Sequencer) ont la même hauteur à l'écran dans un rack.
- [ ] Les prises de deux modules étendus, à une prise chacun, sont à la même hauteur au pixel près.
- [ ] Ajouter Sequencer à un rack de hauteur 480 porte sa hauteur à celle de Sequencer ; l'enlever la ramène à 480.
- [ ] Changer la taille de l'écran d'un Scope dans un rack recalcule la hauteur, et ses voisins se déplacent sans se recouvrir.
- [ ] Glisser un module entre deux autres, le changer de place, le sortir : l'ordre, les places et les câbles sont justes à chaque fois.
- [ ] Un module sorti du rack retrouve exactement sa hauteur et sa largeur naturelles.
- [ ] Défaire un rack : aucun module ne recouvre son voisin.
- [ ] Annuler et rétablir chaque geste redonne la même scène.
- [ ] Une scène avec deux racks, enregistrée, exportée puis rouverte, est identique.
- [ ] Un fichier dont un rack cite un module inconnu s'ouvre, avec un avertissement.
- [ ] Entre deux modules d'un même rack séparés par un troisième, le câble passe sous la rangée de prises de celui-ci.
- [ ] Rappeler un preset redonne les réglages et les profondeurs, sans recompiler ; le point apparaît au premier réglage changé.
- [ ] Un rack exporté puis déposé sur une autre scène s'y ajoute, avec ses câbles internes et ses presets, même si un nom de module y est déjà pris.
- [ ] Débrancher un rack, puis annuler, redonne tous ses câbles.
- [ ] Une fois les câbles immobiles, plus rien n'est redessiné.
- [ ] Une scène d'un format précédent, convertie, donne le même rendu à 0,01 dB près, une fois passé le lissage du niveau au démarrage, y compris avec quatre canaux de sortie.
- [ ] Deux Output sur la même paire s'additionnent ; sur deux paires, chacun n'alimente que la sienne.
- [ ] Le niveau d'Output modulé par un LFO suit le LFO.
- [ ] Le micro n'est demandé qu'au premier câble partant d'un Input, une seule fois pour deux Input, et il est refermé après le dernier.
- [ ] Un module écrit avec `declare speakers` s'entend sans autre réglage.
- [ ] Arrêter un rack : sa sortie descend sans saut, puis vaut exactement zéro, et un compteur placé dans un module n'avance plus.
- [ ] Remettre en marche : le compteur reprend à la valeur suivante ; une séquence sur l'horloge partagée est en mesure.
- [ ] Un module hors du rack, câblé depuis un rack à l'arrêt, reçoit zéro et continue d'être calculé.
- [ ] Appuyer deux fois pendant le fondu ne produit ni clic ni état faux.
- [ ] Un preset rappelé pendant l'arrêt est appliqué à la remise en marche.
- [ ] Une scène avec un rack à l'arrêt, enregistrée puis rouverte, reste muette de ce rack jusqu'à sa remise en marche.

# Plan de réalisation

1. **La liaison avec la carte son** : `declare microphone` et `declare speakers`, puis les modules Input et Output dans la bibliothèque.
2. **La conversion** : le nouveau format, les scènes précédentes, l'historique, l'export en Faust.
3. **Le volume général** dans la barre d'outils, et la commande *Relier aux haut-parleurs*.
4. **L'arrêt** : le fondu à la frontière, le gel, le bouton, l'enregistrement de l'état.

Les étapes 1 à 3 forment une version publiable. L'étape 4 en forme une seconde.
