---
title: Spécification du dépôt de la bibliothèque
subtitle: Les modules et les scènes de faustmodular dans un dépôt à part, monté par défaut
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 28 novembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — séparer le contenu de la bibliothèque du code de l'application.
- **La thèse** — la bibliothèque est un magasin comme les autres, le premier, monté par défaut.
- **Ce qui reste dans faustmodular** — les modules natifs, en très petit nombre, et le critère qui les distingue.
- **Les services de l'application** — ce qu'un module Faust demande à l'application, par ses métadonnées.
- **Le dépôt** — sa disposition, son manifeste, son catalogue, ses scripts.
- **Les versions** — l'épinglage d'une version de la bibliothèque par chaque version de l'application.
- **La livraison** — une copie de la version épinglée dans le site, et la mise à jour en option.
- **Les tests** — ce que vérifie chaque dépôt.
- **Dans faustmodular et faustcode** — ce que voit l'utilisateur.
- **La migration** — les étapes, sans perdre l'historique.
- **Décisions et points ouverts**
- **Phases**
:::

# Objet

Aujourd'hui, la bibliothèque de faustmodular vit dans le dépôt de l'application :

```tsv
Élément	Où	Ce que c'est
les modules	public/faust-modules/	222 programmes Faust, rangés par famille (faustlib, generators, combined, effects, modular, multichannel, modulation, display)
les index	public/faust-modules/index.json, library-catalog.json, library-index.json	la liste des modules, leurs groupes et familles, les empreintes de leurs codes et de leurs versions passées
les scripts	scripts/faust-*-modules.mjs, build-library-index.mjs, library-families.mjs	la génération d'une partie des modules à partir des bibliothèques Faust, et la construction des index
les scènes d'exemple	public/json/	les scènes ouvertes depuis le menu, au format faustplayground-patch
les tests	tests/library/	chaque module compile, ses arités sont figées, l'index est à jour
```

Le contenu et l'application ont ainsi le même cycle de vie : ajouter un module, corriger une description ou ajouter une scène demande une nouvelle version de faustmodular, et une contribution à la bibliothèque passe par le dépôt de l'application.

Cette spécification sépare les deux : **les modules et les scènes passent dans un dépôt à part, que faustmodular monte par défaut**. Seuls restent dans l'application les modules qu'on ne peut pas écrire en Faust.

# La thèse

**La bibliothèque est un magasin**, au sens de `STORE-SPEC.md` : un dépôt GitHub de disposition convenue, avec un manifeste et un index. C'est le premier magasin, toujours présent, en lecture seule pour l'utilisateur. Trois conséquences :

- **Un seul mécanisme.** La bibliothèque livrée et les magasins des utilisateurs se lisent, se cherchent et se mettent à jour de la même façon. Le magasin officiel est le banc d'essai de `STORE-SPEC.md`.
- **Deux cycles de vie.** La bibliothèque évolue sans nouvelle version de faustmodular ; faustmodular évolue sans toucher à la bibliothèque. Ce qui les lie est un contrat écrit : les services de l'application (section *Les services de l'application*) et l'épinglage d'une version (section *Les versions*).
- **Un seul contenu pour plusieurs applications.** faustcode monte le même dépôt, comme un dossier (`FICHIERS-ET-VOLUMES.md` de faust-migration) ; faustdaw y trouvera ses matériaux.

# Ce qui reste dans faustmodular

**Le critère.** Un module reste dans l'application, et devient un **module natif**, quand on ne peut pas l'écrire en Faust : il touche le monde extérieur (un périphérique, un fichier, le réseau), ou il demande un nœud Web Audio sans équivalent en Faust. Tout autre module est un programme Faust, et va dans la bibliothèque, même s'il demande à l'application un service (section suivante).

**L'inventaire aujourd'hui.** Le modèle de faustmodular ne connaît que trois sortes de modules, `ModuleKind` dans `src/model/Patch.ts` :

```tsv
Sorte	Module	Pourquoi il est natif
faust	tous les modules de la bibliothèque et des magasins	—
input	l'entrée audio de la scène	il ouvre le micro ou la carte son (getUserMedia), et ses canaux sont ceux de l'appareil
output	la sortie audio de la scène	il porte le volume général, la coupure du son et la liaison à l'appareil
```

Il n'y a donc aujourd'hui que **deux modules natifs**, et ils sont propres à chaque scène : une seule entrée, une seule sortie. Dans `UN-LANGAGE-DE-PATCHS.md` de faust-migration, ce sont les bords du patch de tête.

