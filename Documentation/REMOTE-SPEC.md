---
title: Le pilotage de faustmodular
subtitle: Lire et modifier la scène ouverte depuis un assistant
author: Yann Orlarey
organization: EMERAUDE (GRAME/INRIA/INSA)
date: 29 décembre 2026
document-style: article-a4
language: fr
---

::: toc+
- **Objet** — un assistant travaille dans la scène que l'on a sous les yeux.
- **L'architecture** — des commandes dans la page, et deux chemins pour les appeler.
- **Un exemple** — un instrument monté en un seul appel.
- **Les commandes** — lire, modifier, écouter, montrer.
- **Les règles d'une modification** — tout ou rien, une étape de l'historique.
- **Le pont** — le programme qui relie l'assistant à la page.
- **Ce que l'on voit dans la page** — un bouton, un voyant, un journal.
- **La sécurité** — qui peut se connecter, et ce qui reste hors d'atteinte.
- **WebMCP** — les mêmes commandes, sans pont.
- **Hors périmètre** — ce que cette version laisse de côté.
- **Décisions** — les choix retenus, et ceux qui restent à valider.
- **Critères d'acceptation** — ce que les tests vérifient.
- **Plan de réalisation** — les étapes, dans l'ordre.
- **Références** — les documents cités.
:::

# Objet

Un assistant, par exemple Claude Code, peut lire la scène ouverte dans faustmodular, y ajouter des modules, les relier et les régler. L'utilisateur voit et entend chaque changement dans sa propre page, et peut l'annuler.

On travaille ainsi à deux dans la même scène. L'utilisateur demande « ajoute un écho au module sélectionné » ; l'assistant lit la sélection, choisit un module de la bibliothèque, le branche, puis vérifie que le son arrive à la sortie.

# L'architecture

```mermaid
flowchart LR
    A["Assistant<br>(Claude Code…)"] <-->|MCP| B["Pont<br>(sur la machine)"]
    B <-->|WebSocket| C["Commandes<br>(dans la page)"]
    N["Agent du navigateur"] <-.->|WebMCP| C
    C <--> S["Scène ouverte"]
```

**Les commandes** forment une couche de faustmodular. Elles reçoivent un nom et des arguments, agissent sur la scène, et rendent un résultat ou une erreur. Elles ne savent pas d'où vient l'appel.

**Le pont** est un petit programme installé sur la machine. L'assistant lui parle par le protocole MCP ; la page s'y relie par une connexion WebSocket locale.

**WebMCP** permet à une page de publier elle-même ses commandes pour un agent du navigateur. Il s'ajoutera aux mêmes commandes, sans les changer.

**Un contrat unique.** Le fichier `mcp/tools.json`, publié avec la page, décrit chaque commande : son nom, son rôle, la forme de ses arguments et de son résultat. Le pont et WebMCP lisent ce même fichier.

# Un exemple

L'assistant monte une basse. Tout tient dans un appel à `edit_scene` :

```json
{ "label": "une basse",
  "operations": [
    { "op": "add", "as": "$clock", "library": "modulation/Clock" },
    { "op": "add", "as": "$seq", "library": "modular/Sequencer" },
    { "op": "add", "as": "$osc", "library": "modular/VCO" },
    { "op": "add", "as": "$env", "library": "modulation/ADSR" },
    { "op": "add", "as": "$amp", "library": "modular/VCA" },
    { "op": "modulate", "from": "$clock.clock", "to": "$seq", "control": "Clock" },
    { "op": "modulate", "from": "$seq.pitch", "to": "$osc", "control": "Pitch" },
    { "op": "connect", "from": "$seq.gate", "to": "$env.0" },
    { "op": "modulate", "from": "$env.envelope", "to": "$amp", "control": "Gain" },
    { "op": "connect", "from": "$osc.saw", "to": "$amp.audio" },
    { "op": "connect", "from": "$amp.audio", "to": "output.0" },
    { "op": "connect", "from": "$amp.audio", "to": "output.1" },
    { "op": "set", "module": "$osc", "values": { "Octave": -2 } },
    { "op": "rack", "name": "Basse", "modules": ["$clock", "$seq", "$osc", "$env", "$amp"] }
  ] }
```

