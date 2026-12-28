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
- **La hauteur** — 480 pixels, étendre ou réduire, ce que cela donne sur la bibliothèque.
- **Le dessin** — le cadre, la place libre, les câbles qui pendent.
- **Les gestes** — créer, ranger, sortir, déplacer, supprimer.
- **Les commandes existantes** — sélection, copie, zoom, loupe, historique.
- **Le stockage** — le document, le fichier exporté, les anciennes scènes.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions** — les choix acquis et ceux à valider.
- **Critères d'acceptation** — ce que les tests vérifient.
- **Plan de réalisation** — les étapes, dans l'ordre.
:::

# Objet

Un **rack** est une liste de modules Faust, placés côte à côte de gauche à droite dans un cadre. Il leur donne à tous la même hauteur. On le déplace d'un geste, et la scène l'enregistre.

Un rack est une affaire de disposition. **Il ne change ni le son, ni les câbles, ni le code des modules** : y ranger un module ne le recompile pas et ne coupe pas l'audio.

Une scène contient autant de racks que l'on veut, et des modules libres à côté.

![Maquette d'un rack de six modules](images/rack.png)

*Maquette : six modules de la famille Modular dans un rack. Sequencer et VCO sont réduits, les quatre autres sont étendus vers le bas.*

# Le modèle

```adt
Scene ::= Scene(modules, connections, racks)
Rack  ::= Rack(id, x, y, modules)        (* modules : liste ordonnée d'identifiants *)
```

**K1 — Un seul rack.** Un module est libre, ou dans un seul rack, à une seule place.

**K2 — Les modules Faust.** Seuls les modules Faust entrent dans un rack. L'entrée et la sortie audio de la scène restent libres.

**K3 — Pas de trous.** Deux modules voisins se touchent. Retirer un module rapproche ceux qui suivent, en ajouter un les écarte.

**K4 — La place se déduit.** Le rack a une position ; ses modules n'en ont pas d'autre que leur rang. Leurs coordonnées sont calculées.

**K5 — La même hauteur partout.** Tous les racks ont la même hauteur utile, H = 480 pixels au zoom 100 %.

# La hauteur

Soit h la hauteur naturelle d'un module, celle qu'il a hors du rack, et w sa largeur.

```tsv
cas	échelle	hauteur montrée	largeur montrée
h ≤ H	1	H : le panneau est étendu vers le bas	w
h > H	s = H / h	H : le module entier est réduit	s · w
```

- **Étendu** : les réglages restent en haut, à leur taille. Les prises sont fixées au bas du panneau : elles descendent avec lui, et s'alignent d'un module à l'autre.
- **Réduit** : tout est réduit dans la même proportion, réglages, textes, prises et vis. Le module reste utilisable à cette taille.

Avec la liste m₁, …, mₙ, le module mᵢ est placé à la distance s₁·w₁ + … + sᵢ₋₁·wᵢ₋₁ du bord gauche de la partie utile.

**La hauteur naturelle change** quand le code du module est modifié, quand le Scope change de vue ou de taille, quand le module passe en Orbit, ou quand on le minimise. Le rack recalcule alors l'échelle et la place de tous ses modules.

**Ce que donne H = 480.** Les 236 modules livrés avec faustmodular 3.71.0, mesurés dans Chromium :

```tsv
modules	nombre	part
à leur taille, étendus	179	76 %
réduits, échelle d'au moins 0,7	48	20 %
réduits, échelle de moins de 0,7	9	4 %
```

Les deux plus réduits sont `Whistles` (0,44) et `Sequencer` (0,55), qui empilent leurs curseurs dans une seule colonne.

# Le dessin

- **Le cadre** a deux rails horizontaux, en haut et en bas, et deux montants. Il est en métal gris, avec la même lumière et la même ombre que les panneaux.
- **La place libre** : à droite du dernier module, une bande sombre de 70 pixels montre le fond du rack. C'est là que l'on dépose un module à la suite. Un rack vide a 300 pixels de place libre.
- **Les câbles pendent.** Les prises d'un rack sont alignées. Un câble horizontal passerait donc sur les prises et les noms des modules intermédiaires. Entre deux modules d'un même rack, le câble descend sous ses prises, passe devant le rail du bas et remonte. Sa flèche croît avec la distance. Les autres câbles gardent leur dessin actuel, ainsi que ceux des modulations.

# Les gestes

**Créer un rack.**

- *Nouveau rack*, dans le menu contextuel de la scène, crée un rack vide sous le pointeur.
- *Mettre en rack*, dans le menu contextuel des modules, crée un rack avec les modules sélectionnés, dans leur ordre de gauche à droite. Il prend la place du coin supérieur gauche de la sélection.

**Ranger un module.** On le fait glisser au-dessus du rack. Un trait montre la place, entre deux modules ou à la fin, d'après la position du pointeur. Au relâchement, les modules suivants s'écartent. Plusieurs modules glissés ensemble sont rangés à la suite, dans leur ordre de gauche à droite.

**Ajouter un module neuf.** L'ajout rapide (double clic) et le dépôt depuis le menu Modules rangent le module dans le rack quand ils visent sa place libre.

**Changer l'ordre.** On fait glisser un module dans son rack, avec le même trait.

**Sortir un module.** On le fait glisser hors du rack. Il reprend sa taille naturelle, et le point saisi reste sous le pointeur.

**Déplacer le rack.** On le prend par un rail ou un montant. Tous ses modules le suivent. Il s'aligne sur les autres racks et sur les modules libres, comme un module.

**Supprimer.**

```tsv
commande	effet
Supprimer un module du rack	les modules suivants se rapprochent
*Défaire le rack*, ou la touche Suppr, le rack sélectionné	le cadre disparaît, les modules restent
*Supprimer le rack et ses modules*	tout disparaît, câbles compris
```

Quand un rack est défait, ses modules reprennent leur taille naturelle. Ils sont posés côte à côte, dans leur ordre, à partir de la place du premier : aucun n'en recouvre un autre.

# Les commandes existantes

- **Sélection.** Un clic sur le cadre sélectionne le rack. Un module dans un rack se sélectionne comme un module libre.
- **Dupliquer.** La copie d'un module d'un rack est rangée à sa droite. La copie d'un rack est placée dessous, avec ses modules et les câbles qui les relient.
- **Copier, couper, coller** s'appliquent à un rack sélectionné, d'une scène à l'autre aussi.
- **Historique.** Chaque geste est une étape : créer, ranger, sortir, déplacer, défaire. Annuler rend au rack sa place et son ordre.
- **Zoom ajusté à la fenêtre et barres de défilement** : le rack compte avec son cadre.
- **Loupe.** Elle montre un module à sa taille réelle quand sa taille apparente est inférieure à 75 %. Dans un rack, la taille apparente est le zoom de la scène multiplié par l'échelle du module. `Sequencer` est donc agrandi même au zoom 100 %, dès que la souris s'arrête sur un de ses réglages.
- **Export en Faust.** Le programme produit est le même avec ou sans rack.

# Le stockage

Le document et le fichier exporté (`.jfaust`) reçoivent une table `racks` :

```json
"racks": [
  { "id": "r1", "x": 60, "y": 110, "modules": ["m3", "m7", "m4"] }
]
```

- La table est absente quand la scène n'a pas de rack. La scène garde alors son format actuel, que les versions précédentes savent lire.
- Une scène avec des racks prend le numéro de format suivant. Une version plus ancienne de faustmodular la refuse, au lieu de l'ouvrir et d'en perdre les racks.
- **À l'ouverture**, un identifiant inconnu, ou déjà présent dans un autre rack, est ignoré avec un avertissement. Le reste de la scène s'ouvre.
- Les scènes existantes s'ouvrent sans changement.

# Hors périmètre

- Répartir sur deux colonnes les réglages d'un module trop haut, au lieu de le réduire.
- Des racks de plusieurs hauteurs, ou de plusieurs étages.
- Un nom ou une couleur pour chaque rack, des panneaux vides entre les modules.
- Publier un rack dans un magasin, comme un instrument prêt à l'emploi.

# Décisions

Choix acquis :

- [x] La hauteur utile est de 480 pixels, pour tous les racks.
- [x] Les modules se touchent, sans trous.
- [x] Défaire un rack conserve ses modules.

Choix à valider :

1. **Les câbles pendent** entre deux modules d'un même rack.
2. **La loupe tient compte de l'échelle** du module : un module très réduit s'agrandit même au zoom 100 %.
3. **L'entrée et la sortie audio** restent hors des racks.
4. **Aucune limite à la réduction** : un module très haut entre toujours, même petit.

# Critères d'acceptation

- [ ] Ranger un module pendant que la scène joue : aucun échantillon ne change au rendu, et rien n'est recompilé.
- [ ] Un module de 219 pixels (VCA) et un de 865 (Sequencer) ont la même hauteur à l'écran dans un rack.
- [ ] Les prises de deux modules étendus, à une prise chacun, sont à la même hauteur au pixel près.
- [ ] Dans un module réduit, un curseur, un bouton, un menu et une prise répondent à l'endroit où ils sont dessinés.
- [ ] Changer la vue d'un Scope dans un rack recalcule son échelle, et ses voisins se déplacent sans se recouvrir.
- [ ] Glisser un module entre deux autres, le changer de place, le sortir : l'ordre, les places et les câbles sont justes à chaque fois.
- [ ] Un module sorti du rack retrouve exactement sa hauteur et sa largeur naturelles.
- [ ] Défaire un rack de modules réduits : aucun ne recouvre son voisin.
- [ ] Annuler et rétablir chaque geste redonne la même scène.
- [ ] Une scène avec deux racks, enregistrée, exportée puis rouverte, est identique.
- [ ] Une scène sans rack s'exporte dans le format actuel. Une scène au format actuel s'ouvre sans changement.
- [ ] Un fichier dont un rack cite un module inconnu s'ouvre, avec un avertissement.
- [ ] Entre deux modules d'un même rack séparés par un troisième, le câble ne passe pas sur les prises de celui-ci.

# Plan de réalisation

1. **Le modèle** : `model/Racks.ts`, sans affichage et testé seul (ranger, retirer, calculer échelles et places), puis le format et l'historique.
2. **L'affichage** : le cadre, l'extension et la réduction des modules, les câbles qui pendent, la loupe.
3. **Les gestes** : créer, ranger avec le trait, sortir, déplacer, défaire.
4. **Les commandes** : dupliquer, copier et coller un rack, l'ajout rapide dans la place libre, les menus en français et en anglais.

L'étape 3 suffit pour essayer les racks. L'étape 4 est nécessaire avant de les publier.
