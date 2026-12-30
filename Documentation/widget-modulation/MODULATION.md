---
title: La modulation de widgets
subtitle: Référence de faustmodular 3.79 — le choix du mode, les formules, les circuits, les ports, l'écriture des modules
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 30 décembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Le principe** — un câble relâché sur un widget.
- **Le choix du mode** — déduit du widget et de ses métadonnées.
- **Les formules** — une par mode.
- **Les circuits en Faust** — le code ajouté pour chaque mode, et ses bargraphes.
- **Les ports de modulation** — profondeur, plage, réglage.
- **La mise en œuvre** — le code effectif, la recompilation, le fondu enchaîné.
- **Écrire un module modulable** — les métadonnées à poser, le lissage à éviter.
- **Remarques et limites.**
:::

Ce document décrit l'état actuel. L'histoire des choix, les mesures qui les ont motivés et les variantes écartées sont dans `PLAN.md`, une section par version.

# Le principe

On tire un câble depuis une sortie audio et on le relâche sur un widget (curseur, bouton, case à cocher) d'un module. Le widget est alors **modulé** au taux audio : le module est recompilé avec la construction Faust de modulation de widgets, qui remplace le widget par un circuit combinant sa valeur et le signal.

- **Un mode par widget, sans choix à faire** : il est déduit du widget visé (section suivante).
- **Une modulation par widget, plusieurs sources** : d'autres câbles relâchés sur le même port de modulation s'ajoutent ; le signal de modulation est leur **somme**, comme pour une entrée audio.
- **Un port par modulation**, à cheval sur le bord gauche de la place du widget, à sa hauteur. On y règle la profondeur (section « Les ports »). Supprimer le dernier câble d'un port supprime la modulation.

Notations :

```csv "Notations" \label{tab:notations}
Symbole,Sens
w,la valeur du widget telle que réglée à la main
"[min, max]",les bornes du widget (lues dans le JSON du DSP compilé)
m,le signal de modulation : la somme des sources reliées au port
"D, A",la profondeur réglée sur le port (un curseur Faust caché du circuit)
```

# Le choix du mode

Le mode est choisi par `allowedModes` (`src/model/Modulation.ts`), dans cet ordre :

```csv "Choix du mode" \label{tab:choix}
Ordre,Widget,Métadonnée,Mode
1,"button, checkbox",(aucune n'est lue),⇐ piloter
2,"curseur (hslider, vslider, nentry)",[mod:lin],~ FM linéaire
3,curseur,[mod:mul],× multiplier
4,curseur,[unit:pitch] ou [mod:add],+ additionner
5,curseur,"[scale:log] ou [unit:Hz], avec min > 0","± moduler, exponentiel"
6,curseur,"aucune des précédentes, ou min ≤ 0","± moduler, linéaire"
```

- La casse des **valeurs** des métadonnées est ignorée (`[mod:MUL]` vaut `[mod:mul]`), pas celle des clés : Faust distingue `[MOD:mul]` de `[mod:mul]`.
- Quand un curseur porte plusieurs de ces métadonnées, la première ligne qui s'applique l'emporte : `[mod:lin]` passe avant `[mod:mul]`, qui passe avant `[unit:pitch]`.
- Seules comptent `mod`, `unit` et `scale`. La métadonnée `modulation` marque les curseurs de profondeur, qui ne sont pas modulables. Les autres (`style`, `tooltip`…) n'ont pas d'effet sur la modulation.
- `[mod:exp]` n'existe pas : le mode exponentiel se déduit de `[scale:log]` ou `[unit:Hz]`. `[scale:log]` règle aussi l'affichage du curseur ; `[unit:Hz]` seul module en exponentiel un curseur affiché linéairement.

# Les formules

Chaque mode remplace le widget par un circuit `f(w, m)` (`circuit`, dans `src/model/Modulation.ts`).

## ± moduler