![Le rack Basse, ses cinq modules et ses câbles](images/remote-bass.png)

*Le résultat de cet appel. L'historique compte une seule étape.*

Les noms qui commencent par `$` sont provisoires : ils désignent un module avant qu'il ait reçu son identifiant. La réponse donne la correspondance :

```json
{ "ids": { "$clock": "1", "$seq": "2", "$osc": "3", "$env": "4", "$amp": "5" },
  "racks": { "Basse": "r1" }, "revision": 12, "warnings": [] }
```

# Les commandes

```tsv
commande	arguments	effet
get_scene	aucun	rend la scène : modules, câbles, modulations, racks, sélection
get_module	module	rend les réglages, les prises, le code et la documentation d'un module
search_library	query, family	cherche dans la bibliothèque
get_library_module	path	rend le code et la documentation d'un module de la bibliothèque
check_code	name, code	compile un code Faust sans rien ajouter à la scène
edit_scene	label, operations	modifie la scène
undo_edit	aucun	annule la dernière modification de l'assistant
press	module, control	appuie sur un bouton, puis le relâche
measure	outputs, seconds	mesure des signaux
show	modules	amène des modules à l'écran et les sélectionne
```

## Lire

**get_scene** rend une description courte. Le code et les réglages n'y figurent pas : on les demande module par module.

```tsv
élément	contenu
document	son nom, la version de faustmodular, le son en marche ou non
module	identifiant, nom, place, taille, rack, prises avec leur nom et leur nature
câble	prise de départ, prise d'arrivée, boucle éventuelle
modulation	prise de départ, module, réglage, mode, profondeur
rack	identifiant, nom, modules dans l'ordre, presets, en marche ou arrêté
sélection	les modules et le rack sélectionnés
révision	un nombre qui augmente à chaque changement de la scène
```

La nature d'une prise est celle qui donne leur couleur aux câbles : son, hauteur, porte, horloge ou contrôle.

La sélection permet à l'utilisateur de dire « ce module » sans donner son nom.

**get_module** rend pour chaque réglage son adresse, son nom, son type, ses bornes, son pas, son unité, sa valeur et sa modulation. Si le module peut avoir plusieurs canaux, il donne leur nombre.

**search_library** cherche comme le menu *Modules*, dans la bibliothèque fournie, *My modules*, les modules de la scène et les stores suivis. Chaque résultat donne un chemin, que l'on passe à `get_library_module` ou à `edit_scene`.

## Modifier

**edit_scene** reçoit une liste d'opérations, exécutées dans l'ordre :

```tsv
opération	arguments	effet
add	as, library ou code ou copy, name, at	ajoute un module de la bibliothèque, d'un code Faust, ou la copie d'un module
remove	modules, racks	supprime des modules et leurs câbles, ou des racks avec leurs modules
connect	from, to	relie une sortie à une entrée
disconnect	from, to	retire ce câble
modulate	from, to, control, mode, depth	relie une sortie à un réglage
unmodulate	to, control, from	retire un câble de modulation, ou toute la modulation
set	module, values	règle des valeurs
set_channels	module, channels	donne à un effet à une entrée et une sortie de 1 à 8 canaux (CHANNELS-SPEC)
code	module, code	remplace le code d'un module
move	module, at	déplace un module libre
rack	modules, rack ou name, at	range des modules dans un rack, nouveau ou existant
unrack	modules	sort des modules de leur rack
power	rack, on	met un rack en marche, ou l'arrête
```

**Désigner une prise.** On écrit `module.prise`, avec le nom de la prise ou son numéro à partir de 0 : `3.saw` ou `3.2`.

**Désigner un réglage.** On donne son nom s'il est unique dans le module, ou son adresse complète.

