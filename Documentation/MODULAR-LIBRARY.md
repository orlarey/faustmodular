---
title: Une bibliothèque de synthèse modulaire
subtitle: Modules Faust pour faustmodular, organisés comme ModularGrid, avec des conventions de signal communes
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 1er novembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — pourquoi une seconde bibliothèque.
- **La taxonomie de ModularGrid** — les fonctions retenues et celles qui n'ont pas de sens ici.
- **Les conventions de signal** — audio, CV, hauteur, portes et déclencheurs.
- **Un module, des réglages modulables** — les entrées de CV sont les modulations de widgets.
- **Le premier ensemble de modules** — une vingtaine, de quoi faire une voix et la séquencer.
- **Les utilitaires** — ce que VCV Fundamental offre, ce que faustmodular a, et les séries de 3.64.0 et 3.67.0.
- **L'organisation dans l'application** — où ranger une bibliothèque de plus.
- **Les tests** — ce qui est vérifié pour chaque module.
- **Décisions** — ce qui a été décidé, et quand.
:::

# Objet

La bibliothèque actuelle vient de FaustPlayground : des instruments et des effets complets, conçus pour des enfants et pour l'accéléromètre des téléphones (« Instrument Hand », interrupteurs ON/OFF). Elle se prête mal à la synthèse modulaire, où l'on assemble des fonctions élémentaires : un oscillateur, un filtre, un amplificateur, une enveloppe, une horloge, un séquenceur.

Une seconde bibliothèque, **orientée synthèse modulaire**, reprend le vocabulaire et l'organisation des modules Eurorack, avec des **conventions de signal communes** à tous les modules : c'est ce qui permet de tout brancher sur tout, comme dans un rack.

# La taxonomie de ModularGrid