Le curseur est la position de repos, la profondeur D (de −1 à 1, 0.5 par défaut) l'excursion. Avec u = D·m borné à [−1, 1], m = +1 mène au maximum et m = −1 au minimum quand D = 1 ; l'excursion se mesure en fraction du chemin vers la borne, elle n'est donc pas symétrique quand le curseur n'est pas au centre.

```csv "± moduler" \label{tab:moduler}
Variante,u ≥ 0,u < 0,Borné à
linéaire,w + u·(max − w),w + u·(w − min),"[min, max]"
exponentiel (fréquences),w·(max/w)^u,w·(w/min)^u,"[min, max]"
```

Usages : un LFO sur un niveau, une enveloppe sur un gain (curseur à 0, D = 1 : le gain est l'enveloppe), une enveloppe sur la coupure d'un filtre (en octaves). L'exponentiel ne convient pas à la FM : la fréquence moyenne monte avec la profondeur (+92 cents pour u = 0.1 à 440 Hz sur 20–20 000 Hz).

**Source bipolaire ou unipolaire.** Avec une source dans [0, 1] (une enveloppe, un LFO dont la case *Unipolar* est allumée), u ≥ 0 : la valeur va du curseur vers le maximum, le curseur est le minimum de la modulation. Avec une source dans [−1, 1], elle oscille autour du curseur.

## + additionner

Pour les curseurs de hauteur, à 0.1 par octave (`Documentation/MODULAR-LIBRARY.md`) :

```
w + A·m        borné à [min, max] ; A de −1 à 1, 1 par défaut
```

Le curseur transpose, le signal est une hauteur ajoutée : la sémantique du bouton et de l'entrée 1 V/oct d'un oscillateur, juste quelle que soit la position du curseur. A dose le suivi (le suivi de clavier d'un filtre). Exemple : séquenceur → *Pitch* du VCO.

## ~ FM linéaire

Pour la fréquence d'un oscillateur, déclarée `[mod:lin]` :

```
w·(1 + D·m)    borné à [−M, M], M = max(|min|, |max|) ; D de −10 à 10, 1 par défaut
```

Le minimum du curseur est ignoré : la fréquence peut passer par zéro, la phase repart alors en arrière (`os.osc` le permet). Avec un modulateur sinusoïdal de gain g à fm sur un porteur à fc, c'est la FM de Chowning : la déviation vaut D·g·fc, l'**indice I = D·g·fc/fm**, la fréquence moyenne reste fc, et le spectre est fc ± k·fm d'amplitudes |J_k(I)|. Exemple : la sortie d'un SineVCO sur la *Freq* d'un autre ; à fréquences égales, le Gain du modulateur est l'indice.

## × multiplier

Pour un gain qu'une enveloppe ouvre, déclaré `[mod:mul]` (3.60.0) :

```
w·(1 − D + D·m)    borné à [min, max] ; D de −1 à 1, 1 par défaut
```

Le curseur est le gain maximal, le signal sa fraction : avec D = 1, le gain vaut **w·m**, nul quand l'enveloppe l'est. D dose la modulation : D = 0 laisse w, et entre les deux le gain descend au plus jusqu'à (1 − D)·w, comme la profondeur d'un trémolo. Exemple : une ADSR sur le *Gain* d'un VCA déclaré `hslider("Gain[mod:mul]", 1, 0, 1, 0.01)` : le curseur règle le niveau de la note, l'enveloppe sa forme.

Le ± ne multiplie pas : il part du curseur vers ses bornes (w + u·(max − w)), si bien qu'une enveloppe nulle laisse le gain à w. Le VCA de la bibliothèque, lui, n'est pas déclaré `[mod:mul]` : son curseur est à 0 et sa profondeur D, sur le port, tient lieu de niveau (g = D·e).

## ⇐ piloter

```
m              borné à [min, max] ; pas de profondeur
```

Le signal remplace le widget, qui reste affiché, grisé. Pour un bouton : une porte ou un déclencheur (horloge → *Clock* d'un séquenceur, porte → *Gate* d'une ADSR).

## Modes hérités

Les patchs enregistrés avant la version 2.8.0 peuvent porter, sur des curseurs, **× doser** (`w·m`, sans profondeur ni bornes) et **⇐ piloter**. Ils se chargent et sonnent comme avant (`supportedModes`), mais ne sont plus proposés. × multiplier (`[mod:mul]`) est un mode distinct de × doser : il a une quantité et des bornes.

# Les circuits en Faust

Cette section donne le code Faust ajouté pour chaque mode, tel que `circuit` le produit. Un circuit a deux parties : le **calcul** de la valeur, puis son **rapport** à l'interface par des bargraphes cachés.

```faust
["<cible>" : ( calcul <: attach(_, rapport) )
  -> environment{ <code du module> }.process]
```

Le calcul reçoit deux signaux : d'abord w, la valeur du widget, puis m, le signal de modulation. Sa sortie remplace le widget dans le module. Le rapport est à côté de cette sortie, dans un `attach` : il ne change pas le son.

Les exemples portent sur des widgets précis ; seuls changent d'un widget à l'autre son nom et ses bornes. Dans les noms du circuit, les caractères de la cible autres que les lettres sans accent, les chiffres, l'espace, `_` et `-` sont remplacés par `_`.

## Le calcul, mode par mode

La profondeur est un curseur du circuit, marqué `[modulation:<cible>]` et lissé par `si.smoo`. L'interface le montre sur le port, et non parmi les réglages.

### ± moduler, linéaire

Pour `hslider("Level", 0, 0, 1, 0.01)` :

```faust
( _,
  ( *( hslider("[modulation:Level][style:knob]depth Level",
             0.5, -1, 1, 0.001) : si.smoo )
    : max(-1.0) : min(1.0) )
  : \(w, u).(w + u * select2(u < 0, 1.0 - w, w - 0.0))
  : max(0.0) : min(1.0) )
```

Les deuxième, troisième et quatrième lignes calculent u = D·m, borné à [−1, 1]. `select2` choisit le chemin vers le maximum (1.0 − w) quand u ≥ 0, vers le minimum (w − 0.0) quand u < 0.

### ± moduler, exponentiel

Pour `hslider("Cutoff[unit:Hz][scale:log]", 1000, 20, 20000, 1)` :

```faust
( _,
  ( *( hslider("[modulation:Cutoff][style:knob]depth Cutoff",
             0.5, -1, 1, 0.001) : si.smoo )
    : max(-1.0) : min(1.0) )
  : \(w, u).(w * pow(select2(u < 0, 20000.0 / w, w / 20.0), u))
  : max(20.0) : min(20000.0) )
```

### + additionner

Pour `hslider("Pitch[unit:pitch]", 0, -1, 1, 0.001)` :

```faust
( _,
  *( hslider("[modulation:Pitch][style:knob]amount Pitch",
             1.0, -1, 1, 0.001) : si.smoo )
  : + : max(-1.0) : min(1.0) )
```

### ~ FM linéaire

Pour `hslider("Freq[unit:Hz][scale:log][mod:lin]", 440, 20, 20000, 0.01)` :

```faust
( _,
  *( hslider("[modulation:Freq][style:knob]deviation Freq",
             1.0, -10, 10, 0.001) : si.smoo )
  : \(w, u).(w * (1 + u))
  : max(-20000.0) : min(20000.0) )
```

### × multiplier

Pour `hslider("Gain[mod:mul]", 1, 0, 1, 0.01)` :

```faust
( _, _,
  ( hslider("[modulation:Gain][style:knob]amount Gain",
            1.0, -1, 1, 0.001) : si.smoo )
  : \(w, m, d).(w * (1 - d + d * m))
  : max(0.0) : min(1.0) )
```

### ⇐ piloter

Pour `button("Gate")` :

```faust
(ro.cross(2) : attach : max(0.0) : min(1.0))
```

Le croisement met m devant w : `attach` garde m, et le widget reste dans l'interface sans agir sur le son.

### × doser (hérité)

```faust
*
```

## Le rapport à l'interface

### Les curseurs : la valeur et ses extrêmes

Tous les modes, sauf le pilotage, ont le même rapport, de trois bargraphes. Pour `Level` :

```faust
<: attach(_, ( _ <:
     hbargraph("[driven:Level][hidden:1]driven Level", 0.0, 1.0),
     ( low : hbargraph(
         "[driven:Level][extent:low][hidden:1]driven low Level",
         0.0, 1.0) ),
     ( high : hbargraph(
         "[driven:Level][extent:high][hidden:1]driven high Level",
         0.0, 1.0) )
   :> _ ))
   with {
     back = ba.tau2pole(0.05);
     low(x) = ( \(p).( (p - x) * back
                    : \(d).(select2(d < 0, 0, d))
                    : +(x) ) ) ~ _;
     high(x) = ( \(p).( (p - x) * back
                    : \(d).(select2(d > 0, 0, d))
                    : +(x) ) ) ~ _;
   }
```

```tsv
bargraphe	métadonnées	ce qu'il rapporte
driven Level	[driven:Level][hidden:1]	la valeur donnée au widget
driven low Level	[driven:Level][extent:low][hidden:1]	son minimum récent
driven high Level	[driven:Level][extent:high][hidden:1]	son maximum récent
```

- **Les métadonnées** : `driven` désigne le widget, `extent` l'extrême rapporté, et `hidden:1` cache le bargraphe. L'interface les lit pour dessiner la lumière du réglage ([MODULATION-FEEDBACK-SPEC.md](../MODULATION-FEEDBACK-SPEC.md)).
- **Les extrêmes** : p est le maximum précédent et x la valeur. Si x dépasse p, le maximum prend la valeur x. Sinon il revient vers x, l'écart diminuant avec une constante de temps de 50 ms. Le minimum fait de même, dans l'autre sens. L'interface ne reçoit qu'une soixantaine de valeurs par seconde : sans eux, elle ne connaîtrait pas l'étendue d'un signal rapide.
- **Une valeur qui n'est pas un nombre** ne reste pas dans la récursion : la comparaison est alors fausse, et `select2` donne 0.
- **Les bornes des bargraphes** sont celles du widget. En FM linéaire, ce sont −M et M, avec M = max(|min|, |max|).
- **Le nom** diffère de celui du widget : le compilateur refuse deux éléments de l'interface à la même adresse.

### Les boutons et les cases : la valeur seule

Le circuit complet du pilotage, pour `Gate` :

```faust
( (ro.cross(2) : attach : max(0.0) : min(1.0))
  <: attach(_, hbargraph(
       "[driven:Gate][hidden:1]driven Gate", 0.0, 1.0)) )
```

Un bouton piloté s'allume tant que cette valeur atteint 0,5 ; la LED d'une case à cocher fait de même.

Comme toute valeur de bargraphe, celles-ci n'arrivent que si le module est calculé, c'est-à-dire si sa sortie sert (vers les haut-parleurs, un afficheur…).

## Un exemple complet

Le module `process = _ * hslider("Gain[mod:mul]", 1, 0, 1, 0.01);`, une entrée audio et une modulation de *Gain*, est compilé ainsi :

```faust
import("stdfaust.lib");
process = route(2,2,(2,1),(1,2))
  : ["Gain" :
  ( ( _, _,
      ( hslider("[modulation:Gain][style:knob]amount Gain",
                1.0, -1, 1, 0.001) : si.smoo )
      : \(w, m, d).(w * (1 - d + d * m))
      : max(0.0) : min(1.0) )
    <: attach(_, ( _ <:
         hbargraph("[driven:Gain][hidden:1]driven Gain", 0.0, 1.0),
         ( low : hbargraph(
             "[driven:Gain][extent:low][hidden:1]driven low Gain",
             0.0, 1.0) ),
         ( high : hbargraph(
             "[driven:Gain][extent:high][hidden:1]driven high Gain",
             0.0, 1.0) )
       :> _ ))
    with {
      back = ba.tau2pole(0.05);
      low(x) = ( \(p).( (p - x) * back
                     : \(d).(select2(d < 0, 0, d))
                     : +(x) ) ) ~ _;
      high(x) = ( \(p).( (p - x) * back
                     : \(d).(select2(d > 0, 0, d))
                     : +(x) ) ) ~ _;
    } )
    -> environment{
process = _ * hslider("Gain[mod:mul]", 1, 0, 1, 0.01);
}.process];
```

L'entrée 1 du module est l'audio, l'entrée 2 la modulation ; le `route` les échange, car Faust attend la modulation en premier.

# Les ports de modulation

```csv "Ports de modulation" \label{tab:ports}
Mode,Icône,Curseur de profondeur,Plage,Défaut,Glisser vertical (Maj : fin)
± moduler,±,depth <cible>,−1 à 1,0.5,"0.01 par pixel (0.001)"
+ additionner,+,amount <cible>,−1 à 1,1,"0.01 par pixel (0.001)"
~ FM linéaire,∿,deviation <cible>,−10 à 10,1,"0.1 par pixel (0.01)"
× multiplier,×,amount <cible>,−1 à 1,1,"0.01 par pixel (0.001)"
⇐ piloter,→,—,—,—,—
```

- L'anneau du port montre |D| rapporté à la plage, dans le sens horaire pour une valeur positive. Il a la teinte du câble, ou l'ambre si des câbles de types différents arrivent sur le port. Pendant le réglage, l'étendue que le signal peut atteindre est montrée sur le widget. Un double-clic remet la valeur par défaut.
- La profondeur se règle **en direct, sans recompilation** : c'est un curseur Faust du circuit (`[modulation:<cible>]`, caché dans l'interface), lissé par `si.smoo` (constante de temps de 23 ms). Le lissage porte sur D, pas sur m.
- Elle est enregistrée avec le module, et **mémorisée** quand la modulation est retirée : remodulé, par la même source ou une autre, le widget retrouve sa profondeur. Une profondeur mémorisée égale à sa valeur par défaut n'est pas conservée.
- `<cible>` est le nom du widget : le plus court suffixe de son chemin qui le désigne sans ambiguïté, c'est-à-dire par lequel ne finit le chemin d'aucun autre widget ni d'aucun groupe (Faust module tous les widgets d'un groupe désigné, 3.65.0). La profondeur garde son nom quand d'autres modulations du module sont ajoutées ou retirées. Les modulations enregistrées avant 3.65.0 dont la cible désigne aussi un groupe sont recalculées au chargement, leur profondeur conservée.