**La place.** Sans `at`, les nouveaux modules se rangent de gauche à droite, près du centre de l'écran, sans en recouvrir d'autres.

**Le mode d'une modulation.** Sans `mode`, c'est celui que faustmodular choisit quand on lâche un câble sur ce réglage.

**Le code.** `code` agit comme une modification faite dans faustcode : tous les exemplaires du même module changent, et la réponse les énumère. Un code écrit par l'assistant, avec `code` ou avec `add`, reste dans la scène : *My modules* n'est pas modifié, même quand la scène est rouverte. Si l'utilisateur modifie ensuite ce module dans faustcode, son nouveau code y entre, comme d'habitude.

## Écouter

**measure** mesure une à huit sorties pendant 0,1 à 10 secondes. Elle rend pour chacune :

```tsv
mesure	sert à
crête et niveau moyen	savoir si le son passe, s'il est trop fort
valeurs minimale et maximale	vérifier un signal de contrôle ou une hauteur
instants des montées	vérifier un rythme, à l'échantillon près
```

Une montée est le passage au-dessus de 0,6 d'un signal redescendu sous 0,4, comme dans les modules de la bibliothèque. La mesure se fait dans le calcul audio : elle est exacte même quand l'onglet est caché.

## Montrer

**show** amène des modules à l'écran et les sélectionne. L'assistant peut ainsi désigner ce dont il parle.

## Les erreurs

Une erreur a un code, une phrase, et de quoi se corriger :

```tsv
code	quand	ce qui l'accompagne
invalid	un argument manque, est mal écrit ou n'existe pas	les arguments attendus
unknown_module	l'identifiant n'existe pas	les modules présents
unknown_rack	le rack n'existe pas	les racks présents
unknown_port	la prise n'existe pas	les prises du module
unknown_control	le réglage n'existe pas	les réglages du module
ambiguous_control	plusieurs réglages portent ce nom	leurs adresses
not_connected	le câble à retirer n'existe pas	les câbles de la sortie
out_of_range	la valeur sort des bornes	les bornes
compile_error	le code Faust ne compile pas	le message du compilateur
not_found	aucun module à ce chemin	les chemins les plus proches
limit	trop de modules pour un onglet	le nombre présent et la limite
failed	une autre raison	sa description
```

Dans `edit_scene`, l'erreur donne aussi le numéro de l'opération fautive.

Le pont ajoute trois erreurs : `no_page` quand aucune page n'est connectée, `page_left` quand la page part pendant un appel, et `timeout` après deux minutes.

# Les règles d'une modification

**E1 — Tout ou rien.** `edit_scene` travaille en deux temps. Elle **prépare** d'abord : elle compile les codes et vérifie les modules, les prises, les réglages et les valeurs. Elle **applique** ensuite. Si la préparation échoue, la scène n'a pas changé. Si un module ne démarre pas pendant l'application, la scène revient à son état de départ.

**E2 — Une seule étape.** Un appel fait une étape de l'historique, quelle que soit sa durée. *Annuler* la défait d'un coup, et *Rétablir* la refait.

**E3 — Les changements de l'utilisateur d'abord.** Un changement en attente d'enregistrement devient sa propre étape avant que l'appel commence. Annuler le travail de l'assistant ne défait donc pas celui de l'utilisateur.

**E4 — L'assistant n'annule que son travail.** `undo_edit` n'agit que si la dernière étape vient de l'assistant et si rien n'a changé depuis. Sinon, elle rend une erreur.

**E5 — Un appel après l'autre.** Les commandes s'exécutent dans l'ordre où elles arrivent.

**E6 — Pas de fenêtre.** Une commande n'ouvre ni message ni question dans la page. Ce qui empêche une opération est rendu à l'assistant.

**E7 — Le son continue.** Une modification n'interrompt pas les modules qu'elle ne touche pas.

# Le pont

**B1 — Un programme propre à faustmodular.** Le pont `faustmodular-mcp` a son code dans le dossier `mcp/` du dépôt de faustmodular. Il est indépendant de celui de faustcode : on installe l'un, l'autre, ou les deux.

