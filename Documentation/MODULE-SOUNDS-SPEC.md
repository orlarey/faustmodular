---
title: Les sons d'un module
subtitle: Réponses impulsionnelles et échantillons associés aux modules, pour une réverbération à convolution
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 27 décembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — une réverbération à convolution, et les fichiers dont elle a besoin.
- **Le modèle** — un son, ses noms, la ressource et l'instance ; les règles.
- **Dans le code Faust** — convolve, soundfile, et la longueur déclarée.
- **La longueur suit la réponse** — le module recompilé, ce que cela coûte.
- **Charger un son** — lire, vérifier, décoder à sa fréquence, donner au module.
- **Les gestes** — choisir, déposer, restaurer, appliquer à toutes les instances.
- **Le stockage** — les sons par empreinte, le document, la collecte.
- **L'échange** — le fichier exporté, les magasins, l'export en Faust, faustcode.
- **Les modules livrés** — la réverbération à convolution, ses réponses et leurs licences.
- **L'étape suivante : la réverbération hybride** — la salle pour le début, un réseau de retards pour la queue.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions à valider** — les choix proposés.
- **Critères d'acceptation** — ce que les tests vérifient.
- **Plan de réalisation** — les étapes, dans l'ordre.
:::

Ce document complète `SCENE-RESOURCES-SPEC.md` (les ressources et leurs instances), `DOCUMENT-SPEC.md` (le stockage) et `STORE-SPEC.md` (les magasins).

# Objet

Une réverbération à convolution filtre le signal par la **réponse impulsionnelle** d'une salle : un fichier audio de quelques secondes. Le code Faust du module ne contient pas ce fichier. Il faut donc que faustmodular sache **quels sons** un module emploie, **où** ils sont, et qu'il les **transporte** avec la scène. Un module qui joue des échantillons (`soundfile`) a le même besoin.

La règle tient en une phrase : **le code Faust nomme les sons, la scène dit quel fichier porte chaque nom.**

Le mot *ressource* désigne déjà le code d'un module dans une scène. Ce document appelle **son** un fichier audio employé par un module.

# Le modèle

```adt
Sound    ::= Sound(sha1, type, channels, rate, frames, label, origin)
Origin   ::= Builtin(path)                 (* livré avec faustmodular *)
           | Store(store, path, commit)    (* un fichier d'un magasin, à ce commit *)
           | Personal                      (* déposé par l'utilisateur *)
Resource ::= Res(name, code, provenance, sounds)     (* sounds : nom → Sound *)
Instance ::= Inst(id, resource, …, sounds)           (* sounds : les remplacements, nom → Sound *)
```

**S1 — Les noms.** Les noms de sons d'un module sont ceux que son code écrit dans l'`url` de ses éléments `convolve` et `soundfile`. Un nom est un nom de fichier (`hall.flac`). Une adresse complète (`https://…`) n'est pas un nom : faustwasm la charge lui-même, comme aujourd'hui pour le module lecteur.

**S2 — La résolution.** Le son d'un nom est celui de l'instance si elle en a un, sinon celui de sa ressource.

**S3 — L'identité.** Un son est identifié par le SHA-1 de ses **octets**. Dix modules qui emploient la même salle partagent un seul fichier.

**S4 — Un son absent.** Un nom sans son, ou dont le fichier est introuvable, est joué comme du silence. Le module porte un signe visible, et son panneau *Sons* dit quel nom manque. Le reste du module fonctionne.

**S5 — Les valeurs.** Le numéro de la réponse choisie est une valeur de paramètre de l'instance, à l'adresse de l'élément (`/Reverb/Hall`). Il est enregistré, annulé et rétabli comme les autres.

**S6 — L'historique.** Changer un son est une étape de l'historique. L'état enregistré contient les empreintes, jamais les fichiers.

# Dans le code Faust

```faust
import("stdfaust.lib");
declare name "Reverb";
declare soundLength "LENGTH";

LENGTH = 96000;
wet = hslider("[1]Wet", 0.3, 0, 1, 0.01) : si.smoo;

hall = convolve("[0]Hall[url:{'hall.flac';'plate.flac'}]", 2, LENGTH);
process = _,_ <: (_,_), hall
        : par(i, 2, *(1 - wet)), par(i, 2, *(wet)) :> _,_;
```

