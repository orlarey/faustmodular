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
- **La barre de titre** — le nom, les presets, débrancher, exporter.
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

Un rack est une affaire de disposition. **Il ne change ni le son, ni les câbles, ni le code des modules** : y ranger un module ne le recompile pas et ne coupe pas l'audio.

Une scène contient autant de racks que l'on veut, et des modules libres à côté.

![Maquette d'un rack de six modules](images/rack.png)

*Maquette : six modules de la famille Modular dans un rack. Sequencer, le plus haut, donne sa hauteur au rack ; les cinq autres sont étendus vers le bas.*

# Le modèle

```adt
Scene  ::= Scene(modules, connections, racks)
Rack   ::= Rack(id, name, x, y, modules, presets)   (* modules : liste ordonnée d'identifiants *)
Preset ::= Preset(name, values)                     (* values : module → réglage → valeur *)
```

**K1 — Un seul rack.** Un module est libre, ou dans un seul rack, à une seule place.

**K2 — Les modules Faust.** Seuls les modules Faust entrent dans un rack. L'entrée et la sortie audio de la scène restent libres.

**K3 — Pas de trous.** Deux modules voisins se touchent. Retirer un module rapproche ceux qui suivent, en ajouter un les écarte.

**K4 — La place se déduit.** Le rack a une position ; ses modules n'en ont pas d'autre que leur rang. Leurs coordonnées sont calculées.

**K5 — La hauteur s'adapte.** La hauteur utile d'un rack est celle de son module le plus haut, et au moins 480 pixels au zoom 100 %.

**K6 — Une seule taille.** Un module garde sa taille dans un rack. Une prise, un bouton ou un texte a donc la même taille dans toute la scène.

# La hauteur

La hauteur naturelle hᵢ d'un module est celle qu'il a hors du rack. La hauteur utile du rack est :

H = max(480, h₁, …, hₙ)

Le panneau d'un module moins haut que H est **étendu vers le bas**. Ses réglages restent en haut. Ses prises sont fixées au bas du panneau : elles descendent avec lui, et s'alignent d'un module à l'autre.

Le module mᵢ est placé à la distance w₁ + … + wᵢ₋₁ du bord gauche de la partie utile, où wⱼ est la largeur du module mⱼ.

**La hauteur naturelle change** quand le code du module est modifié, quand le Scope change de vue ou de taille, quand le module passe en Orbit, ou quand on le minimise. Le rack recalcule alors sa hauteur et les places de ses modules. Son coin supérieur gauche ne bouge pas.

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

- **Le nom** est à gauche. Un double clic le change : Entrée le garde, Échap l'abandonne. Deux racks d'une scène ont des noms différents.
- **Les presets** sont au centre : le preset courant, les flèches qui passent de l'un à l'autre, et **+** qui en crée un avec les réglages actuels. Un point signale que les réglages ont changé depuis. Le menu du preset permet de l'enregistrer de nouveau, de le renommer et de le supprimer.
- **Les commandes** sont à droite : débrancher, exporter, dupliquer, supprimer le rack avec ses modules.

**P1 — Le contenu d'un preset.** Un preset retient les réglages de tous les modules du rack et la profondeur de leurs modulations. Il ne retient ni les câbles, ni les modules, ni l'état des boutons que l'on tient pressés.

**P2 — Le rappel.** Rappeler un preset écrit des valeurs, sans rien recompiler. Un réglage ou un module absent est ignoré. Un module ajouté après le preset garde ses réglages.

**Débrancher** retire tous les câbles du rack, y compris vers l'extérieur et ceux des modulations. Le menu du rack propose aussi de ne retirer que les câbles internes.

**Exporter** écrit un fichier `.jfaust` avec les modules, leurs réglages, les câbles internes, le nom et les presets. Ouvert ou déposé sur une scène, ce fichier **ajoute** le rack à la scène.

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
- **Export en Faust.** Le programme produit est le même avec ou sans rack.

# Le stockage

Le document et le fichier exporté (`.jfaust`) reçoivent une table `racks` :

```json
"racks": [
  { "id": "r1", "name": "Basse", "x": 60, "y": 110, "modules": ["m3", "m7", "m4"],
    "presets": [ { "name": "Doux", "values": { "m3": { "/VCF/Cutoff": 800 } } } ],
    "preset": "Doux" }
]
```

- La table est absente quand la scène n'a pas de rack. La scène garde alors son format actuel, que les versions précédentes savent lire.
- Une scène avec des racks prend le numéro de format suivant. Une version plus ancienne de faustmodular la refuse, au lieu de l'ouvrir et d'en perdre les racks.
- **À l'ouverture**, un identifiant inconnu, ou déjà présent dans un autre rack, est ignoré avec un avertissement. Le reste de la scène s'ouvre.
- Les scènes existantes s'ouvrent sans changement.

# Hors périmètre

- Reprendre l'interface des modules de plus de 480 pixels.
- Des racks à plusieurs étages.
- Une couleur pour chaque rack, des panneaux vides entre les modules.
- Le rack exporté en un seul programme Faust.
- Publier un rack dans un magasin, comme un instrument prêt à l'emploi.

# Décisions

- La hauteur utile est celle du module le plus haut, et au moins 480 pixels. Aucun module n'est réduit.
- Les modules se touchent, sans trous.
- Défaire un rack conserve ses modules.
- Tous les câbles pendent, selon la même règle.
- L'entrée et la sortie audio restent hors des racks.

# Critères d'acceptation

- [ ] Ranger un module pendant que la scène joue : aucun échantillon ne change au rendu, et rien n'est recompilé.
- [ ] Un module de 219 pixels (VCA) et un de 865 (Sequencer) ont la même hauteur à l'écran dans un rack.
- [ ] Les prises de deux modules étendus, à une prise chacun, sont à la même hauteur au pixel près.
- [ ] Ajouter Sequencer à un rack de hauteur 480 porte sa hauteur à celle de Sequencer ; l'enlever la ramène à 480.
- [ ] Changer la vue d'un Scope dans un rack recalcule la hauteur, et ses voisins se déplacent sans se recouvrir.
- [ ] Glisser un module entre deux autres, le changer de place, le sortir : l'ordre, les places et les câbles sont justes à chaque fois.
- [ ] Un module sorti du rack retrouve exactement sa hauteur et sa largeur naturelles.
- [ ] Défaire un rack : aucun module ne recouvre son voisin.
- [ ] Annuler et rétablir chaque geste redonne la même scène.
- [ ] Une scène avec deux racks, enregistrée, exportée puis rouverte, est identique.
- [ ] Une scène sans rack s'exporte dans le format actuel. Une scène au format actuel s'ouvre sans changement.
- [ ] Un fichier dont un rack cite un module inconnu s'ouvre, avec un avertissement.
- [ ] Entre deux modules d'un même rack séparés par un troisième, le câble passe sous la rangée de prises de celui-ci.
- [ ] Rappeler un preset redonne les réglages et les profondeurs, sans recompiler ; le point apparaît au premier réglage changé.
- [ ] Un rack exporté puis déposé sur une autre scène s'y ajoute, avec ses câbles internes et ses presets, même si un nom de module y est déjà pris.
- [ ] Débrancher un rack, puis annuler, redonne tous ses câbles.
- [ ] Une fois les câbles immobiles, plus rien n'est redessiné.

# Plan de réalisation

1. **Le modèle** : `model/Racks.ts`, sans affichage et testé seul (ranger, retirer, calculer la hauteur et les places), puis le format et l'historique.
2. **L'affichage** : le cadre, l'extension des modules, les câbles qui pendent.
3. **Les gestes** : créer, ranger avec le trait, sortir, déplacer, défaire.
4. **Les commandes** : dupliquer, copier et coller un rack, l'ajout rapide dans la place libre, les menus en français et en anglais.

L'étape 3 suffit pour essayer les racks. L'étape 4 est nécessaire avant de les publier.
