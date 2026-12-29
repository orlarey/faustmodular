---
title: Les canaux d'un module
subtitle: Un effet à une entrée et une sortie, mis en plusieurs canaux avec + et −
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 29 décembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — un effet mono qui devient stéréo, ou plus, d'un clic.
- **Le modèle** — un module, son nombre de canaux, les règles.
- **Les modules concernés** — une entrée, une sortie, et rien d'autre.
- **Les boutons** — où ils sont, ce qu'ils font aux câbles.
- **Le programme** — ce que Faust compile.
- **Les afficheurs** — une mesure, un afficheur, une barre par canal.
- **Les autres commandes** — copie, rack, code, export, assistant.
- **Le stockage** — un nombre à côté du code.
- **Ce que cela coûte** — le temps d'un clic, la mémoire, le calcul.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions** — les choix proposés, à valider.
- **Critères d'acceptation** — ce que les tests vérifient.
- **Plan de réalisation** — les étapes, dans l'ordre.
:::

# Objet

Un écho a une entrée et une sortie. Pour traiter un son stéréo, il en faut deux, réglés de la même façon. Ici, **un seul module suffit** : un clic sur + lui donne un second canal, donc une prise d'entrée et une prise de sortie de plus.

Les canaux sont indépendants : le canal 2 de la sortie ne dépend que du canal 2 de l'entrée. Les réglages sont communs : un bouton agit sur tous les canaux.

![Maquette d'un écho à un puis deux canaux, et d'un module de mesure à deux puis quatre canaux](images/channels.png)

*Maquette, faite dans l'application. À gauche, l'écho d'origine et le bouton + sous le pointeur. Au centre, l'écho à deux canaux, entre une source stéréo et un module de mesure. À droite, le même module de mesure à quatre canaux.*

# Le modèle

```adt
Module ::= Module(name, code, channels, params, modulations)   (* channels : de 1 à 8 *)
```

Soit P le programme du module, à une entrée et une sortie, et n son nombre de canaux. Le module calcule `par(i, n, P)`.

**N1 — Le code reste celui d'un canal.** Ajouter ou retirer un canal ne modifie pas le code du module. Le crayon ouvre toujours le programme à une entrée et une sortie.

**N2 — Un canal, rien de changé.** À un canal, le programme compilé est exactement celui d'un module sans cette fonction.

**N3 — Chaque canal est le module.** La sortie k est celle qu'aurait le module d'un seul canal, avec l'entrée k et les mêmes réglages.

**N4 — Les réglages sont communs.** Leurs noms et leurs adresses sont ceux du module d'un seul canal. Valeurs, presets et modulations restent donc valables quand le nombre de canaux change.

**N5 — Une modulation, une prise.** Un signal branché sur un réglage le module dans tous les canaux.

Il découle de N3 que deux canaux qui reçoivent le même son donnent le même son. Un vibrato a la même oscillation à gauche et à droite, et un bruit est identique dans tous les canaux.

# Les modules concernés

Un module peut avoir plusieurs canaux si son programme a **une entrée et une sortie**, sans compter les prises des modulations. Il ne doit déclarer ni `sync`, ni `microphone`, ni `speakers`, ni `display`.

Dans la bibliothèque, 76 modules sur 238 ont une entrée et une sortie. Scope, qui dessine un seul signal (`declare display`), est écarté. Il en reste **75** : échos, filtres, réverbérations, distorsions, mais aussi VCA, VCF, Slew, Quantizer et ADSR.

# Les boutons

Un petit groupe **− n +** est au centre de la zone des prises, à la hauteur de la dernière rangée.

```tsv
situation	ce que l'on voit
un seul canal	le groupe apparaît au survol du module ; − est inactif
deux canaux ou plus	le groupe est toujours visible
huit canaux	+ est inactif
module non concerné	rien
module en cours de compilation	les deux boutons sont inactifs
```

Le menu du module a les mêmes commandes, *Ajouter un canal* et *Retirer un canal*. Elles servent aussi sur un écran tactile, où le survol n'existe pas.

**B1 — Ajouter.** Une entrée et une sortie apparaissent sous les précédentes, sans câble. Les autres câbles ne bougent pas.

**B2 — Retirer.** Le dernier canal disparaît, avec ses câbles.

**B3 — Une étape.** Chaque clic est une étape de l'historique. *Annuler* rend le canal et ses câbles.