- `convolve("…", N, M)` a N canaux et M coefficients par canal. Ses fichiers sont ses réponses, dans l'ordre du menu.
- Le canal c lit le canal c modulo C d'un fichier qui en a C : une réponse mono sert aux deux canaux d'un module stéréo.
- `declare soundLength "LENGTH"` nomme la définition qui donne M. faustmodular peut alors l'adapter à la réponse. Le programme reste un programme Faust ordinaire, avec 96 000 pour valeur hors de faustmodular.

# La longueur suit la réponse

Le compilateur découpe la convolution et répartit ses FFT dans le temps d'après M : M est donc fixé à la compilation. faustmodular compile dans le navigateur, et choisit M quand il connaît la réponse.

**Le code effectif.** L'enveloppe du module reçoit une substitution explicite de Faust. Le code de l'utilisateur, et donc son empreinte, ne changent pas :

```faust
process = vgroup("Reverb",environment{
<code de l'utilisateur>
}[LENGTH = 142336;].process);
```

**Le choix de M.** Pour une instance, à la fréquence f du contexte audio :

1. la durée retenue d'une réponse s'arrête à son dernier échantillon non nul ;
2. M est la plus grande durée, en échantillons à f, des réponses de l'élément, arrondie au multiple supérieur de 1 024 ;
3. M est plafonné à 480 000, soit 10 s à 48 kHz.

Une réponse plus longue que le plafond est coupée, avec un fondu, et le panneau *Sons* l'indique (« coupée à 10 s »). Un module sans `declare soundLength` garde sa propre longueur, et le panneau l'indique de même.

**Ce que cela coûte.** Le module ci-dessus, avec une seule réponse, faustwasm 0.25.1-exp.2, Node 22, Mac M1, 48 kHz ; une seule mesure par ligne, à titre indicatif.

```tsv
M	durée	compilation	état d'une instance	une réponse préparée	part d'un cœur
24 000	0,5 s	0,09 s	0,8 Mo	0,4 Mo	2,0 %
48 000	1 s	0,12 s	1,5 Mo	0,9 Mo	2,4 %
96 000	2 s	0,15 s	2,9 Mo	1,7 Mo	2,1 %
240 000	5 s	0,35 s	6,6 Mo	4,1 Mo	2,7 %
480 000	10 s	0,55 s	13,1 Mo	8,2 Mo	3,0 %
```

La charge dépend peu de la longueur. La mémoire lui est proportionnelle, et chaque réponse du menu compte : un module livré a au plus huit réponses.

# Charger un son

1. **Lire** les octets : dans le stockage local s'ils y sont, sinon à l'adresse de l'origine.
2. **Vérifier** leur SHA-1. Des octets différents sont refusés : c'est un son absent (S4).
3. **Décoder à la fréquence du fichier.** Le navigateur décode à la fréquence du contexte et ne dit pas celle du fichier. Or une réponse rééchantillonnée doit être corrigée du rapport des deux fréquences : sans cela, un fichier à 48 kHz joué à 96 kHz sort 6 dB trop fort. faustmodular lit donc la fréquence dans l'en-tête du fichier, et le décode dans un `OfflineAudioContext` de cette fréquence. Le WAV est décodé par faustwasm, qui la garde.
4. **Donner** les échantillons à faustwasm, sous leur nom (`FaustMonoDspGenerator.addSoundfiles`), avant de créer le nœud. faustwasm rééchantillonne les réponses, corrige leur amplitude et les prépare.

Deux instances de même code peuvent avoir des sons différents : chacune a donc sa propre table de sons, même si leur code compilé est partagé.

**Les formats** : WAV et FLAC. Ce sont des formats sans perte dont l'en-tête donne la fréquence. Le fichier est gardé tel quel.

**Changer de son.** Passer d'une réponse du menu à une autre écrit une valeur dans le module, sans le recréer. Un nouveau fichier recrée le nœud, avec le fondu qui sert déjà aux changements de code (`ModuleClass.replaceDSP`).

# Les gestes

- **Choisir** : l'élément `convolve` est affiché comme un menu de ses réponses, à sa place dans l'interface du module. Le libellé d'une réponse est le nom de son fichier, sans extension.
- **Déposer** un fichier WAV ou FLAC sur un module :
  - s'il a un seul élément à sons, le fichier remplace la réponse choisie, pour **cette instance** ;
  - s'il en a plusieurs, chacun s'éclaire pendant le glisser, et l'on dépose sur celui que l'on veut ;
  - s'il n'en a aucun, un message le dit, et rien ne change.