# La mise en œuvre

**Le code effectif.** Un module de n entrées audio portant k modulations est compilé avec :

```faust
process = route(n+k, n+k, ...) : ["cible1" : c1, ..., "ciblek" : ck -> environment{ <code> }.process];
```

La construction `["cible" : circuit -> expression]` de Faust remplace chaque widget désigné par `circuit(widget, m)`, m étant une nouvelle entrée placée avant les entrées de l'expression ; le `route` remet les n entrées audio en tête (ports 0 à n−1) et les modulations après (ports n à n+k−1).

**La recompilation.** Ajouter ou retirer une modulation recompile le module ; ses réglages sont rappelés sur le nouveau DSP. Changer une profondeur ne recompile pas.

**Le fondu enchaîné.** Le nouveau DSP partage les entrées et les sorties de l'ancien, chacun derrière son propre gain : après 20 ms (le temps que les réglages rappelés parviennent au nouveau DSP), l'ancien décroît et le nouveau croît, linéairement, en 50 ms ; l'ancien est ensuite détruit (`src/audio/AudioGraph.ts`). Les câbles ne changent pas : les autres modules ne s'aperçoivent de rien. L'état interne (phase, enveloppes, lignes à retard) n'est pas transféré.

# Écrire un module modulable

- **Un réglage plutôt qu'une entrée de contrôle.** Tout réglage est une entrée de CV : les ports d'un module portent les signaux qu'il transforme, ses réglages tout ce qui le commande (`Documentation/MODULAR-LIBRARY.md`).
- **Pas de lissage après un widget modulable.** La modulation remplace le widget : ce qui le suit filtre aussi m. `si.smoo` (un passe-bas de 7 Hz environ) supprimerait la FM audio et ferait glisser les notes d'un séquenceur.
- **La métadonnée selon le rôle du réglage :**