**Ce qui semble natif et ne l'est pas.** Plusieurs modules ont un comportement que Faust seul ne donne pas, mais ce sont des programmes Faust, que l'application complète par un service :

```tsv
Module	Ce qui est en Faust	Ce que fait l'application
Scope (display/Scope.dsp), et tout module qui contient graph("label", N, min, max)	le passage du signal, les réglages, et la capture des N valeurs : déclenchement, durée, enveloppe	elle lit les valeurs et les dessine, en oscilloscope ou en spectre (src/Modules/GraphDisplay.ts)
Level, StereoLevel, Value (display/)	la mesure, par des bargraphs	elle affiche les bargraphs, comme pour tout module
MIDI to CV (modular/MidiCV.dsp)	la tension de hauteur, la porte, la vélocité, à partir de widgets cachés	elle écoute Web MIDI et règle ces widgets, reconnus par leurs métadonnées [midicv:…] (src/midi/MidiModules.ts)
MIDI Clock (modular/MidiClock.dsp)	les pas et la remise à zéro, à partir de widgets cachés	elle suit l'horloge MIDI et règle ces widgets ([midiclock:…], src/midi/ClockFollower.ts)
les modules à capteurs	le traitement	elle lit l'accéléromètre et règle les widgets qui le demandent ([acc:…], src/Accelerometer.ts)
le lecteur d'un matériau (src/model/Player.ts)	tout : la lecture par la primitive soundfile, le départ à la mesure, la boucle, le gain	elle engendre son code à partir d'un matériau d'un magasin, faustwasm charge le fichier, et faust-sync fournit ses entrées réservées (declare sync)
```

Les premiers vont dans la bibliothèque. Le lecteur, lui, n'est pas un module de la bibliothèque mais un code que l'application engendre pour chaque matériau ; c'est pourtant un module Faust, et non un module natif. L'application ne reconnaît aucun de ces modules par son chemin, mais par ses métadonnées : c'est ce qui rend la séparation possible.

**Les candidats à venir.** Un enregistreur placé dans le patch, une entrée réseau ou une entrée vidéo seraient natifs. Avant d'en ajouter un, on vérifie qu'il ne peut pas être un programme Faust qui demande un service : le lecteur montre que la lecture d'un fichier audio, qui semblait natif, s'écrit en Faust avec la primitive `soundfile`. La règle est de garder les modules natifs **en très petit nombre** : chacun est une sorte de `ModuleKind`, documentée, testée, et versionnée avec l'application.

# Les services de l'application

Un **service** est ce qu'un module Faust demande à l'application, par une métadonnée. C'est le contrat entre les deux dépôts.

```tsv
Service	Métadonnée	Ce que fait l'application	Si elle ne le connaît pas
graph	graph("label", N, min, max), avec [style:wave] ou [style:spectrum], et [span:…], [level:…] qui nomment un réglage à suivre	elle dessine les valeurs captées par le programme, ou le spectre du signal	un compilateur sans graph refuse le module
display	declare display "scope" ou "spectrum" (Scope jusqu'à 3.79.1)	elle dessine un oscilloscope ou un spectre de la sortie	le module passe le signal, sans affichage
bargraph	hbargraph, vbargraph	elle affiche la barre et la valeur	—
midicv	[midicv:note], [midicv:gate]… sur des widgets cachés	elle règle les widgets à partir des notes MIDI	le module reste silencieux
midiclock	[midiclock:step], [midiclock:reset]…	elle règle les widgets à partir de l'horloge MIDI	le module ne reçoit pas d'horloge
capteurs	[acc:…]	elle règle les widgets à partir de l'accéléromètre	les widgets gardent leur valeur
soundfile	la primitive soundfile, avec [url:…]	faustwasm charge et décode le fichier	le module lit un silence
sync	declare sync "bar; index; run; start"	faust-sync fournit les entrées réservées de la mesure et du transport (FAUST-SYNC-SPEC.md)	le module ne suit pas le transport
interface	style, unit, scale, hidden…	elle construit les réglages du module	les métadonnées inconnues sont ignorées
```

**Le contrat se versionne.** Chaque service a un numéro de version. L'application publie la liste des services qu'elle sait rendre, avec leur version (`src/services.json`, par exemple) ; le manifeste de la bibliothèque dit lesquels ses modules demandent. Un service inconnu ne fait jamais échouer un module : il le prive d'une partie de son comportement, comme le dit la dernière colonne, et l'application le signale.

**Ajouter un service** est un changement de l'application, qui précède les modules qui l'emploient : on publie la version de faustmodular qui le rend, puis la version de la bibliothèque qui s'en sert.

# Le dépôt

