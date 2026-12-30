---
title: Le retour de modulation
subtitle: La valeur réelle d'un réglage modulé, montrée par une lumière à la teinte de son câble
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 30 décembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — voir ce que la modulation fait d'un réglage.
- **La lumière** — ce qu'elle montre, lente ou rapide.
- **Le dessin** — le curseur, le bouton rotatif, le capuchon.
- **La couleur** — la teinte du câble.
- **Le programme** — des bargraphes cachés dans le circuit de modulation.
- **Ce que cela coûte** — le calcul, la mémoire, l'affichage.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions** — les choix retenus.
- **Critères d'acceptation** — ce que les tests vérifient.
:::

# Objet

Un câble posé sur un réglage le module : le module n'utilise plus la valeur du curseur, mais une valeur qui bouge autour d'elle. Un bouton poussoir ou une case à cocher modulés montrent déjà la leur : ils s'allument. Ici, **les curseurs et les boutons rotatifs montrent aussi la valeur réellement utilisée**.

Une seule règle guide le dessin : **le neutre pour ce que la main règle, la lumière pour ce que le signal fait**. Le curseur, le trait du bouton et la valeur écrite restent ceux du réglage. Seule la lumière bouge.

![Un filtre dont trois réglages sont modulés, et un quatrième qui ne l'est pas](images/modulation-feedback.png)

*Cutoff et Resonance suivent un LFO, Drive un oscillateur. Level n'a pas de câble : son dessin ne change pas.*

# La lumière

Les positions sont comptées sur la course du réglage, de 0 à 1, avec la même loi que le curseur (`[scale:log]` compris). Soit r la position du réglage, v celle de la valeur réelle, et V l'intervalle qu'elle a parcouru récemment. Chaque bout de V suit la valeur dès qu'elle le dépasse, puis revient vers elle : il l'a rejointe en 150 ms environ.

**L1 — Le segment.** La lumière couvre l'intervalle de min(r, min V) à max(r, max V).

**L2 — Le point.** Un point plus clair marque v. Son opacité est 1 − (max V − min V)/0,25, et au moins 0 : il s'efface quand la valeur va trop vite pour être suivie.

**L3 — Les bornes.** Une position hors de la course est ramenée à son bout.

**L4 — Le silence.** Il n'y a pas de lumière quand le module ne calcule pas : le son de la scène est arrêté, ou le rack du module l'est.

Une seule règle suffit ainsi aux deux cas. Un LFO lent donne un segment qui part du réglage et dont le point suit la valeur, avec une courte traînée quand elle revient. Un oscillateur donne une bande fixe, sans point : toute la zone parcourue. Si le signal est constant, le segment est fixe et son point aussi.

![Les cinq états d'un bouton rotatif et d'un curseur](images/modulation-feedback-states.png)

*Le réglage est le même partout : 0,40.*

# Le dessin

Le dessin de modulation apparaît quand le réglage reçoit sa première modulation, et disparaît avec la dernière. Il ne déplace rien : le réglage garde sa taille, sa place et sa zone sensible.

```tsv
partie	sans modulation	avec modulation
curseur	une fente grise de 3 px	une fente sombre de 4,6 px, la lumière dedans (2,4 px)
bouton rotatif	les graduations autour du bouton	un anneau sombre de 2,8 px contre le bouton, la lumière dedans (1,7 px), les graduations autour de l'anneau
capuchon du curseur	son trait blanc	le trait blanc, et un trait de lumière à la place de v tant qu'elle est dessous
```

Le trait du capuchon rend visible une modulation faible, que le capuchon cacherait. Pour une modulation rapide, il marque les bouts de la bande qui sont sous le capuchon.

**Pendant le réglage de la dose**, sur la prise de modulation, l'étendue que le signal peut atteindre est montrée en transparence dans la fente ou dans l'anneau. Elle disparaît quand la prise est relâchée.

# La couleur

**Tout ce qui parle d'une modulation a la teinte de son câble** : la lumière du réglage, et la dose sur la prise de modulation, c'est-à-dire son arc de profondeur et son symbole. On voit quel signal agit sur quel réglage, et de combien, même quand les câbles se croisent. Les teintes sont plus vives que celles des câbles, pour se détacher du fond sombre.

![Les six teintes](images/modulation-feedback-hues.png)

```tsv
signal	câble	lumière et dose
audio	#f2c500	#ffd21f
contrôle	#2f7fd8	#4b9bf5
porte	#d9402f	#ff5a48
horloge	#3aa520	#58d03c
hauteur	#7b8589	#cfdbe2
plusieurs types sur la même prise	chacun le sien	#ffb028, un ambre réservé à ce cas
```

L'étendue possible, montrée pendant le réglage de la dose, a la même teinte. Le reste de l'arc de profondeur, au-delà de la dose, est la même teinte assombrie.

La teinte suit le câble dès qu'il change de type ou qu'un autre s'ajoute, sans recompilation. L'information est dans la position ; la couleur ne fait que la préciser. Une personne qui distingue mal les couleurs ne perd donc que le nom de la source.

Les boutons poussoirs et les cases gardent leur lumière actuelle : la main les allume aussi.

# Le programme

La modulation remplace déjà le réglage w par un circuit de w et du signal m. La sortie de ce circuit est la valeur réelle. Trois bargraphes cachés la rapportent à l'interface, avec les deux bouts de l'intervalle V :

```faust
["Cutoff" : ((_, u : \(w, u).(…) : max(min) : min(max))
    <: attach(_, (_ <: valeur, (low : bas), (high : haut) :> _))
       with { back = ba.tau2pole(0.05); low(x) = …; high(x) = …; })
 -> environment{ … }.process]
```

```tsv
bargraphe	métadonnées	ce qu'il rapporte
valeur	[driven:Cutoff][hidden:1]	la valeur réelle
bas	[driven:Cutoff][extent:low][hidden:1]	le bout bas de V
haut	[driven:Cutoff][extent:high][hidden:1]	le bout haut de V
```

L'interface ne reçoit qu'une soixantaine de valeurs par seconde. À elle seule, elle ne connaîtrait pas l'étendue d'un son : un oscillateur à 500 Hz lui donnerait presque toujours la même valeur. C'est donc le programme qui suit les extrêmes, échantillon par échantillon, avec une constante de temps de 50 ms.

- Tous les modes de modulation ont ces bargraphes, sauf le pilotage, celui des boutons et des cases, qui n'a que la valeur. En mode linéaire, où une fréquence peut devenir négative, ses bornes sont −max et max.
- Les bargraphes sont **à côté** du signal (`attach`), et non sur son chemin : le son est le même, échantillon par échantillon. Il arrive que le compilateur y change l'ordre d'une addition, ce qui modifie le dernier bit : 1 programme sur les 302 de la bibliothèque, avec un écart de 2·10⁻⁹.
- Un module à plusieurs canaux n'a pas plus de bargraphes qu'un autre, puisque ses canaux partagent la modulation.
- Aucun module de la bibliothèque n'est modifié. Un module sans modulation a le même programme qu'avant.
- Les bargraphes ne portent pas le nom du réglage : le compilateur refuse un réglage et un bargraphe qui ont la même adresse.
- Dans un programme exporté, les bargraphes sont présents et cachés. Une application Qt pourra donc y lire la même lumière ; seule la teinte du câble devra être ajoutée au programme.

Rien n'est ajouté aux fichiers : la lumière ne dépend que des modulations et des câbles. Un module enregistré déjà compilé par une version antérieure n'a pas ces bargraphes ; il fonctionne, sans lumière, jusqu'à sa prochaine compilation.

# Ce que cela coûte

Mesures faites avec vingt réglages modulés, sur un Mac M1, dans Node.js pour le calcul et dans Chromium sans fenêtre pour l'affichage.

```tsv
ce qui est mesuré	sans la lumière	avec	par réglage
calcul d'une seconde de son	3,6 ms	6,7 ms	0,16 ms, soit 0,016 % du temps réel
code WebAssembly	17 068 octets	35 784 octets	940 octets
temps de la page, les vingt lumières en mouvement	20,7 %	27,6 %	0,35 % du fil principal
```

Un réglage n'est redessiné que si sa lumière a changé et s'il est visible, au plus trente fois par seconde.

# Hors périmètre

- Les réglages dont le nom contient « / » (« Dry/Wet Mix ») : Faust y lit un chemin de groupes, et leur modulation n'a pas d'effet.
- Les menus, les boutons radio et les cases numériques : ils n'ont pas de course où placer une lumière.
- L'interface Orbit, dont les points représentent deux réglages à la fois.
- Un bargraphe que l'auteur d'un module lierait lui-même à un réglage, pour montrer une valeur lissée par exemple. La métadonnée serait alors commune à Qt et au web.

# Décisions

La teinte du câble pour la lumière et pour la dose, le trait sur le capuchon, l'anneau fin avec les graduations autour. Et aussi :

1. La traînée dure 150 ms environ.
2. L'ambre quand des câbles de types différents arrivent sur la même prise.
3. L'étendue possible montrée seulement pendant le réglage de la profondeur.
4. Les boutons poussoirs et les cases gardent leur lumière actuelle.
5. Les menus, les boutons radio, les cases numériques et l'Orbit attendent une autre version.

# Critères d'acceptation

- [x] Pour chaque mode de modulation, la valeur rapportée est celle que le module utilise, et le son est celui du circuit sans bargraphe.
- [x] Tous les réglages modulables de la bibliothèque se compilent avec leurs bargraphes, avec un et deux canaux.
- [x] Un signal constant, un LFO lent et un oscillateur donnent le segment et le point des règles L1 à L4.
- [x] La lumière et la dose ont la teinte du câble, et la suivent quand un câble est ajouté, retiré ou changé.
- [x] Un réglage sans modulation a la même image qu'avant, au pixel près ; la modulation ne déplace aucun réglage.
- [x] La lumière s'éteint quand la scène ou le rack s'arrête, et avec la dernière modulation.
- [x] Le temps de calcul et le temps d'affichage sont mesurés sur une scène de vingt réglages modulés, avant et après.