- **Le panneau *Sons…*** (menu du module) liste les noms : le fichier, sa durée, ses canaux, sa fréquence, son origine, et ce qui ne va pas (absent, coupé). Pour chacun : *Remplacer…*, *Restaurer*, *Télécharger*.
- **Restaurer** revient au son de la ressource.
- **Appliquer à toutes les instances** fait du son de cette instance celui de la ressource (SCENE-RESOURCES-SPEC, R4).

Dupliquer ou copier une instance copie ses remplacements. *Rendre unique* copie les sons de la ressource avec elle.

# Le stockage

```tree
faustmodular
  sounds
    <sha1>.flac
    <sha1>.wav
```

Les fichiers de `sounds/` sont partagés par tous les documents.

- `FileStore` reçoit deux méthodes pour les octets, `readBytes` et `writeBytes`. Un son est écrit avant le document qui le désigne.
- **Sans OPFS**, le stockage de repli ne garde que quelques mégaoctets. Les sons déposés restent alors en mémoire, le temps de la session, et un message conseille d'exporter la scène.
- **La collecte** suit la règle des codes (DOCUMENT-SPEC, « Collecte des codes inutilisés ») : un son est vivant s'il est désigné par un document, une version d'un module utilisateur, la corbeille ou l'historique ouvert.

**Le document** passe au format 6. Une ressource et une instance reçoivent un champ `sounds`, absent quand il est vide :

```json
"sounds": {
  "hall.flac": {
    "sha1": "…", "type": "audio/flac",
    "channels": 2, "rate": 48000, "frames": 142310,
    "label": "Grande salle",
    "origin": { "kind": "builtin", "path": "sounds/hall.flac" }
  }
}
```

# L'échange

**Le fichier exporté** (`.jfaust`) ajoute une table `sounds`, par empreinte :

```tsv
origine du son	dans le fichier exporté
Builtin	son empreinte et son chemin
Store	son empreinte, son magasin, son chemin et son commit
Personal	son empreinte et ses octets, en base64
```

Un son personnel est donc inclus : le destinataire entend la même chose. Une réponse stéréo de 3 s pèse environ 0,3 Mo en FLAC, et un tiers de plus en base64. *Exporter* propose d'inclure **tous** les sons, pour une archive autonome, et annonce la taille au-delà de 10 Mo. Une scène sans sons garde le format actuel, que les versions précédentes savent lire.

**Les magasins.** Publier un module publie ses sons dans son dossier, `modules/<Nom>/sounds/<nom>`, dans le même commit. Leur origine devient `Store`. Avant de publier un son personnel, faustmodular rappelle qu'il devient public et demande si l'on a le droit de le diffuser.

**L'export en Faust** produit une archive : le programme, et un dossier avec ses sons. Deux modules qui donnent le même nom à deux sons différents reçoivent des noms distincts. La longueur M retenue est écrite dans le programme.

**faustcode** édite le code d'une ressource sans ses sons. Un champ `sounds` dans le message `open-resource` lui donne les empreintes ; il lit les fichiers dans `faustmodular/sounds/`, de même origine.

# Les modules livrés

**La réverbération à convolution** (`Reverb`) a deux entrées, deux sorties, un menu de réponses, un pré-délai, un dosage du son direct et du son réverbéré, et un gain. Elle est fidèle : la réponse entière est convoluée, sans modification.

Les réponses livrées ont chacune une fiche : auteur, source, licence, lieu. Leur licence doit permettre la redistribution et la modification. Elles sont en FLAC, à 48 kHz, et leur somme reste sous 5 Mo. Elles sont chargées à la première utilisation du module, et non au démarrage.

# L'étape suivante : la réverbération hybride

Une longue queue de réverbération est dense et presque aléatoire. La réverbération hybride la remplace par un réseau de retards bouclés (FDN), et garde la convolution pour le début, qui donne son caractère à la salle.

```mermaid
flowchart LR
    x[entrée] --> E["convolution<br>début de la réponse"]
    x --> T["convolution<br>raccord"]
    T --> F["réseau de retards<br>bouclés"]
    E --> S((+))
    F --> S
    S --> y[sortie]
```