**B4 — Le son.** Le module est recompilé pendant que la scène joue. L'ancien calcul laisse la place au nouveau par un fondu, comme pour une modulation. La mémoire du module repart de zéro : la queue d'un écho ou d'une réverbération est coupée.

**B5 — Les noms des prises.** Un nom déclaré (`declare inlets`, `declare outlets`) est suivi du numéro du canal : *audio 1*, *audio 2*. Une prise sans nom porte ce numéro. La couleur des câbles est celle de la sortie du module d'un seul canal.

Lâcher un câble sur le corps d'un module garde sa règle : une source stéréo se branche canal par canal sur un écho à deux canaux.

# Le programme

Pour un écho à deux canaux, l'application compile :

```faust
process = par(c, 2, environment{
<le code du module>
}.process);
```

Faust reconnaît que les réglages des deux copies sont les mêmes, et n'en fait qu'un. Les modulations enveloppent l'ensemble : chacune garde une seule entrée, partagée par tous les canaux.

# Les afficheurs

Une barre de mesure (`hbargraph`, `vbargraph`) n'est pas un réglage : chaque canal a sa propre valeur. Faust garde donc une barre par canal, mais **toutes au même nom et à la même adresse**. Dans le programme WebAssembly, la description de l'interface ne donne alors qu'une seule case de mémoire pour toutes ces barres. La valeur des autres canaux est perdue.

La solution a deux parties : retrouver la valeur de chaque canal, puis la montrer à sa place.

## Retrouver les valeurs

Faust sait placer un circuit derrière un afficheur désigné par son nom, comme pour les modulations. L'application s'en sert pour ajouter, dans chaque canal, une **barre cachée qui porte le numéro du canal** :

```faust
process = par(c, 2,
    ["Peak" : hbargraph("[hidden:1]channel %c bar 0", -70, 0),
     "RMS"  : hbargraph("[hidden:1]channel %c bar 1", -70, 0)
     -> environment{
<le code du module>
}.process]);
```

Le signal traverse la barre cachée sans être modifié. Le code du module n'est pas touché, et la règle vaut aussi pour les barres venues d'une bibliothèque.

**M1 — Le nom.** `channel c bar k` est la barre de rang k du module d'un seul canal, dans le canal c. Les deux numéros partent de 0.

**M2 — Les barres sans nom.** Faust les numérote lui-même, et leurs adresses sont distinctes. Leur ordre en mémoire donne le canal : d'abord toutes celles du premier, puis celles du deuxième. Si leur nombre n'est pas n fois celui du module d'un seul canal, elles sont montrées telles qu'elles viennent.

**M3 — Les barres communes.** Une barre qui ne dépend pas du son, comme la valeur d'un gain, est la même dans tous les canaux. Faust n'en garde qu'une, et l'application montre une seule barre.

## Montrer les valeurs

**M4 — Une mesure, un afficheur.** L'interface est celle du module d'un seul canal : mêmes afficheurs, au même endroit, dans le même ordre. Chacun contient **une barre par canal**, numérotée comme les prises, au-dessus d'une seule échelle.

**M5 — La taille.** Les barres horizontales sont empilées, les verticales sont côte à côte. Leur épaisseur est de 14 pixels jusqu'à deux canaux, 9 jusqu'à quatre et 6 au-delà.

**M6 — La valeur écrite.** Le nombre écrit au-dessus est celui du canal le plus haut. Au survol d'une barre, c'est celui de son canal.

**M7 — Les doublons d'un code.** Un code écrit à la main peut contenir deux barres de même adresse. L'application n'en montre qu'une, et construit l'interface normalement.

## Vérification

Chaque canal reçoit un son différent. La valeur de chaque barre est comparée à celle du module d'un seul canal qui reçoit le même son. Les essais portent sur les 6 modules concernés qui ont des barres, et sur des programmes écrits pour les cas difficiles, avec 2, 3 et 8 canaux.

```tsv
méthode	programmes	barres justes
dans l'ordre des barres de même adresse	11	48 sur 370
barres cachées, et ordre en mémoire pour les barres sans nom	les mêmes et 3 autres	455 sur 455
```

Avec les 76 modules de la bibliothèque, les réglages sont dans tous les cas ceux du module d'un seul canal.

# Les autres commandes

```tsv
commande	effet
copier, dupliquer	la copie a le même nombre de canaux
minimiser, Orbit	sans changement ; les canaux restent
rack	le rack s'adapte à la nouvelle hauteur ; un preset ne contient pas le nombre de canaux
modifier le code	le nombre de canaux est gardé si le nouveau programme convient encore
exporter en Faust	le programme exporté contient les canaux, sans les barres cachées
assistant	l'opération set_channels ; get_module donne le nombre de canaux
```