```csv "Métadonnées selon le rôle" \label{tab:roles}
Rôle du réglage,Déclaration,Mode obtenu
fréquence d'un oscillateur (FM),"hslider(""Freq[unit:Hz][scale:log][mod:lin]"", 440, 20, 20000, 0.01)",~ FM linéaire
hauteur à 0.1 par octave,"hslider(""Pitch[unit:pitch]"", 0, -1, 1, 0.001)",+ additionner
fréquence de coupure ou vitesse,"hslider(""Cutoff[unit:Hz][scale:log]"", 1000, 20, 20000, 1)","± moduler, exponentiel"
"gain qu'une enveloppe ouvre (curseur × enveloppe)","hslider(""Gain[mod:mul]"", 1, 0, 1, 0.01)",× multiplier
"niveau, gain, mélange","hslider(""Gain"", 0, 0, 1, 0.01)","± moduler, linéaire"
"porte, déclencheur, remise à zéro","button(""Gate"")",⇐ piloter
```

- **Un menu** (`[style:menu{...}]`) modulé reçoit des valeurs continues : c'est au code du module de les arrondir s'il le faut.

# Remarques et limites

- **Pas d'arrondi au pas.** Le circuit produit des valeurs continues, que le widget ait un pas entier ou non.
- **Précision.** En simple précision, une profondeur lissée se stabilise à environ 10⁻⁴ près de sa valeur (3·10⁻⁵ sous 1 pour D = 1) : moins de 0.14 cent pour une hauteur de 4 octaves.
- **Plage de la FM linéaire.** Avec D ≤ 10 et g ≤ 1, l'indice ne dépasse pas 10·fc/fm : un modulateur plus aigu que le porteur limite l'indice atteignable.
- **Un seul mode par widget.** Une fréquence déclarée `[mod:lin]` ne suit pas une hauteur à 0.1 par octave : un séquenceur ne joue pas juste un SineVCO.

- **Les noms que Faust ne peut pas désigner.** Dans une cible, Faust lit « / » comme un chemin de groupes : un câble posé sur un widget dont le nom contient « / » (« Dry/Wet Mix ») n'a aucun effet, ni sur un widget sans nom. La bibliothèque a 29 widgets dans ce cas.

# Références

- Code : `src/model/Modulation.ts` (`allowedModes`, `isLinear`, `isMultiplied`, `isPitch`, `isExponential`, `circuit`, `modulatedCode`), `src/view/PatchView.ts` (ports), `src/audio/AudioGraph.ts` (fondu enchaîné).
- Tests : `tests/faust/widget-modulation.test.ts` (la construction Faust), `tests/faust/modulation-feedback.test.ts` (les bargraphes), `tests/model/modulation-doc.test.ts` (les circuits de ce document sont ceux de l'application), `tests/model/modulation.test.ts` (chaque formule, compilée et exécutée), `tests/library/modular.test.ts` (les modules, dont la FM comparée au spectre de Chowning), `tests/browser/audiograph.test.ts` (le fondu), `tests/e2e/app.test.ts` (le geste et les ports).
- Histoire : `PLAN.md`.