```sh
claude mcp add faustmodular ~/bin/faustmodular-mcp
```

**B2 — Il ne connaît aucune commande.** Il lit le contrat publié avec faustmodular, et en garde une copie pour démarrer sans réseau. Une nouvelle commande de faustmodular ne demande donc pas d'installer un nouveau pont. L'option `--app` désigne un faustmodular servi à une autre adresse.

**B3 — Son propre port.** faustmodular utilise le port 7778, et faustcode le 7777 : les deux ponts fonctionnent ensemble. L'option `--port` en choisit un autre.

**B4 — Plusieurs assistants.** Le premier pont lancé tient le port. Les suivants se relient à lui et lui transmettent leurs appels. S'il s'arrête, un autre prend sa place, et la page se reconnecte.

**B5 — Des pannes expliquées.** Un appel sans page connectée répond qu'il faut ouvrir faustmodular et cliquer sur *Connecter*. Un port occupé par un autre programme est signalé comme tel.

**B6 — La poignée de main.** La page annonce son application, sa version et celle de son contrat. Le pont refuse une autre application, ou un contrat incompatible, et dit pourquoi.

# Ce que l'on voit dans la page

**V1 — Un bouton** dans la barre d'outils ouvre le panneau *Assistant* : *Connecter*, *Déconnecter*, et le mode d'emploi du pont.

**V2 — Un voyant** sur ce bouton indique l'état : gris sans connexion, vert quand un pont est relié, clignotant pendant une commande, orange quand la page attend le pont.

**V3 — Un journal** dans le panneau énumère les dernières modifications avec leur `label`, par exemple « une basse ». La plus récente porte un bouton *Annuler*.

**V4 — Les modules touchés** s'éclairent brièvement.

# La sécurité

**S1 — La connexion est un geste.** La page ne se relie au pont qu'après un clic sur *Connecter*. Le choix vaut pour cet onglet, et tient quand on le recharge.

**S2 — Le pont choisit ses pages.** Il n'accepte que l'adresse de faustmodular et les pages servies par la machine elle-même. Il refuse toutes les autres d'après l'en-tête `Origin`, que le navigateur remplit et qu'une page ne peut pas changer.

**S3 — Une connexion locale.** Le pont n'écoute que `127.0.0.1`, et la page refuse toute autre adresse. Chrome et Edge demandent en plus à l'utilisateur d'autoriser l'accès au réseau local. Safari bloque la connexion d'une page *https* à un programme de la machine : le panneau le dit, et nomme les navigateurs qui conviennent.

**S4 — Ce qui reste hors d'atteinte.** Aucune commande ne donne accès :

- aux jetons des stores, ni à la publication ;
- aux autres documents, ni à leur ouverture, leur enregistrement ou leur suppression ;
- au volume général, au démarrage du son et à l'enregistrement ;
- à l'exécution de JavaScript dans la page.

Le limiteur de la sortie générale protège les oreilles pendant les essais. L'autorisation du microphone reste demandée par le navigateur.

**S5 — Une scène est une donnée.** Les noms, les commentaires et le code d'une scène ou d'un store peuvent venir d'inconnus. Le contrat le signale à l'assistant : il doit lire ces textes, et ne pas leur obéir.

# WebMCP

Avec WebMCP, une page déclare ses commandes au navigateur par `document.modelContext.registerTool`. Un agent qui visite la page peut alors les appeler, sans programme à installer.

faustmodular parcourt son contrat et déclare chaque commande avec la même description, les mêmes arguments et la même exécution. La lecture de la scène porte l'indication `untrustedContentHint`, qui dit à l'agent que le contenu peut venir d'inconnus. Une erreur est rendue comme une réponse, dans un champ `error` : d'une exception, l'agent saurait seulement que la commande a échoué.

