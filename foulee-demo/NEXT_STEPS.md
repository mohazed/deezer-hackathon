# Foulée : ce qui reste à faire

Mis à jour le 28 nov. 2026 (passe v3, lane D). Court et actionnable. Les commandes se lancent depuis `foulee-demo/`.

## Avant le tournage (checklist)

- [ ] Mac et téléphone sur le même Wi-Fi. Trouver l'IP : `ipconfig getifaddr en0` (aujourd'hui `192.168.16.94`).
- [ ] Serveur téléphone : `cd web && npx vite --host --port 5174`, puis sur le téléphone ouvrir `http://<IP-LAN>:5174`.
- [ ] Raccourcis de tournage : `?calib=10` (calibration de 10 s au lieu de 3 min), `?surprise=<deezerId>` (chanson surprise en muscu), `#entry` (va directement à l'écran d'entrée), `#lecteur` (ancien lecteur libre).
- [ ] Faire un tour complet Run : objectif 10 km en 50 min, Lecture, Sprint, Récup, Terminer. Vérifier le résumé : courbe de cadence, « X t'a fait passer de … à … pas/min », carte stat artiste.
- [ ] Faire un tour complet Muscu puis Hyrox : GO, une série, repos, les 10 dernières secondes, Quitter. Le résumé doit afficher « interrompue », le bon style, les séries et le volume.
- [ ] Voter « J'aime » sur 2 ou 3 titres dans le résumé, puis rouvrir Musique : le badge « Adaptative » cite tes votes.
- [ ] Vider les votes avant la prise propre : dans la console, `localStorage.removeItem('foulee.taste.v1'); localStorage.removeItem('foulee.votes.v1')`.
- [ ] Téléphone : luminosité au max, mode Ne pas déranger, volume vérifié, écouteurs Bluetooth appairés (Play/Pause sur l'écouteur = GO en muscu).
- [ ] `cd web && npx tsc -b && npx vitest run` passe avant la prise.

## Morceaux complets (compte Deezer Premium)

Sans connexion, l'appli joue les extraits de 30 s (au plus une reprise par titre). Avec un compte Premium connecté, le moteur choisit toujours les titres (BPM des extraits), coupe l'audio des extraits et le SDK Deezer joue le morceau complet du même titre (départ à 20 s, volume baissé quand le coach parle).

1. Une fois : installer le SDK privé avec le jeton JFrog du staff (ne pas le coller dans le code ni dans le chat) :
   `cd foulee-demo/web && read -rs JFROG_TOKEN && export JFROG_TOKEN && node ../deezer-kit/unaite-deezer-sample-typescript/scripts/install-sdk.mjs && unset JFROG_TOKEN`
2. `DEEZER_CLIENT_ID` et `DEEZER_APP_ID` dans le `.env` racine (déjà fait, non commité).
3. `npm run dev:deezer` puis ouvrir **http://localhost:3000** (pas une IP : le callback OAuth est enregistré sur cette origine).
4. Accueil → « Se connecter avec Deezer » → mot de passe tapé sur la page Deezer → retour sur l'appli « Morceaux complets activés ».

Limite : le téléphone ne peut pas ouvrir localhost:3000 du Mac (sauf redirection de port USB sur Android). Pour le tournage sur téléphone, les extraits restent la solution ; les morceaux complets marchent sur l'ordinateur.

## DA Cadence (nouveau nom)

- L'appli s'appelle **Cadence** (« Ta musique suit ta foulée. » / « Le DJ qui court à ton rythme »). Logo : grille de séquenceur 5×5 qui dessine un C, tête de lecture blanche (`web/src/ui/brand.tsx`, `public/favicon.svg`).
- Palette : #A238FF (violet Deezer), #0F0D13 (fond), #2A2535 (surfaces), #FFFFFF ; titres et chiffres en Space Grotesk Bold, texte en Figtree (proche de Deezer).
- Le code et les dossiers gardent le nom technique `foulee` (pas de renommage de fichiers avant la démo).
 et durée

- Catalogue élargi depuis 14 playlists éditoriales Deezer (`pipeline/import_editorial.sh`), nouveau genre **Rap FR** (bouton, tuile d'accueil, chatbot). Les titres grossiers sont filtrés : le DJ lit les titres à voix haute.
- **Plus de « TikTok »** : chaque extrait de 30 s devient une version longue (40 s à 1 min 30 selon le morceau) en rejouant 8 ou 4 mesures autour du refrain, calées sur les temps forts (`web/src/engine/extend.ts`, Run et muscu). Les vrais titres complets demandent le SDK Deezer (Premium + connexion), voir le kit dans `deezer-kit/`.
- Playlists de séance plus longues (jusqu'à 36 titres) et tirées au hasard parmi les bons matchs, et le moteur fait tourner les morceaux équivalents : deux séances ne se ressemblent plus.
- Après un `git pull` : `python3 pipeline/get_previews.py` pour télécharger les extraits (pas dans git).

## Coach + DJ (script de séance)

- Au lancement d'une séance, `web/src/script/content.ts` écrit le script à partir de la séance : le **DJ** nomme chaque morceau quand il arrive (artiste, titre, cadence, époque) et le **coach** coache (exercice, série X sur Y, reps, charge, consigne technique, ce qui suit pendant le repos, kilomètres et objectif). Run : intro DJ à chaque nouveau morceau, sinon une consigne technique ; fin de sprint et récup citent le morceau. Muscu : chaque série annoncée, puis le DJ nomme le morceau de la série.
- Rendu en arrière-plan avec Gradium via `POST /api/tts` (`web/server/tts.ts`, clé lue dans `.env`, cache disque dans `voice/raw/live/`, 2 requêtes Gradium max en parallèle). ~30 s pour une séance complète la première fois, instantané ensuite (cache). Hors ligne : les répliques génériques restent.
- Pour la prise : ouvrir la séance, attendre ~30 s avant Lecture / GO pour que tout soit prêt.

## Démo / pitch

- Raconter la boucle : je choisis mon coach et ma musique → la musique suit mes pas (transition walkman, sprint calé sur le « go ») → résumé avec stats et votes → la playlist suivante s'adapte.
- Mettre à l'écran les preuves d'hyper-personnalisation : la playlist générée depuis le chat, le badge « Adaptative », la cadence cible calculée depuis l'objectif, la carte « Stat artiste ».
- Accroche artistes : « Ton titre a fait accélérer 1 coureur de +5 % ». C'est la donnée que Deezer peut vendre ou offrir aux artistes (Deezer for Creators).
- Plan B si le réseau tombe : tout marche hors ligne (catalogue local, voix pré-rendues, parseur musical local).
- Préparer une playlist Deezer publique à importer en direct (lien court déjà copié dans le presse-papier du téléphone).

## Produit (vision)

- **Mode vocal « Hey Deezer »** : parler au coach en courant (« plus de Drake », « coupe le sprint »), via la reconnaissance vocale du navigateur, puis un LLM.
- **Vrai capteur de cadence** : `DeviceMotionEvent` (accéléromètre du téléphone, permission iOS à demander sur un geste), détection de pics → pas/min, puis remplacer le curseur simulé. Plus tard : montre (HealthKit / Garmin).
- **Voix Gradium en direct** (la clé est là, toutes les voix pré-rendues sont déjà en Gradium) : répliques générées à la volée depuis le prompt du coach (`POST /api/coach-lines`), sinon on garde les voix pré-rendues.
- **Titres Deezer complets** : aujourd'hui extraits de 30 s. Il faut l'API ou le SDK partenaire Deezer (lecture complète, droits), et analyser le BPM et les temps forts côté serveur.
- **Tableau de bord artiste** : agréger anonymement le gain de cadence par titre (« +5 % en moyenne sur 1 200 coureurs »), classement des titres qui font courir, export pour les labels.
- **Playlists adaptatives** : apprendre des votes, des passages au titre suivant et des titres qui font accélérer, pour la séance suivante comme pendant la séance.
- **Muscu** : historique des charges, progression automatique (+2,5 kg quand toutes les séries sont réussies), partage de séance.

## Commandes utiles

- **Régénérer les voix des coachs avec Gradium** : la clé est lue dans `.env` à la racine (`GRADIUM_API_KEY=…`, ignoré par git). `python3 voice/build_coaches.py` (tous les coachs, ~70 s par coach ; ne pas en lancer plus de 3 à la fois), puis `python3 voice/build_coaches.py --validate`. Voix et réglages (`temp`, `padding_bonus`) par coach dans `voice/coaches/lines.json`. Voix partagées (artiste, ami, ancien lecteur) : `cd voice && python3 generate.py --variant gradium --force`.
- **Rendu hors ligne d'un seul coach** : `python3 voice/build_coaches.py --only zen,mamie`
- **Préparer une playlist Deezer** (BPM et temps forts calculés avec beat_this) : `cd pipeline && .venv/bin/python deezer_import.py <lien-ou-id-playlist>`.
- **Tests et typage** : `cd web && npx tsc -b && npx vitest run`

## Dette technique

- Le résumé de course lit la cadence par la poignée de debug `globalThis.__foulee` (voir `web/src/stats/recorder.ts`), car `RunScreen` garde son moteur pour lui. À faire : que `RunScreen` passe `samples` dans `SummaryData` (App les utilise déjà en priorité), ou qu'il expose l'objet `engine`.
- Les votes du résumé (`foulee.votes.v1`) et les goûts de la playlist adaptative (`foulee.taste.v1`) sont deux stockages : en garder un seul.
- Les titres Deezer importés sont analysés dans le navigateur (moins précis que beat_this : temps fort parfois décalé de 2 temps). Pour la démo, préférer une playlist préparée avec `deezer_import.py`.
- Les routes `/api/deezer` n'existent que sur le serveur de dev Vite (pas en build de prod).
- `SummaryData` (dans `RunScreen.tsx`) et `SessionSummary` (dans `stats/index.ts`) se recouvrent. Il faut en garder un seul, dans `session/types.ts`.
- Pas de tests de composants React (seulement les fonctions pures). Ajouter Testing Library pour Entry et Summary si le temps le permet.
- Les extraits Deezer expirent (URL signées) : prévoir de les rafraîchir avant chaque démo hors catalogue local.