- **Le début** : la réponse jusqu'à un instant Tc (0,2 à 0,5 s), avec un fondu de sortie.
- **Le raccord** : un court morceau de la réponse autour de Tc, avec un fondu d'entrée, excite le réseau. La queue naît ainsi de la salle elle-même, sans rupture de timbre.
- **La queue** : le réseau, avec une décroissance par bande de fréquences (`re.fdnrev0`).
- **L'analyse** : faustmodular mesure sur la réponse d'origine la durée de décroissance de chaque bande, par l'intégrale de Schroeder, et le niveau de chaque bande en Tc. Il les donne au module comme il lui donne M, par substitution.

Son intérêt est musical : **la durée devient un bouton**, qui multiplie les décroissances mesurées, de la salle réelle jusqu'à une queue très longue. À durée 1, la queue du réseau doit rester à moins de 1 dB de celle de la réponse, bande par bande.

Une simple réinjection de la sortie de la convolution vers son entrée ne donne pas ce résultat. Sa stabilité impose un gain de boucle inférieur à l'inverse du plus haut pic de la réponse en fréquence, ce qui éteint vite presque toutes les autres fréquences, et chaque tour convolue la salle avec elle-même.

# Hors périmètre

- Enregistrer une réponse dans faustmodular (balayage et déconvolution).
- Éditer un son : couper, normaliser, inverser.
- Les formats avec perte (MP3, Opus) pour les réponses.
- Remplacer une réponse sans recréer le nœud.
- Les sons d'un module polyphonique, un par note.

# Décisions à valider

1. **Un fichier déposé change l'instance**, pas la ressource. C'est l'inverse d'un fichier `.dsp` déposé, qui change le code de toutes les instances : un son se règle comme un paramètre.
2. **Un son personnel est inclus** dans le fichier exporté.
3. **`declare soundLength`** nomme la définition à adapter ; sans lui, la longueur du module est respectée.
4. **Le plafond est de 10 s** à 48 kHz.
5. **WAV et FLAC seulement**, gardés tels quels.
6. **Une seule réverbération livrée** dans cette version, l'hybride venant ensuite comme un second module.
7. **Le choix des réponses livrées** : à enregistrer, à synthétiser, ou à prendre dans une collection dont la licence convient. Il reste ouvert.

# Critères d'acceptation

- [ ] Une réponse faite d'une impulsion de 0,5 au début et de 0,25 à la fin ressort exactement, à 48 kHz, en WAV et en FLAC.
- [ ] Un même fichier à 48 kHz donne le même niveau, à 0,1 dB près, dans des contextes à 44,1, 48 et 96 kHz, en WAV et en FLAC.
- [ ] Déposer une réponse de 5 s sur une réverbération de 2 s : le module est recompilé, et le dernier échantillon de la réponse est entendu. Le code de la ressource garde son empreinte.
- [ ] Deux instances de la même ressource, une réponse déposée sur l'une : l'autre ne change pas, même si leur code compilé est partagé.
- [ ] Annuler et rétablir un dépôt : le son, le menu et la longueur suivent.
- [ ] Changer de réponse dans le menu ne recrée pas le nœud, et le choix est enregistré.
- [ ] Une scène avec un son personnel, exportée puis ouverte dans un navigateur vierge, donne les mêmes échantillons au rendu hors ligne.
- [ ] Un son absent, ou dont l'empreinte est fausse : le module reste, le signe apparaît, le reste de la scène joue.
- [ ] La collecte supprime un son qui n'est plus désigné, et garde ceux de la corbeille et de l'historique ouvert.
- [ ] Un document de format 5 s'ouvre sans changement. Une scène sans sons s'exporte dans le format actuel.
- [ ] L'export en Faust d'une scène à convolution se compile avec `-lang ocpp`, et ses sons sont dans l'archive.

# Plan de réalisation

1. **Le modèle et le stockage** : les sons (`model/Sounds.ts`, pur, testé), `readBytes` et `writeBytes`, le format 6, la collecte.
2. **Le chargement** : la fréquence du fichier, le décodage, la table de sons d'une instance, la longueur par substitution.
3. **La réverbération livrée**, avec son menu de réponses.
4. **Les gestes** : le dépôt, le panneau *Sons…*, *Restaurer*, *Appliquer à toutes les instances*, l'historique.
5. **L'échange** : le fichier exporté, puis les magasins, l'export en Faust et faustcode.
6. **La réverbération hybride**, après une écoute comparée avec la première.

Les étapes 1 à 3 suffisent pour livrer une réverbération à convolution. Elles demandent un faustwasm qui compile `convolve` (`@orlarey/faustwasm` 0.25.1-exp.2 ou plus récent).
