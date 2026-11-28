# Foulée : ce qui reste à faire

Mis à jour le 28 nov. 2026 (passe v3, lane D). Court et actionnable. Les commandes se lancent depuis `foulee-demo/`.

## Avant le tournage (checklist)

- [ ] Mac et téléphone sur le même Wi-Fi. Trouver l'IP : `ipconfig getifaddr en0` (aujourd'hui `192.168.16.94`).
- [ ] Serveur téléphone : `cd web && npx vite --host --port 5174`, puis sur le téléphone ouvrir `http://<IP-LAN>:5174`.
- [ ] Raccourcis de tournage : `?calib=10` (calibration de 10 s au lieu de 3 min), `?surprise=<deezerId>` (chanson surprise en muscu), `#entry` (va directement à l'écran d'entrée), `#lecteur` (ancien lecteur libre).
- [ ] Faire un tour complet Run : objectif 10 km en 50 min, Lecture, Sprint, Récup, Terminer. Vérifier le résumé : courbe de cadence, « X t'a fait passer de … à … pas/min », carte stat artiste.
- [ ] Faire un tour complet Muscu puis Hyrox : GO, une série, repos, les 10 dernières secondes, Quitter. Le résumé doit afficher « interrompue », le bon style, les séries et le volume.
- [ ] Voter « J'aime » sur 2 ou 3 titres dans le résumé, puis rouvrir Musique : le badge « Adaptative » cite tes votes.
- [ ] Vider les votes avant la prise propre : dans la console, `localStorage.removeItem('foulee.taste.v1')`.
- [ ] Téléphone : luminosité au max, mode Ne pas déranger, volume vérifié, écouteurs Bluetooth appairés (Play/Pause sur l'écouteur = GO en muscu).
- [ ] Vérifier qu'aucune voix de coach n'est en cours de régénération (`web/public/audio/coaches/**` stable).
- [ ] `cd web && npx tsc -b && npx vitest run` passe avant la prise.

## Démo / pitch

- Raconter la boucle : je choisis mon coach et ma musique → la musique suit mes pas (transition walkman, sprint calé sur le « go ») → résumé avec stats et votes → la playlist suivante s'adapte.
- Mettre à l'écran les preuves d'hyper-personnalisation : la playlist générée depuis le chat, le badge « Adaptative », la cadence cible calculée depuis l'objectif, la carte « Stat artiste ».
- Accroche artistes : « Ton titre a fait accélérer 1 coureur de +5 % ». C'est la donnée que Deezer peut vendre ou offrir aux artistes (Deezer for Creators).
- Plan B si le réseau tombe : tout marche hors ligne (catalogue local, voix pré-rendues, parseur musical local).
- Préparer une playlist Deezer publique à importer en direct (lien court déjà copié dans le presse-papier du téléphone).

## Produit (vision)

- **Mode vocal « Hey Deezer »** : parler au coach en courant (« plus de Drake », « coupe le sprint »), via la reconnaissance vocale du navigateur, puis un LLM.
- **Vrai capteur de cadence** : `DeviceMotionEvent` (accéléromètre du téléphone, permission iOS à demander sur un geste), détection de pics → pas/min, puis remplacer le curseur simulé. Plus tard : montre (HealthKit / Garmin).
- **Voix Gradium en direct** dès qu'on a la clé : répliques générées à la volée depuis le prompt du coach (`POST /api/coach-lines`), sinon on garde les voix pré-rendues.
- **Titres Deezer complets** : aujourd'hui extraits de 30 s. Il faut l'API ou le SDK partenaire Deezer (lecture complète, droits), et analyser le BPM et les temps forts côté serveur.
- **Tableau de bord artiste** : agréger anonymement le gain de cadence par titre (« +5 % en moyenne sur 1 200 coureurs »), classement des titres qui font courir, export pour les labels.
- **Playlists adaptatives** : apprendre des votes, des passages au titre suivant et des titres qui font accélérer, pour la séance suivante comme pendant la séance.
- **Muscu** : historique des charges, progression automatique (+2,5 kg quand toutes les séries sont réussies), partage de séance.

## Commandes utiles

- **Régénérer les voix des coachs avec Gradium** (dès que `GRADIUM_API_KEY` est défini, détails dans `voice/README.md`) :
  1. Remplacer les `REPLACE_*` de `voice/coaches/lines.json` par de vrais `gradiumVoiceId`.
  2. `GRADIUM_API_KEY=... python3 voice/build_coaches.py --engine gradium --force`
  3. `python3 voice/build_coaches.py --validate`
- **Rendu hors ligne d'un seul coach** : `python3 voice/build_coaches.py --only zen,mamie`
- **Préparer une playlist Deezer** (BPM et temps forts calculés avec beat_this) : `cd pipeline && .venv/bin/python deezer_import.py <lien-ou-id-playlist>` (script ajouté par la lane B ; s'il manque, utiliser la chaîne `fetch.py → analyse.py → select_tracks.py → validate.py`, voir `pipeline/README.md`).
- **Tests et typage** : `cd web && npx tsc -b && npx vitest run`

## Dette technique

- Le résumé de course lit la cadence par la poignée de debug `globalThis.__foulee` (voir `web/src/stats/recorder.ts`), car `RunScreen` garde son moteur pour lui. À faire : que `RunScreen` passe `samples` dans `SummaryData` (App les utilise déjà en priorité), ou qu'il expose l'objet `engine`.
- L'import et la recherche Deezer passent par des adaptateurs tolérants (`web/src/stats/adapters.ts`). Il faut les aligner sur les vraies signatures de `web/src/playlist/index.ts` une fois la lane B fusionnée. Les titres importés doivent aussi pouvoir être joués par le moteur de course, qui ne lit que `catalog.json` aujourd'hui.
- Les votes vivent en double, en local (`foulee.taste.v1`) et dans le stockage de la lane B. Il faut garder une seule source.
- `SummaryData` (dans `RunScreen.tsx`) et `SessionSummary` (dans `stats/index.ts`) se recouvrent. Il faut en garder un seul, dans `session/types.ts`.
- Pas de tests de composants React (seulement les fonctions pures). Ajouter Testing Library pour Entry et Summary si le temps le permet.
- Les extraits Deezer expirent (URL signées) : prévoir de les rafraîchir avant chaque démo hors catalogue local.
