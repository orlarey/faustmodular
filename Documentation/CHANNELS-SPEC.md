---
title: Les canaux d'un module
subtitle: Un effet à une entrée et une sortie, mis en plusieurs canaux avec + et −
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 30 décembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — un effet mono qui devient stéréo, ou plus, d'un clic.
- **Le modèle** — un module, son nombre de canaux, les règles.
- **Les modules concernés** — une entrée, une sortie, et rien d'autre.
- **Les boutons** — où ils sont, ce qu'ils font aux câbles.
- **Le programme** — ce que Faust compile.
- **Les afficheurs** — une ligne par canal, une seule échelle.
- **Les autres commandes** — copie, rack, code, export, assistant.
- **Le stockage** — un nombre à côté du code.
- **Ce que cela coûte** — le temps d'un clic, la mémoire, le calcul.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions** — les choix retenus.
- **Critères d'acceptation** — ce que les tests vérifient.
:::

# Objet

Un écho a une entrée et une sortie. Pour traiter un son stéréo, il en faut deux, réglés de la même façon. Ici, **un seul module suffit** : un clic sur + lui donne un second canal, donc une prise d'entrée et une prise de sortie de plus.

Les canaux sont indépendants : le canal 2 de la sortie ne dépend que du canal 2 de l'entrée. Les réglages sont communs : un bouton agit sur tous les canaux.

![Un écho à un puis deux canaux, et un module de mesure à deux puis quatre canaux](images/channels.png)

*À gauche, l'écho d'origine, avec le + sous le pointeur. Au centre, l'écho à deux canaux, entre une source stéréo et un module de mesure. À droite, le même module de mesure à quatre canaux.*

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

Un **+** et un **−** sont imprimés sur le module, au centre de la zone des prises, à la hauteur de la première rangée. Ce sont deux traits fins, sans fond ni contour, **de la couleur des graduations** des boutons et des curseurs. Aucun nombre ne les accompagne : les prises sont déjà numérotées.

```tsv
élément	aspect
le signe	9 pixels, trait de 1,2 pixel, espace de 14 pixels entre les deux
au repos	la nuance des petites graduations (encre du module, opacité 0,45)
sous le pointeur	la nuance des grandes graduations (opacité 0,78)
pendant la compilation	pâli (opacité 0,2), sans effet
zone sensible	24 pixels de côté autour de chaque signe
```

```tsv
situation	ce que l'on voit
un seul canal	+ seul
de deux à sept canaux	− et +
huit canaux	− seul
module non concerné	rien
```

Le + garde sa place quand le − apparaît et quand une rangée s'ajoute : on ajoute plusieurs canaux sans bouger le pointeur. Il ne se déplace que dans un module qui a des bargraphes, quand ceux-ci changent la taille du module. Le menu du module a les mêmes commandes, *Ajouter un canal* et *Retirer un canal*.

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

Un bargraphe (`hbargraph`, `vbargraph`) n'est pas un réglage : chaque canal a sa propre valeur.

## Les valeurs

Le compilateur range les bargraphes de même nom dans un groupe de ce nom, où ils s'appellent `1`, `2`, `3`, dans l'ordre des entrées dont ils dépendent. Le bargraphe `Peak/2` est donc celui du canal 2. L'application n'ajoute rien au programme.

**M1 — Les bargraphes communs.** Un bargraphe qui ne dépend pas du son, comme la valeur d'un gain, est le même dans tous les canaux. Faust n'en garde qu'un, et l'application le montre une seule fois.

**M2 — Les bargraphes sans nom.** Faust leur donne à chacun un nom différent. Leur ordre en mémoire donne le canal : d'abord tous ceux du premier, puis ceux du deuxième. L'application les montre tels qu'ils viennent.

## L'affichage

L'interface montre le groupe du compilateur : le nom de la mesure, puis un bargraphe par canal, `1`, `2`, `3`.

**M3 — Une ligne par canal.** Un bargraphe qui porte `[format:compact]` tient sur une ligne : son nom, le bargraphe, sa valeur. Une seule échelle est dessinée, sous le dernier. Cette règle est la même dans les interfaces Qt ; elle est décrite dans *LE-FORMAT-COMPACT* (dépôt faust-migration).

