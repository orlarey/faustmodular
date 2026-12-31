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
- **La lumière** — le minimum, le maximum et la valeur courante.
- **Le dessin** — le curseur, le bouton rotatif, le capuchon.
- **La couleur** — la teinte du câble.
- **L'arc** — du dernier creux au dernier sommet de la valeur.
- **Le programme** — un bargraphe caché dans le circuit de modulation.
- **Ce que cela coûte** — le calcul, la mémoire, l'affichage.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions** — les choix retenus.
- **Critères d'acceptation** — ce que les tests vérifient.
:::

# Objet

La lumière permet d'**estimer la modulation appliquée à un réglage**, en voyant sa valeur minimale, sa valeur maximale et sa valeur courante.

Un câble posé sur un réglage le module : le module n'utilise plus la valeur du curseur, mais une valeur qui bouge autour d'elle. Un bouton poussoir ou une case à cocher modulés montrent déjà la leur : ils s'allument. Ici, **les curseurs et les boutons rotatifs montrent aussi la valeur réellement utilisée**.

Une seule règle guide le dessin : **le neutre pour ce que la main règle, la lumière pour ce que le signal fait**. Le curseur, le trait du bouton et la valeur écrite restent ceux du réglage. Seule la lumière bouge.

![Un filtre dont trois réglages sont modulés, et un quatrième qui ne l'est pas](images/modulation-feedback.png)

*Cutoff et Resonance suivent un LFO, Drive un oscillateur. Level n'a pas de câble : son dessin ne change pas.*

# La lumière

Les positions sont comptées sur la course du réglage, de 0 à 1, avec la même loi que le curseur (`[scale:log]` compris). Soit r la position du réglage, v celle de la valeur réelle, et V l'arc : l'intervalle entre le minimum et le maximum de la valeur, défini à la section suivante.

**L1 — Le segment.** La lumière couvre l'intervalle de min(r, min V) à max(r, max V).

**L2 — Le point.** Un point plus clair marque v. Son opacité est 1 − d/0,25, et au moins 0, où d est la largeur parcourue pendant les 50 dernières millisecondes : il s'efface quand la valeur va trop vite pour être suivie.

**L3 — Les bornes.** Une position hors de la course est ramenée à son bout.

**L4 — Le silence.** Il n'y a pas de lumière quand le module ne calcule pas : le son de la scène est arrêté, ou le rack du module l'est.

Un LFO lent donne un segment fixe, dont le point va d'un bout à l'autre. Un oscillateur donne le même segment, sans point. Si le signal est constant, le segment va du réglage à la valeur, et le point est à son bout.

![Les cinq états d'un bouton rotatif et d'un curseur](images/modulation-feedback-states.png)

*Le réglage est le même partout : 0,40.*

# L'arc

Une modulation monte, tourne, descend, tourne. **L'arc va du dernier creux au dernier sommet** : il est trouvé en un cycle, quelle que soit la période, et ne bouge plus tant que le signal reste le même.

**A1 — Les tournants.** La valeur tourne quand elle est revenue d'au moins 10 % de la largeur de l'arc. Un tremblement plus petit ne compte pas. Quand l'arc est très étroit, le seuil est 0,1 % de la course.

**A2 — Les trois dernières secondes.** L'arc couvre aussi tout ce que la valeur a parcouru dans ce temps. Une valeur qui dépasse l'arc l'agrandit aussitôt.

**A3 — Le geste.** L'arc repart de la valeur courante quand l'utilisateur change la position du réglage, la dose ou les câbles. Pendant le geste et 0,3 s après, le temps que la dose lissée arrive à sa valeur, il couvre seulement les 60 dernières millisecondes.

**A4 — Le repos.** Quand la valeur ne bouge plus pendant 12 s, les tournants sont oubliés et l'arc se referme. Les notes d'une enveloppe peuvent donc être espacées de 10 s sans que l'arc bouge.

Une valeur qui n'est pas un nombre est ignorée. La première valeur n'est pas un tournant.

```tsv
signal	ce que l'arc montre
LFO, créneau, dents de scie, du plus lent au plus rapide	du minimum au maximum, sans bouger
enveloppe répétée	du repos au sommet, entre les notes aussi
LFO lent avec un tremblement de 5 %	les bornes du LFO
suite de notes au hasard	les dernières notes : les bouts bougent quand l'étendue change
signal dont l'amplitude diminue	la nouvelle étendue, après un ou deux cycles et au moins 3 s
```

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

La modulation remplace déjà le réglage w par un circuit de w et du signal m. La sortie de ce circuit est la valeur réelle. Un bargraphe caché la rapporte à l'interface :

```faust
["Cutoff" : ((_, u : \(w, u).(…) : max(min) : min(max))
    <: attach(_, hbargraph(
         "[driven:Cutoff][hidden:1]driven Cutoff", min, max)))
 -> environment{ … }.process]
```

Le bargraphe est écrit une fois par bloc de 128 échantillons, avec la dernière valeur du bloc. L'interface reçoit un rapport tous les six blocs, soit une soixantaine par seconde. Chaque rapport contient la valeur, et la plus petite et la plus grande des six blocs : `setOutputParamHandler((adresse, valeur, { min, max }) => …)`. L'arc est calculé par l'interface (`ModulationExtent`, dans `src/model/ModulationLight.ts`).

- Tous les modes de modulation ont ce bargraphe. En mode linéaire, où une fréquence peut devenir négative, ses bornes sont −max et max.
- Le bargraphe est **à côté** du signal (`attach`), et non sur son chemin : le son est le même, échantillon par échantillon. Il arrive que le compilateur y change l'ordre d'une addition, ce qui change l'arrondi : 3 programmes sur les 302 de la bibliothèque (Crybaby avec un et deux canaux, Vocoder), avec un écart de 1,5·10⁻⁸ au plus, qui disparaît en double précision.
- **La limite** : un son dont la fréquence est un multiple exact de celle des blocs (375 Hz à 48 kHz) a toujours la même valeur à la fin d'un bloc. L'arc ne le voit pas bouger. À 500 ou 1 000 Hz, trois valeurs seulement sont vues, et l'arc peut être plus étroit que la modulation, d'un quart au plus.
- Un module à plusieurs canaux n'a pas plus de bargraphes qu'un autre, puisque ses canaux partagent la modulation.
- Aucun module de la bibliothèque n'est modifié. Un module sans modulation a le même programme qu'avant.
- Les bargraphes ne portent pas le nom du réglage : le compilateur refuse un réglage et un bargraphe qui ont la même adresse.
- Dans un programme exporté, les bargraphes sont présents et cachés. Une métadonnée de plus, `[signal:…]`, y donne la nature du signal (`audio`, `control`, `gate`, `clock`, `pitch`, ou `mixed` pour des câbles de natures différentes). Une application Qt montre donc la même lumière, avec les mêmes règles et la même teinte.

Rien n'est ajouté aux fichiers : la lumière ne dépend que des modulations et des câbles. Un module enregistré déjà compilé par une version antérieure n'a pas ces bargraphes ; il fonctionne, sans lumière, jusqu'à sa prochaine compilation.

# Ce que cela coûte

Mesures faites avec vingt réglages modulés, sur un Mac M1, dans Node.js pour le calcul et dans Chromium sans fenêtre pour l'affichage.

```tsv
ce qui est mesuré	sans la lumière	avec	par réglage
calcul d'une seconde de son	3,7 ms	4,0 ms	0,02 ms, soit 0,002 % du temps réel
code WebAssembly	17 472 octets	22 587 octets	256 octets
temps de la page, les vingt lumières en mouvement	20,3 %	27,4 %	0,36 % du fil principal
```

Un réglage n'est redessiné que si sa lumière a changé et s'il est visible, au plus trente fois par seconde.

# Hors périmètre

- Les réglages dont le nom contient « / » (« Dry/Wet Mix ») : Faust y lit un chemin de groupes, et leur modulation n'a pas d'effet.
- Les menus, les boutons radio et les cases numériques : ils n'ont pas de course où placer une lumière.
- L'interface Orbit, dont les points représentent deux réglages à la fois.
- Un bargraphe que l'auteur d'un module lierait lui-même à un réglage, pour montrer une valeur lissée par exemple. La métadonnée serait alors commune à Qt et au web.

# Décisions

La teinte du câble pour la lumière et pour la dose, le trait sur le capuchon, l'anneau fin avec les graduations autour. Et aussi :

1. Un seul bargraphe par réglage modulé ; le minimum et le maximum sont trouvés par l'interface (A1 à A4).
2. L'ambre quand des câbles de types différents arrivent sur la même prise.
3. L'étendue possible montrée seulement pendant le réglage de la profondeur.
4. Les boutons poussoirs et les cases gardent leur lumière actuelle.
5. Les menus, les boutons radio, les cases numériques et l'Orbit attendent une autre version.

# Critères d'acceptation

- [x] Pour chaque mode de modulation, la valeur rapportée est celle que le module utilise, et le son est celui du circuit sans bargraphe.
- [x] Tous les réglages modulables de la bibliothèque se compilent avec leurs bargraphes, avec un et deux canaux.
- [x] Un signal constant, un LFO lent et un oscillateur donnent le segment et le point des règles L1 à L4.
- [x] L'arc d'un LFO, de 0,05 Hz à 3 000 Hz, couvre 99 % de la modulation et ne bouge plus (A1, A2) ; il suit une amplitude qui change, un geste (A3) et le repos (A4).
- [x] La lumière et la dose ont la teinte du câble, et la suivent quand un câble est ajouté, retiré ou changé.
- [x] Un réglage sans modulation a la même image qu'avant, au pixel près ; la modulation ne déplace aucun réglage.
- [x] La lumière s'éteint quand la scène ou le rack s'arrête, et avec la dernière modulation.
- [x] Le temps de calcul et le temps d'affichage sont mesurés sur une scène de vingt réglages modulés, avant et après.