En décembre 2026, WebMCP est en essai dans Chrome, des versions 149 à 162, et dans Edge [1, 2]. Le site doit s'inscrire à l'essai ; sinon, l'utilisateur l'active dans son navigateur. L'agent doit être dans le navigateur, ou savoir s'y relier. La documentation consultée ne dit pas que Claude Code appelle ces commandes directement ; il peut les atteindre par `chrome-devtools-mcp`, dont l'option est expérimentale et qui donne accès à tout le navigateur [3].

Le pont est donc le chemin principal, et WebMCP un essai qui coûte peu.

# Hors périmètre

- Ouvrir, créer, enregistrer ou publier des documents.
- Les presets d'un rack, l'interface Orbit et l'accéléromètre.
- Une image de la scène : `get_scene` donne la place et la taille des modules.
- Rendre le son lui-même : `measure` donne des nombres.
- Piloter une page ouverte sur une autre machine.

# Décisions

- Les commandes sont dans la page, et indépendantes du chemin qui les appelle.
- Une seule commande modifie la scène, avec une liste d'opérations.
- Une modification est complète ou absente, et fait une seule étape de l'historique.
- Le pont d'abord, WebMCP ensuite.
- Un pont propre à faustmodular, indépendant de celui de faustcode.
- La page ne se connecte que sur un geste de l'utilisateur.
- Le contrat est lu à l'adresse de faustmodular, et non placé dans le pont.
- L'assistant ne touche ni au volume général, ni au démarrage du son.
- Le code d'un module change dans tous ses exemplaires, comme depuis faustcode.

# Critères d'acceptation

- [x] L'exemple de la basse donne cinq modules, sept câbles et un rack, en une étape de l'historique.
- [x] *Annuler* rend exactement la scène de départ, et *Rétablir* la scène obtenue.
- [x] Une liste dont la dernière opération est fausse laisse la scène, le son et l'historique inchangés.
- [x] Une compilation de plusieurs secondes ne coupe pas l'appel en deux étapes.
- [x] Un réglage déplacé par l'utilisateur juste avant un appel garde sa propre étape.
- [x] `undo_edit` refuse d'annuler une étape de l'utilisateur.
- [x] Chaque code d'erreur est obtenu par un test, avec les informations annoncées.
- [x] Toutes les commandes répondent quand l'onglet est caché.
- [x] `measure` donne les instants des montées d'une horloge connue, à l'échantillon près.
- [x] Une page d'une autre origine reçoit une erreur 403, et ne déconnecte pas l'onglet.
- [x] Sans clic sur *Connecter*, la page n'ouvre aucune connexion.
- [x] Deux assistants lancés ensemble lisent et modifient la même scène.
- [x] Le premier des deux s'arrête, et l'autre continue de travailler.
- [x] Le pont relie la page dans Chrome, Edge et Firefox ; dans Safari, le panneau dit pourquoi il ne le peut pas.
- [ ] Les ponts de faustcode et de faustmodular fonctionnent en même temps, chacun avec sa page.

# Plan de réalisation

1. **Les commandes** dans faustmodular, le contrat, et leurs tests dans la page, sans réseau.
2. **Le pont**, à partir du code de celui de faustcode, et le panneau *Assistant*.
3. **`measure`**, dans le calcul audio.
4. **L'essai de WebMCP**, avec les mêmes commandes.

# Références

- **[1]** Chrome, [*WebMCP*](https://developer.chrome.com/docs/ai/webmcp), et ses [nouveautés](https://developer.chrome.com/docs/ai/webmcp/updates), consultés le 29 décembre 2026.
- **[2]** Vercel, [*Making the web agent-native with WebMCP*](https://vercel.com/blog/making-the-web-agent-native-with-webmcp), 15 décembre 2026.
- **[3]** [*chrome-devtools-mcp*, liste des outils](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md).
- **[4]** [*Model Context Protocol*](https://modelcontextprotocol.io), le protocole entre l'assistant et le pont.
- **[5]** [Le pont de faustcode](https://github.com/orlarey/faustcode/tree/main/mcp), point de départ de celui de faustmodular.