**Le nom.** Je propose `orlarey/faustmodular-library` (à trancher), public, sous la licence actuelle de la bibliothèque (`public/faust-modules/Licence.md`).

**La disposition** est celle d'un magasin (`STORE-SPEC.md`, « Le dépôt »), avec un catalogue en plus :

```tree
faustmodular-library/
  fauststore.json — le manifeste : nom, description, auteur, licence, services demandés
  catalog.json — les groupes et les familles, dans l'ordre du menu (l'actuel library-catalog.json)
  index.json — l'index dérivé du magasin, avec les empreintes et les versions passées
  modules/
    Kisana/Kisana.dsp — un module, décrit par ses declare
    VCO/VCO.dsp
  scenes/
    Small_Exemple/Small_Exemple.jfaust — une scène autonome
  scripts/ — la génération des modules faustlib, la construction de l'index et du catalogue
  tests/ — la compilation, les arités, l'index, les services
```

**Les familles.** `STORE-SPEC.md` laisse ouverte la question des catégories. La bibliothèque en a besoin : ses 222 modules sont rangés en groupes et en familles. Je propose de garder `modules/<Nom>/<Nom>.dsp`, à plat, et de dire la famille de chaque module par `declare function`, comme `STORE-SPEC.md` le prévoit ; `catalog.json` ne donne que l'ordre et les titres des groupes et des familles. Un module sans famille connue va dans *Autres*.