Si le nouveau code n'a plus une entrée et une sortie, le module revient à un canal, et un message le dit avec le nombre de câbles retirés.

Le nombre de canaux appartient à l'**exemplaire**, comme les modulations. Deux échos de la même scène partagent leur code, et peuvent avoir l'un un canal, l'autre deux.

Dans un programme exporté, une application Faust montre les barres des canaux l'une après l'autre, sous le même nom.

# Le stockage

Le document garde le nombre de canaux du module, s'il est supérieur à 1 :

```json
{ "id": "3", "kind": "faust", "name": "Echo", "inputs": 2, "outputs": 2, "channels": 2 }
```

Une scène dont un module a plusieurs canaux porte la version 7 du format : une version plus ancienne de l'application la refuse, au lieu d'ouvrir un module sans ses prises. Les autres scènes gardent la version 6. Les scènes existantes s'ouvrent sans changement.

# Ce que cela coûte

**Le temps d'un clic** est celui d'une compilation. Voici les mesures sur les 76 modules, avec le compilateur de l'application exécuté dans Node, sur un Mac M1 :

```tsv
module	1 canal	2 canaux	8 canaux
médiane	34 ms	41 ms	77 ms
SpringReverb	0,16 s	0,27 s	1,0 s
Wavefolder	0,42 s	0,79 s	3,2 s
SpectralLevel	0,70 s	1,4 s	5,8 s
```

Un nombre de canaux déjà essayé n'est pas recompilé : l'application garde les programmes compilés.

**Le calcul et la mémoire** des canaux s'ajoutent : huit canaux coûtent au plus huit modules. Echo prend 2 Mo par canal, et Loop 8 Mo.

# Hors périmètre

- **Les modules à plusieurs entrées et sorties en nombre égal**, comme une réverbération stéréo : le même mécanisme ajouterait une paire à la fois.
- **Les modules dont les nombres d'entrées et de sorties diffèrent**, comme un mélangeur, et ceux sans entrée.
- **Un réglage différent par canal**, ou un décalage de l'oscillation entre la gauche et la droite.
- **La polyphonie** : une note par canal, avec sa hauteur et son enveloppe.
- **Un Scope à plusieurs traces.**

# Décisions

Ces choix sont proposés, et restent à valider.

1. Le mot est **canal**, et non *voix*, qui fait penser à une note.
2. Le maximum est de **8 canaux**. Au-delà, les prises et les barres deviennent trop petites.
3. Un nouveau canal arrive **sans câble**.
4. Le groupe − n + n'apparaît **qu'au survol** pour un module à un canal.
5. La valeur écrite au-dessus des barres est **la plus haute** des canaux.
6. Le programme exporté garde les barres en double, sans les barres cachées.

# Critères d'acceptation

- [ ] À un canal, le programme compilé est le même qu'avant, à l'octet près.
- [ ] Pour les 75 modules, chaque sortie d'un module à 2, 3 et 8 canaux est celle du module d'un seul canal, avec le même son en entrée.
- [ ] Pour ces modules, les adresses des réglages sont celles du module d'un seul canal.
- [ ] Chaque barre montre la valeur de son canal, avec un son différent dans chacun.
- [ ] Un réglage modulé a une seule prise, et la modulation agit dans tous les canaux.
- [ ] Ajouter puis annuler rend la scène de départ ; retirer puis annuler rend aussi les câbles.
- [ ] Retirer un canal garde les câbles des autres canaux et des modulations.
- [ ] Les boutons sont absents des modules non concernés.
- [ ] Une scène à plusieurs canaux est enregistrée, rouverte et exportée, avec le même son.
- [ ] Une scène sans canal ajouté est enregistrée comme avant.
- [ ] Un code qui contient deux barres de même adresse s'ouvre, avec son interface entière.
- [ ] L'assistant change le nombre de canaux, en une étape de l'historique.

# Plan de réalisation

1. **Les barres de même adresse** (M7) : l'interface se construit dans tous les cas.
2. **Le modèle** : le nombre de canaux, le programme, le stockage, l'historique, et leurs tests sans interface.
3. **Les boutons**, les prises et le menu du module.
4. **Les afficheurs** à plusieurs barres.
5. **Le reste** : l'export, la modification du code, l'assistant, la documentation.