[ModularGrid](https://modulargrid.net/e/modules/browser) classe près de 19 000 modules Eurorack par **fonction** (deux fonctions par module : « 1st Function », « 2nd Function »), dans une liste plate de 61 fonctions. Nous la reprenons, sans les fonctions qui relèvent du matériel (Blank Panel, Power, Expander, PreAmp, Tube, TrueGrid, Video, MIDI, External, Tuner, Controller, Expression) ou qui sont implicites dans faustmodular (**Multiple** : une sortie alimente autant d'entrées qu'on veut ; **Dual/Stereo**, **Quad** : des variantes).

```csv "Les fonctions retenues, groupées" \label{tab:fonctions}
Famille,Fonctions de ModularGrid
Sources,Oscillator · Noise · Drum · Voice · Synth · Resonator · Sampling
Modifier le timbre,Filter · Low Pass Gate · Waveshaper · Distortion · Fuzz · Ring Modulator · Equalizer · Phase Shifter · Pitch Shifter
Niveau et mélange,VCA · Mixer · Panning · Dynamics · Attenuator · Polarizer · Precision Adder
Contrôle,Envelope Generator · Function Generator · LFO · Envelope Follower · Slew Limiter · CV Modulation
Temps et événements,Clock Generator · Clock Modulator · Frequency Divider · Sequencer · Shift Register · Logic · Comparator · Switch
Hasard et hauteur,Random · Sample and Hold · Quantizer
Effets,Delay · Reverb · Looper · Effect
Mesure,"les modules d'affichage de faustmodular (Level, Value, Scope : forme d'onde ou spectre)"
```

Chaque module de la bibliothèque déclare ses fonctions (`declare function "Oscillator";`, et une seconde au besoin), ce qui permet de filtrer comme sur ModularGrid.

# Les conventions de signal

Dans un rack, tout est tension : l'audio fait ±5 V, les CV ±5 V ou 0–10 V, la hauteur suit **1 V par octave**, les portes valent 5 à 10 V. Dans faustmodular, tout est nombre. La proposition : **la tension divisée par 10**, pour que tout tienne dans [−1, 1], l'intervalle que la modulation ± de faustmodular sait déjà exploiter (+1 mène un réglage à son maximum, −1 à son minimum).

```csv "Les conventions proposées" \label{tab:conventions}
Signal,Rack,faustmodular
Audio,±5 V,±1 (pleine échelle)
CV bipolaire (LFO),±5 V,±1
CV unipolaire (enveloppe),0–10 V,0–1
Hauteur,1 V/oct,0.1 par octave ; 0 = do 4 (261.63 Hz) ; ±1 = ±10 octaves
Porte (gate),0 / 5–10 V,0 / 1 (haute tant que la note dure)
Déclencheur (trigger),impulsion de 1 à 10 ms,0 / 1 pendant 1 ms
Horloge,impulsions,déclencheurs ; une entrée de porte accepte aussi une horloge
```

Une entrée de porte considère qu'elle est haute au-dessus de 0.5 (avec hystérésis), comme les comparateurs des modules analogiques ; une entrée de déclenchement réagit au front montant.

Le choix de la hauteur est le plus engageant : **0.1 par octave** garde les hauteurs dans [−1, 1] (dix octaves de part et d'autre du do 4) et rend les transpositions additives (un mixeur ou un « Precision Adder » transpose). La variante « 1 par octave » est plus lisible dans un afficheur, mais sort de [−1, 1] dès une octave.

# Un module, des réglages modulables

Un module Eurorack a un bouton et une entrée CV par paramètre, souvent avec un atténuateur. Dans faustmodular, **chaque réglage est déjà une entrée de CV** : relâcher un câble sur un widget le module, avec une profondeur réglable sur son port, qui joue le rôle de l'atténuateur. D'où la règle de la bibliothèque : **un port pour le signal que le module transforme, un réglage pour tout ce qui le commande**.

- **Ports** : l'audio d'un filtre, d'un amplificateur, d'un mixeur, et le signal d'un module de traitement de CV (Offset, Quantizer, SampleHold).
- **Réglages** : la hauteur d'un oscillateur ou d'un filtre, la FM, le gain d'un amplificateur, les portes, les déclencheurs, les horloges et les remises à zéro. Une interface complète, que l'on joue à la main (un bouton *Gate* pour l'ADSR, *Clock* pour avancer le séquenceur pas à pas) et que la modulation pilote.

Chaque sorte de widget a son mode de modulation (`allowedModes`) :

```csv "Modes de modulation des réglages" \label{tab:modes}
Réglage,Mode,Effet,Exemple
Curseur de hauteur [unit:pitch],+ additionner,w + A·m (A = 1 par défaut),séquenceur → Pitch du VCO : juste quelle que soit la position du curseur
Curseur déclarant [mod:lin],~ FM linéaire,w·(1 + D·m) (D = 1 par défaut ; jusqu'à −max),SineVCO → Freq d'un autre SineVCO : la FM classique
Curseur déclarant [mod:mul],× multiplier,w·(1 − D + D·m) (D = 1 par défaut : w·m),ADSR → Gain[mod:mul] : le curseur règle le niveau et l'enveloppe la forme
Curseur de fréquence [unit:Hz] ou [scale:log],± moduler,exponentiel : en octaves,enveloppe → Cutoff du VCF
Autre curseur,± moduler,linéaire autour du curseur (D = 0.5 par défaut),ADSR → Gain du VCA (curseur à 0 et D = 1 : le gain est l'enveloppe)
Bouton,⇐ piloter,le signal remplace le bouton,horloge → Clock du séquenceur ; porte → Gate de l'ADSR
```

Le ± n'additionne pas : son excursion dépend de la position du curseur, ce qui fausserait une hauteur. Le mode « + additionner » (`Documentation/widget-modulation/MODULATION.md`) donne aux curseurs de hauteur la sémantique du bouton et de l'entrée 1 V/oct d'un oscillateur ; sa quantité A est le suivi de clavier d'un filtre.

Un widget a une seule modulation, mais une modulation accepte plusieurs sources, qui s'additionnent : un câble relâché sur son port ajoute une source (le séquenceur et un LFO de vibrato sur la hauteur).

**Pas de lissage.** La modulation remplace le widget dans le code : tout ce qui suit le widget filtre aussi le signal. `si.smoo` est un passe-bas d'ordre 1 de pôle 1 − 44.1/SR (constante de temps 22.7 ms, coupure vers 7 Hz) : il supprimerait la FM audio, et un saut de hauteur d'une octave mettrait 160 ms à s'établir à 1 cent près. Les réglages de la bibliothèque ne sont donc pas lissés ; déplacés à la main, ils avancent par blocs (128 échantillons, 2.7 ms à 48 kHz). Un test le vérifie.

# Le premier ensemble de modules

Une vingtaine de modules, de quoi construire une voix complète et la jouer avec un séquenceur :

```csv "Premier ensemble" \label{tab:modules}
Module,Fonctions,Ports,Réglages
VCO,Oscillator,V/oct · FM → sinus · triangle · scie · carré,accord fin · forme (menu) · largeur d'impulsion
Noise,Noise,→ blanc · rose,niveau
VCF,Filter,audio · V/oct → passe-bas · passe-haut · passe-bande,coupure · résonance · suivi de clavier
VCA,VCA,audio · CV → audio,gain · réponse (linéaire / exponentielle)
LPG,Low Pass Gate,audio · CV → audio,mode (VCA / filtre / les deux) · décroissance
ADSR,Envelope Generator,porte → enveloppe,attaque · déclin · maintien · relâchement
AD,Envelope Generator · Function Generator,déclencheur → enveloppe,attaque · déclin · courbe
LFO,LFO,remise à zéro → sortie,fréquence · forme (menu) · bipolaire / unipolaire
Mixer,Mixer,4 entrées → sortie,4 niveaux
Offset,Attenuator · Polarizer · Precision Adder,entrée → sortie,gain (−1..1) · décalage
Slew,Slew Limiter,entrée → sortie,montée · descente
Clock,Clock Generator,remise à zéro → horloge,tempo (BPM) · largeur
Divider,Clock Modulator · Frequency Divider,horloge → /2 · /3 · /4 · /8,—
Sequencer,Sequencer,horloge · remise à zéro → hauteur · porte,8 pas (hauteur · porte) · longueur
S&H,Sample and Hold · Random,entrée · déclencheur → sortie,— (bruit interne sans entrée)
Quantizer,Quantizer,hauteur → hauteur,gamme (menu) · tonique
Logic,Logic · Comparator,A · B → et · ou · ou exclusif · non,seuil
Switch,Switch,déclencheur · 4 entrées → sortie,—
Folder,Waveshaper,audio → audio,repliement · symétrie
Ring,Ring Modulator,A · B → A·B,mélange
Delay,Delay,audio → audio,temps · réinjection · mélange
Reverb,Reverb,audio → audio,taille · amortissement · mélange
```

Ce tableau est la proposition initiale. Depuis 3.9.0, les portes, déclencheurs, horloges et hauteurs des modules sont des réglages (section précédente) : les ports des douze premiers modules sont dans le tableau \ref{tab:etat}, et les modules suivants suivront la même règle.

Les sources de modulation actuelles (LFO, QuadLFO, Random, Clock, ADSR, EnvelopeFollower) sont reprises dans cette bibliothèque et alignées sur ces conventions.

# Les utilitaires

Les modules de base d'un rack (oscillateur, filtre, amplificateur, enveloppe, LFO, séquenceur) ne suffisent pas : un patch emploie aussi de petits modules, qui glissent une hauteur, combinent des portes, divisent une horloge ou aiguillent un signal. Pour savoir lesquels, on prend pour référence les modules gratuits de VCV Rack, l'extension **VCV Fundamental** (https://vcvrack.com/Fundamental), que la plupart des utilisateurs de rack virtuels connaissent.

On en reprend **les fonctions, pas le code** : chaque module est réécrit en Faust, d'après ce qu'il fait, dans les conventions de faustmodular (section *Les conventions de signal* : la tension divisée par 10, des portes à 0 ou 1, la hauteur à 0.1 par octave), et sous un nom générique. Ni le code de VCV Fundamental, ni ses façades, ni ses noms propres ne sont repris.

```tsv "VCV Fundamental et faustmodular" \label{tab:vcv}
Module VCV	Fonction	Dans faustmodular
VCO	oscillateur	VCO, SineVCO ; Virtual Analog Oscillator (Faust libraries)
Wavetable VCO, Wavetable LFO	oscillateur et LFO à table d'ondes	à faire : le service soundfile charge une table ; pas dans cette série
LFO	oscillateur basse fréquence	LFO, QuadLFO
Noise	bruit de sept couleurs	Noise (blanc, rose) ; Noise Colors (blanc, rose, rouge, violet, bleu, 3.67.0) ; Colored Noise, Velvet Noise ; ni gris ni noir (définitions moins établies)
Random	tension aléatoire, échantillonnée	Random (modulation), SampleHold
Pulses, Push	déclencheurs et portes à la main	Push (3.64.0)
VCF	filtre ladder passe-bas et passe-haut	VCF ; Moog Ladder, Diode Ladder, Korg 35 (Faust libraries)
VCA	amplificateur linéaire ou exponentiel	VCA
Delay	délai avec réinjection	Delay, Echo
ADSR	enveloppe	ADSR ; AD (3.64.0)
Mix	mélangeur	Mixer
VCA Mix	mélangeur à VCA par voie	Mixer, dont chaque niveau se module
CV Mix	somme de CV et d'un décalage	inutile : une modulation accepte plusieurs sources, qui s'additionnent, et Offset ajoute un décalage
Fade	fondu entre deux signaux	Fade (3.64.0)
SEQ 3	séquenceur 8 pas	Sequencer
Sequential Switch 1 to 4, 4 to 1	aiguillage commandé par une horloge	Switch 1 to 4, Switch 4 to 1 (3.64.0)
Logic	opérations booléennes sur des portes	Logic (3.64.0)
Compare	maximum, minimum, A > B	Compare (3.64.0)
Gates	retarder, allonger une porte, déclencheurs de fronts	Gates (3.64.0)
Random Values	valeurs aléatoires fixes	Random Values (3.64.0)
Process	glissement, track and hold	Slew (3.64.0) ; SampleHold, mode track (3.67.0)
Rescale, Octave	gain, décalage, transposition, bornes	Offset ; Range (écrêter, replier, boucler entre deux bornes, 3.67.0)
8vert	atténuateurs-inverseurs	inutile : la profondeur d'une modulation est un atténuateur-inverseur, et Offset en est un
Mult	multiple	inutile : une sortie alimente autant d'entrées qu'on veut
Mutes	interrupteurs	inutile : un module VCA ou Mixer à 0 coupe un signal
S&H ASR	échantillonneur et registre à décalage	Shift Register (3.67.0)
Quantizer	quantificateur de hauteur	Quantizer
Split, Merge, Sum, Viz	câbles polyphoniques	sans objet : faustmodular n'a pas de câbles polyphoniques
Mid/Side	codage milieu et côtés	Mid Side (3.67.0) ; StereoWidth (multicanal)
Scope	oscilloscope, mode X-Y	Scope (forme d'onde ou spectre) ; le mode X-Y demanderait un affichage de deux signaux, que graph n'a pas
```

**La série de 3.64.0** ajoute onze modules à `public/faust-modules/modular/` :

```tsv "Les utilitaires de 3.64.0" \label{tab:utilitaires}
Module	Ports (entrées → sorties)	Réglages	Ce qu'il fait
Slew	in → out	Rise, Fall, Shape	limite la vitesse de montée et de descente : un glissement de hauteur, un CV adouci ; linéaire (une unité en Rise secondes) ou exponentiel (une constante de temps)
AD	→ envelope, end	Trigger (bouton), Attack, Decay, Curve	enveloppe attaque-déclin lancée par un déclencheur, et un déclencheur à sa fin
Fade	A, B → out	Crossfade, Law	fondu de A vers B, linéaire ou à puissance constante
Push	→ gate, trigger	Press (bouton), Latch	une porte tant qu'on appuie (ou basculée à chaque appui) et un déclencheur à chaque appui
Divider	clock → /2, /3, /4, /8	Reset (bouton)	une porte de l'horloge sur 2, 3, 4 ou 8, avec sa longueur
Switch 1 to 4	in → 1, 2, 3, 4	Clock (bouton), Reset (bouton), Steps	envoie l'entrée vers la sortie suivante à chaque pas
Switch 4 to 1	1, 2, 3, 4 → out	Clock (bouton), Reset (bouton), Steps	laisse passer l'entrée suivante à chaque pas
Logic	A, B → and, or, xor, not A	—	opérations booléennes sur deux portes
Compare	A, B → max, min, A>B, A<B	—	le plus grand, le plus petit, et des portes de comparaison
Gates	in → gate, rise, fall	Delay, Length	retarde et allonge une porte ; des déclencheurs à ses fronts
Random Values	→ 1, 2, 3, 4	Randomize (bouton), Range	quatre valeurs tirées au départ et à chaque Randomize, bipolaires ou unipolaires
```

La règle de la section *Un module, des réglages modulables* s'applique : un port pour le signal que le module transforme, un réglage pour ce qui le commande. Les portes et les horloges que Logic, Compare, Gates et Divider transforment sont leur signal, donc des ports ; ce qui les pilote (Clock, Reset, Trigger, Randomize) reste un bouton, qu'une horloge ou une porte pilote par la modulation. Un déclencheur dure 1 ms, arrondi à un nombre entier d'échantillons (48 à 48 kHz).

**Les widgets homonymes d'un groupe.** La modulation de widgets de Faust, `["X" -> e]`, atteint aussi tous les widgets d'un groupe de label X. L'application désigne donc un widget par le plus court suffixe de son chemin qui ne désigne ni un autre widget ni un groupe (3.65.0) : le curseur *Offset* du module Offset, dans le groupe *Offset* lui-même dans le groupe du module, est désigné par `Offset/Offset/Offset`, et le moduler ne module plus *Gain* ni *Transpose*. Un auteur de module peut donc donner à un widget le label d'un groupe ; des labels distincts restent plus lisibles (le bouton de Push s'appelle *Press*, le curseur de Fade *Crossfade*). Un test le vérifie pour toute la bibliothèque.

Les tests (`tests/library/utilities.test.ts`) rendent chaque module hors ligne, ses boutons pilotés par la modulation comme dans l'application : le glissement linéaire et exponentiel, la table de vérité de Logic, les portes de Compare, le retard et la longueur de Gates à l'échantillon près, les aiguillages et leur bouclage, les lois de Fade, la porte basculée de Push, les valeurs tenues de Random Values, les comptes de Divider, et l'enveloppe d'AD avec sa courbe et son déclencheur de fin.

**La série de 3.67.0** reprend ce qui restait à faire dans la table \ref{tab:vcv}, hormis les tables d'ondes :

```tsv "Les utilitaires de 3.67.0" \label{tab:utilitaires2}
Module	Ports (entrées → sorties)	Réglages	Ce qu'il fait
Noise Colors	→ white, pink, red, violet, blue	Level	cinq bruits, par la pente de leur spectre de puissance : 0, −3, −6, +6 et +3 dB par octave ; le blanc et le rose comme dans Noise, les trois autres au RMS du rose (0.2)
Shift Register	in → 1, 2, 3, 4	Clock (bouton), Source	quatre échantillonneurs en chaîne : à chaque front de Clock, 1 prend la source et chaque sortie la valeur que tenait la précédente ; la source est l'entrée ou un bruit interne
Mid Side	left, right, mid, side → mid, side, left, right	Width	codeur (milieu = (G + D)/2, côtés = (G − D)/2) et décodeur (G = M + w·S, D = M − w·S) ; à la largeur 1, le décodeur défait le codeur, de 0 (mono) à 2 (deux fois plus large)
Range	in → out	Min, Max, Mode	garde le signal entre Min et Max (échangés si Min dépasse Max) : écrêté, replié (un repliement d'onde) ou bouclé (comme une phase)
SampleHold	in → out	Mode (nouveau)	en mode track, suit la source tant que Trigger est haut et la tient tant qu'il est bas ; le mode sample, par défaut, est inchangé
```

Les couleurs suivent leurs définitions par la pente du spectre. Le rouge (ou brun) est un intégrateur à fuite, un pôle à 5 Hz, normalisé par sa bande de bruit, √(SR/(π·5)). Le violet est la différence du blanc, x − x′, et le bleu celle du rose : dériver multiplie la densité spectrale par (2 sin(πf/SR))², soit +6 dB par octave aux fréquences basses devant SR. Deux couleurs de VCV ne sont pas reprises : le gris, dont la définition (l'inverse d'une courbe d'isosonie) demande de borner un gain de plus de 50 dB à 20 Hz, et le noir, sans définition admise.

Les tests de la série mesurent :
- les pentes des cinq bruits, par moindres carrés sur des périodogrammes moyennés, d'octave en octave de 125 Hz à 4 kHz, à 0.6 dB près, ainsi que leurs RMS et leurs crêtes, dans [−1, 1] ;
- les quatre valeurs successives du registre ;
- l'aller-retour milieu/côtés et la largeur ;
- les trois modes de Range, valeur par valeur ;
- le suivi et la tenue de SampleHold.

Les tables d'ondes (Wavetable VCO et LFO) restent à faire : elles demandent de choisir entre des tables calculées par le module et des fichiers chargés par le service soundfile.

# L'organisation dans l'application

La bibliothèque actuelle occupe déjà sept colonnes. Une organisation par fonctions demande une autre présentation :

- un **sélecteur de bibliothèque** en tête du menu Library : « Modulaire » (nouvelle) et « FaustPlayground » (l'actuelle) ;
- pour la bibliothèque modulaire, une colonne de **familles** (tableau \ref{tab:fonctions}) et une colonne des modules de la famille choisie, avec la description du module survolé (son commentaire `DESCRIPTION`).

Les deux bibliothèques suivent les mêmes règles de préservation (index des empreintes, statut déduit du contenu).

Depuis 3.20.0, une **vue unique** remplace le sélecteur : les familles modulaires, puis celles de FaustPlayground (harpes, vents, barres et bols, bruits et oscillateurs, instruments avec réverbération, filtres, échos et réverbérations, modulations, niveau et dynamique, spatialisation et multicanal, sources de modulation), puis « Mes modules ». Les modules FaustPlayground sont rangés par une table (`scripts/library-families.mjs`), sans toucher à leur code ni à leur empreinte. Le catalogue s'appelle `library-catalog.json`.

# Les tests

Pour chaque module, rendu hors ligne avec le compilateur de l'application (comme `tests/library/modulation-sources.test.ts`) :

- nombre d'entrées et de sorties ;
- plages de sortie conformes aux conventions (audio dans ±1, CV dans [−1, 1] ou [0, 1], portes 0/1) ;
- hauteur : le VCO joue 261.63 Hz pour 0, le double pour 0.1, et suit une octave par 0.1 sur dix octaves (erreur < 1 cent) ;
- portes et déclencheurs : seuil, front montant, durée du déclencheur ;
- un patch de référence (Clock → Sequencer → Quantizer → VCO → VCF → VCA ← ADSR) produit une suite de notes justes.

# Décisions

Prises le 1er novembre 2026 :

1. **Échelle de hauteur** : 0.1 par octave, 0 = do 4 (261.63 Hz).
2. **Organisation** : des familles de fonctions, leurs modules et la description du module pointé ; d'abord avec un sélecteur « Modulaire / FaustPlayground », puis (3.20.0) une vue unique pour toute la bibliothèque, « Mes modules » compris.
3. **Premier ensemble** : une voix d'abord, douze modules : VCO, Noise, VCF, VCA, ADSR, LFO, Mixer, Offset, Clock, Sequencer, Quantizer, SampleHold.
4. **Des réglages plutôt que des entrées de contrôle** (3.9.0) : des modules à l'interface complète, pilotés par la modulation de widget ; un mode « + additionner » pour les curseurs de hauteur.

::: note [État, faustmodular 3.11.0]
Les douze modules sont dans `public/faust-modules/modular/`, avec les modules d'affichage dans la famille « Mesure ». Le catalogue (`modular-catalog.json`, `library-catalog.json` depuis 3.20.0) est produit par `npm run library-index` à partir des déclarations des modules : `declare function "..."` (et `function2`), `declare summary "..."`, `declare inlets "..."` et `declare outlets "..."` (les noms des ports, écrits à côté d'eux sur la scène depuis 3.10.0 et repris dans leur infobulle ; `inputs` et `outputs` sont des mots réservés de Faust) et le commentaire `DESCRIPTION`. Les libellés des menus ne contiennent pas de tiret : le JSON d'un DSP compilé délimite ces libellés par des tirets. Faust ordonne les widgets en comparant leurs préfixes `[n]` comme des chaînes : au-delà de dix, ils s'écrivent sur deux chiffres (`[01]`, …, `[10]`).

Depuis 3.9.0, les ports ne portent que les signaux transformés :

```csv "Ports et réglages pilotables" \label{tab:etat}
Module,Ports (entrées → sorties),Réglages pilotés par modulation
VCO,→ sine · triangle · saw · square,Pitch (+) · Octave · Tune · FM (octaves) · Width
SineVCO,→ sine,Freq (~ FM linéaire) · Gain
Noise,→ white · pink,Level
VCF,audio → audio,Mode · Cutoff (octaves) · Pitch (+ : suivi de clavier) · Resonance
VCA,audio → audio,Gain · Response
ADSR,→ envelope,Gate (bouton) · Attack · Decay · Sustain · Release
LFO,→ LFO,Rate · Shape · Polarity · Reset (bouton)
Mixer,4 entrées → mix,Level 1 à 4
Offset,in → out,Gain · Offset · Transpose
Clock,→ clock,Tempo · Division · Width · Reset (bouton)
Sequencer,→ pitch · gate,Clock (bouton) · Reset (bouton) · Step 1 à 8 · Length
Quantizer,pitch → pitch,Scale · Tonic
SampleHold,in → out,Trigger (bouton) · Source · Mode (sample / track)
MidiCV,→ pitch · gate · velocity · mod · aftertouch,Channel · Priority · Legato · Bend
MidiClock,→ clock · reset · run,Division · Width
SyncClock,→ clock · reset · run,Division · Width
```

Les tests (`tests/library/modular.test.ts`) rendent les modulations par le code effectif de l'application, avec le mode qu'elle propose pour chaque widget. Ils vérifient :

- les arités et les modes ;
- l'absence de lissage ;
- la hauteur ajoutée, juste à moins de 1 cent quelle que soit la position du curseur ;
- la FM à fréquence audio, par ses bandes latérales ;
- les portes, horloges et déclencheurs pilotés.

Le SineVCO (3.11.0) est l'oscillateur le plus simple : une fréquence en Hz, un gain. Deux SineVCO font de la FM classique : le spectre mesuré suit celui de Chowning, fc ± k·fm avec les amplitudes |J_k(I)|, à moins de 5·10⁻⁴ près pour une amplitude de 0.5, y compris quand la fréquence passe par zéro. Il ne remplace pas le VCO complet : sa fréquence n'a pas d'entrée de hauteur à 0.1 par octave, un séquenceur ne le joue donc pas juste.

Le module MIDI to CV (3.41.0) joue les modules depuis un clavier MIDI (Web MIDI : Chrome, Edge, Firefox ; pas Safari), une note à la fois : *pitch* à 0.1 par octave depuis C4 (note MIDI 60), le *pitch bend* ajouté (*Bend* : son amplitude en demi-tons) ; *gate* à 1 tant qu'une note est tenue, qui retombe pendant un échantillon à chaque nouvelle attaque (sauf en *Legato*), pour relancer une enveloppe même au sein d'un bloc ; *velocity*, *mod* (molette, CC 1) et *aftertouch* de 0 à 1. *Channel* : omni ou 1 à 16 ; *Priority* : la dernière note, la plus grave ou la plus aiguë des notes tenues. L'application demande l'accès MIDI quand le premier module MIDI est ajouté, et règle les widgets cachés du module (`[midicv:…]`) depuis les messages (`src/midi/MidiModules.ts`, la voix dans `src/midi/MonoVoice.ts`) ; ils ne sont ni sauvés avec la scène ni des étapes de l'historique.

Le module MIDI Clock (3.42.0) suit l'horloge MIDI d'un appareil (séquenceur, boîte à rythmes, logiciel) : 24 messages d'horloge par noire, *Start*, *Continue*, *Stop* et *Song Position Pointer*. *clock* : une porte par double croche, croche, noire ou mesure (*Division*), la première sur le premier temps après *Start*, haute pendant *Width* de sa période au tempo mesuré ; *reset* : une porte de 2 ms au *Start* (pour ramener un séquenceur à son premier pas) ; *run* : 1 entre *Start* (ou *Continue*) et *Stop* ; *Tempo* : le tempo mesuré sur une noire. Sans horloge, il ne joue rien ; quand l'horloge cesse deux temps, il s'arrête et son tempo revient à 0. L'application compte les messages d'horloge (`src/midi/ClockFollower.ts`) et donne à chaque module un pas aux positions multiples de sa division ; la précision dépend du navigateur (quelques millisecondes).

Le module Sync Clock (3.43.0) donne les mêmes sorties depuis la ligne de temps partagée par les applications Faust du navigateur (faust-sync, `Documentation/FAUST-SYNC-SPEC.md`), que pilote le transport de la barre d'outils. Il ne reçoit pas d'événements : il lit, par cinq entrées réservées (`declare sync "index; run; start; tempo; meter";`, les dernières entrées du DSP, branchées par l'application et non des ports du patch), le tic dans la mesure (960 par noire, un entier, dont l'échantillon est calculé exactement par l'application), la marche, le départ du début, le tempo et la mesure, à chaque échantillon. *clock* : une porte par pas (double croche : 240 tics, croche, noire, ou la mesure), haute pendant les *Width* premiers tics du pas, à partir du tic qui entre dans le pas (3.45.0 : une fonction du tic, sans franchissement à détecter ; pas de porte à la reprise au milieu d'un pas, ni pour un petit recul de la position) ; *reset* : une porte de 2 ms quand la lecture part du début ; *run* ; *Tempo* : celui de la ligne de temps. Ses portes tombent ainsi à l'échantillon exact du tic, le même dans deux onglets qui partagent la carte son. Les tests (`tests/library/syncclock.test.ts`) vérifient les fronts à l'échantillon près (une double croche à 120 BPM : 6000 échantillons à 48 kHz, et à 44,1 kHz le tic arrondi au-dessus), la mesure à 3 temps, la reprise au milieu d'un pas et un recul de la position.

Un test de bout en bout joue la voix séquencée : Clock → Clock du Sequencer, pitch → Quantizer → Pitch du VCO, gate → Gate de l'ADSR, enveloppe → Gain du VCA. Elle est juste à moins de 5 cents.
:::