**Les noms.** Le nom du dossier est le `declare name` du module, rendu propre à un nom de fichier. Deux modules de même nom dans deux familles d'aujourd'hui (s'il y en a) prennent un suffixe, et la table de migration (section *La migration*) garde leur ancien chemin.

**Les modules générés.** Les modules faustlib sont produits par des scripts, à partir des bibliothèques Faust. Les scripts et les modules produits vont ensemble dans le dépôt ; le script note la version des bibliothèques Faust dont il est parti, ce qui rejoint l'épinglage des bibliothèques (`DOCUMENT-SPEC.md`, « Les bibliothèques Faust sont épinglées »).

# Les versions

**Le dépôt se publie par étiquettes** : `v1`, `v2`… Une étiquette fige un état de la bibliothèque, dont l'index donne les empreintes.

**Chaque version de faustmodular épingle une version de la bibliothèque**, dans un petit fichier du dépôt de l'application :

```json
{ "repository": "orlarey/faustmodular-library", "tag": "v3", "commit": "…" }
```

Poser un module de la bibliothèque donne donc toujours, pour une version donnée de l'application, le même code. Une option, *Suivre la dernière version de la bibliothèque*, lit l'étiquette la plus récente.

**Les scènes ne dépendent pas de l'épinglage.** Une scène enregistrée contient le code de ses modules ; le statut d'une instance se déduit de l'empreinte de son code (`DOCUMENT-SPEC.md`, « Le statut se déduit du contenu ») : un code de la bibliothèque, une ancienne version d'un module de la bibliothèque, ou un code de l'utilisateur. Une nouvelle version de la bibliothèque propose donc de mettre à jour les instances, sans jamais les changer d'elle-même, comme pour les magasins.

**La provenance.** Une ressource porte aujourd'hui la provenance `{ kind: "builtin", path }`, où path est un chemin de `public/faust-modules/`. Elle devient la provenance d'un magasin, `{ kind: "store", store, path, commit }`, avec le dépôt de la bibliothèque et le chemin dans ce dépôt. Les scènes anciennes se lisent par la table de migration, qui fait correspondre les anciens chemins aux nouveaux ; leur statut, lui, ne change pas, puisqu'il dépend du code et non du chemin.

# La livraison

**Une copie de la version épinglée est dans le site.** Au moment de la construction, un script (`scripts/fetch-library.mjs`) télécharge l'étiquette épinglée et la place dans le site construit, à l'emplacement où se trouve aujourd'hui `public/faust-modules/`. Le site reste servi d'une seule origine, il s'ouvre aussi vite qu'aujourd'hui, et il marche hors ligne. Un sous-module git est l'autre possibilité ; un script est plus simple à tenir dans le flux de Vite.

**La mise à jour en direct est une option.** Avec *Suivre la dernière version*, faustmodular lit le magasin comme un autre (`STORE-SPEC.md`, « Lire ») : le manifeste et l'index par `raw.githubusercontent.com`, les modules à la demande, gardés dans le magasin local par leur empreinte. Sans réseau, il revient à la copie livrée.

# Les tests

```tsv
Dépôt	Ce qu'il vérifie
la bibliothèque	chaque module compile, avec au plus 32 entrées et 32 sorties ; ses arités sont figées (un changement d'arité touche les scènes existantes, et se relit explicitement) ; l'index et le catalogue sont à jour ; chaque module a les declare demandés ; les services employés sont dans le manifeste ; les scènes s'ouvrent
faustmodular	les modules natifs et les services, avec de petits modules de test qui lui appartiennent, sans dépendre de la bibliothèque ; un test de contrat, sur la version épinglée : elle se télécharge, son index se lit, et ses services sont tous connus de l'application
```

Le dépôt de la bibliothèque a son intégration continue, avec libfaust, comme les tests actuels de `tests/library/`.

# Dans faustmodular et faustcode

- **Dans faustmodular**, la bibliothèque est le premier magasin de la liste, toujours présent ; on ne peut pas la retirer, mais on peut la masquer dans la recherche. Elle est en lecture seule ; on contribue par une pull request sur son dépôt. Le menu *Modules* garde ses groupes et ses familles, lus dans `catalog.json`.
- **Une nouvelle version de la bibliothèque** se signale comme une mise à jour de magasin : le badge des instances qui ont une version plus récente.
- **Les scènes d'exemple** s'ouvrent par *Fichier ▸ Ouvrir depuis un magasin*, comme celles des autres magasins, et par un lien `?scene=`.
- **Dans faustcode**, la bibliothèque est un dossier monté en lecture seule : on y lit un module, on le copie dans ses documents pour le modifier.

# La migration

1. **Créer le dépôt avec son historique.** Extraire `public/faust-modules/` et ses scripts avec leur historique git (`git subtree split` ou `git filter-repo`), puisque `build-library-index.mjs` retrouve les versions passées des modules dans l'historique.
2. **Réorganiser** : `modules/<Nom>/<Nom>.dsp`, la famille dans `declare function`, `catalog.json` à partir de `library-catalog.json`, et la **table de migration** des anciens chemins vers les nouveaux.
3. **Convertir les scènes d'exemple** de `public/json/` en fichiers `.jfaust` dans `scenes/`.
4. **Déplacer les tests** de `tests/library/` et les scripts de génération ; ajouter le test des services.
5. **Dans faustmodular** : le fichier d'épinglage, `scripts/fetch-library.mjs`, la liste des services, la provenance des ressources et la lecture de la table de migration ; puis retirer `public/faust-modules/` et `public/json/`.
6. **Publier** la première étiquette, `v1`, identique au contenu actuel : les empreintes ne changent pas, et aucune scène ne voit de différence.

# Décisions et points ouverts

Décisions proposées, à valider :

```tsv
Question	Proposition	Raison
Ce qui reste dans l'application	les seuls modules natifs, aujourd'hui l'entrée et la sortie audio	tout module qu'on peut écrire en Faust va dans la bibliothèque, même s'il demande un service
Le lien entre les deux dépôts	des services, reconnus par des métadonnées, et versionnés	l'application ne connaît aucun module par son chemin
Quelle version l'application lit	une étiquette épinglée, copiée dans le site ; la dernière en option	poser un module donne le même code pour une version donnée de l'application ; le site marche hors ligne
La forme du dépôt	celle d'un magasin, avec un catalogue	un seul mécanisme pour la bibliothèque et les magasins des utilisateurs
Les familles	declare function dans chaque module, l'ordre dans catalog.json	un module se range sans dossier de catégorie, comme le prévoit STORE-SPEC.md
La provenance	celle d'un magasin, avec une table de migration des anciens chemins	le statut dépend du code, et ne change pas
```

Points ouverts :

- **Le nom du dépôt**, et son propriétaire : un compte personnel ou une organisation (GRAME).
- **Les modules générés** : les garder dans le dépôt, ou les produire à la construction, à partir de la version épinglée des bibliothèques Faust ?
- **Les scènes d'exemple** : toutes dans le dépôt de la bibliothèque, ou un dépôt de scènes à part, pour les démonstrations et les cours ?

# Phases

```tsv
Phase	Contenu	Ce qu'on peut faire ensuite
1	les services : la liste dans l'application, et la reconnaissance par métadonnées de tout ce qui l'est encore par chemin	la bibliothèque ne dépend plus de son emplacement
2	le dépôt, créé avec son historique ; v1 identique au contenu actuel ; le fichier d'épinglage et la copie à la construction	faustmodular se construit à partir du dépôt, sans changement visible
3	la provenance de magasin et la table de migration ; retrait de public/faust-modules/ et de public/json/	la bibliothèque évolue seule
4	l'option Suivre la dernière version ; la bibliothèque montée dans faustcode	les mises à jour sans nouvelle version de l'application
```