Six modules de la bibliothèque la déclarent : Level, StereoLevel, Value, RMS Level, Spectral Centroid et Zero Crossings. Sans elle, chaque canal a un bargraphe complet, avec son échelle.

## Vérification

Chaque canal reçoit un son différent. La valeur de chaque bargraphe est comparée à celle du module d'un seul canal qui reçoit le même son. Les essais portent sur les 6 modules concernés qui ont des bargraphes et sur 9 programmes écrits pour les cas difficiles, avec 2, 3 et 8 canaux, sans modulation puis avec un réglage modulé, quand il y en a un.

```tsv
bargraphes	règle	justes
nommés	le groupe du compilateur	325 sur 325
sans nom	l'ordre en mémoire	416 sur 416
```

Pour les 75 modules de la bibliothèque, les réglages sont dans tous les cas ceux du module d'un seul canal.

# Les autres commandes

```tsv
commande	effet
copier, dupliquer	la copie a le même nombre de canaux
minimiser, Orbit	sans changement ; les canaux restent
rack	le rack s'adapte à la nouvelle hauteur ; un preset ne contient pas le nombre de canaux
modifier le code	le nombre de canaux est gardé si le nouveau programme convient encore
exporter en Faust	le programme exporté contient les canaux
assistant	l'opération set_channels ; get_module donne le nombre de canaux
```

Si le nouveau code n'a plus une entrée et une sortie, le module revient à un canal, et un message le dit avec le nombre de câbles retirés.

Le nombre de canaux appartient à l'**exemplaire**, comme les modulations. Deux échos de la même scène partagent leur code, et peuvent avoir l'un un canal, l'autre deux.

Une application Faust faite avec le programme exporté montre les bargraphes des canaux dans un groupe au nom de la mesure.

# Le stockage

Le document garde le nombre de canaux du module, s'il est supérieur à 1 :

```json
{ "id": "3", "kind": "faust", "name": "Echo", "inputs": 2, "outputs": 2, "channels": 2 }
```

Un fichier dont un module a plusieurs canaux porte la version 7 du format, et un document la version 8. Une version plus ancienne de l'application les refuse, au lieu d'ouvrir un module sans ses prises. Les autres gardent les versions 6 et 7. Les scènes existantes s'ouvrent sans changement.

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

1. Le mot est **canal**, et non *voix*, qui fait penser à une note.
2. Le maximum est de **8 canaux**. Au-delà, les prises et les bargraphes deviennent trop petits.
3. Un nouveau canal arrive **sans câble**.
4. Les signes + et − sont **toujours visibles** : dans la nuance des graduations, ils font partie du dessin du module, et servent aussi sur un écran tactile.
5. Le regroupement des bargraphes est **déclaré** par leurs métadonnées, avec `[format:compact]`, et non déduit par l'application (M3).

# Critères d'acceptation

- [x] À un canal, le programme compilé est le même qu'avant, à l'octet près.
- [x] Pour les 75 modules, chaque sortie d'un module à 2, 3 et 8 canaux est celle du module d'un seul canal, avec le même son en entrée.
- [x] Pour ces modules, les adresses des réglages sont celles du module d'un seul canal.
- [x] Chaque bargraphe montre la valeur de son canal, avec un son différent dans chacun.
- [x] Un réglage modulé a une seule prise, et la modulation agit dans tous les canaux.
- [x] Ajouter puis annuler rend la scène de départ ; retirer puis annuler rend aussi les câbles.
- [x] Retirer un canal garde les câbles des autres canaux et des modulations.
- [x] Les signes + et − sont absents des modules non concernés, et chacun à sa limite (un canal, huit canaux).
- [x] Une scène à plusieurs canaux est enregistrée, rouverte et exportée, avec le même son.
- [x] Une scène sans canal ajouté est enregistrée comme avant.
- [x] L'assistant change le nombre de canaux, en une étape de l'historique.

```tsv
essais	ce qu'ils vérifient
tests/model/channels.test.ts	le programme, le modèle, les fichiers et les documents
tests/library/channels-1 à 4	les 75 modules, à 2, 3 et 8 canaux : sorties, réglages et bargraphes
tests/export et tests/faust	l'export et les opérations de l'assistant
tests/e2e/channels.test.ts	les signes, les câbles, l'historique, le son, l'enregistrement
```
