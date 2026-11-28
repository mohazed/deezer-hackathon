# Deezer Hackathon playbook

Paris, 28–29 November 2026. Researched on 25 November 2026. Facts marked "tested" or "checked" were verified directly that day; everything else says where it comes from. Section 14 lists what could not be verified.

## 1. The short version

**Build Dédicace: a song, sent with a voice.**

An AI radio host asks you why a song matters to you, keeps the best 10–15 seconds of your answer, and whoever receives the song hears your voice over the intro before the track plays. Open the demo with a juror's own memory. Close it on the artist side: the same engine lets artists record real, approved voice notes that fans hear and can put questions to.

Three reasons it tops the scoring:

1. **The demo is personal and live.** About 45 seconds after naming a song, a juror hears their own story, edited and mixed, leading into that song.
2. **It fits where Deezer is going.** Deezer competes on values (human artists, consent, transparency) and has no voice feature yet. Spotify validated the need in August 2026 with text-only notes on playlists.
3. **Most teams will make the AI talk. Dédicace makes people talk.** Talking DJs and voice-to-playlist are shipped by every major service, and Deezer's own hackathon organiser once dismissed voice control as too obvious an idea.

Two conditions change the pick:

- No front-end or audio person on the team: build idea 3 (Dis pourquoi) instead.
- Three or four ML people who like leaderboards: take the data track (section 13).

## 2. The event, and how it will probably be judged

| | |
|---|---|
| When and where | Sat 28 Nov 09:30 to Sun 29 Nov 19:00, Deezer HQ, 24 rue de Calais, Paris 9 |
| Organiser | Unaite (federation of AI student clubs), with Deezer and Gradium |
| Size | About 80 registered on Luma on 25 Nov; teams of 3–4; on site only |
| Tracks | (1) New-gen audio experience, with Gradium voice models. (2) Data challenge |
| Criteria, jury, prizes | **Not published anywhere.** Ask at kickoff |

With no official criteria, the rubric in section 3 is reconstructed from four kinds of evidence.

**How Unaite runs finals.** At its ShipFast and Iterate hackathons the jury picked five finalists, who each gave a five-minute live demo; ShipFast ruled slides out. Expect a first screening (a table visit, or a repo plus a short video) before any stage time.

**What has won Unaite and Paris voice hackathons.**

- **FishMe** (Unaite × Apple × MWM Build Challenge, October 2026): photograph your catch, learn the species and whether you may keep it. Built by three business students with no iOS experience, according to their own posts.
- **AvoPoint** (ShipFast, 2025): reads a traffic ticket and drafts the appeal.
- **ApplePie** ({Tech: Europe} Paris, 2026, Gradium among the sponsors): records elders' stories and turns them into a podcast. A sponsor's write-up praised the personal concept and the solid execution.

The pattern is one concrete person, one concrete moment, working end to end. None of the three is technically deep.

**What Deezer's own juries have rewarded.** Deezer's internal hackathons gave awards for the most business-ready, most innovative and most fun project. They later asked every team to estimate time to production (under one sprint, under two, more) and used a jury of six managers from brand, data analytics, design, product, engineering and research. The organiser's write-up of a robot project that played Deezer by voice says the idea was "probably too obvious".

**Weights published by comparable events.**

| Event | Weights |
|---|---|
| Mistral hackathon, Paris 2025 | Demo 50, impact 25, creativity 15, pitch 10 |
| Anthropic hackathon, 2026 | Demo 30, impact 25, use of the sponsor's model 25, depth 20 |
| Gradium's own voice contest | Usefulness and originality 30, use of Gradium 30, reproducible findings 20, build quality 15, video 5 |
| HackEurope, Paris 2026 | Technical complexity, design, pitch, practical applicability, sponsor technology (unweighted) |

## 3. The rubric

Score each idea from 1 to 5 on each line; the total is out of 100.

| Criterion | Weight | A 5 looks like |
|---|---|---|
| Live demo with one magic moment | 25 | One end-to-end flow runs live, with sound, first try, and the jury feels something within 90 seconds |
| Deezer fit and shippability | 25 | A product manager can name the user and the screen it lives on, and believes it ships in one or two sprints |
| Freshness | 15 | Not shipped by Spotify, Apple, YouTube, Amazon or Deezer, and not what the next table is building |
| Voice technology is load-bearing | 15 | Remove Gradium and the demo breaks; it uses what Gradium cares about (turn-taking, names said right) |
| Feasible in about 30 hours | 10 | Works with 30-second previews, no lyrics, no user login |
| Story | 10 | One sentence a judge repeats an hour later |

Demo and fit carry half the weight because the finals are live demos and the host is a product company choosing features it could ship.

## 4. What Deezer wants right now

- **Human music, visibly.** Deezer receives about 90,000 fully AI-generated tracks a day, more than half of deliveries on peak days. It tags them, keeps them out of recommendations, and will ship a switch that hides them before the end of 2026. Its November 2026 survey with Ipsos found 80% of people want AI music labelled. Anything that generates music cuts against this.
- **Consent-based fan and artist features.** Remix Lab (June 2026) lets fans remix only artist-approved tracks, uses Deezer's own Spleeter instead of generative AI, and counts each play as a stream of the original. It lives in Deezer Club, the in-app fan programme, which the CEO presents as Deezer's way of offering fans more than plain streaming.
- **Algorithms the listener controls.** Flow is Deezer's personal endless mix. Flow Tuner (February 2026) and the 2025 algorithm settings let users switch genres on and off and edit what shapes their recommendations.
- **Sharing as human connection.** Cross-service playlist links, TikTok sharing, Shaker (group playlists that blend tastes), and My Deezer Year as a shareable story.
- **Differentiation on image and values.** The CEO has said catalogues barely differ between services, so people choose on what the brand stands for.
- **No voice feature yet.** None surfaced in Deezer's newsroom or features page.

## 5. What Gradium rewards

Gradium's own contest rubric gives 30% to use of its technology and names what counts: hard names said correctly, streaming, voice design, cloning, pronunciation dictionaries. Its CEO criticises voice agents that take strict turns like a two-way radio and stop at every "mhm". A Gradium post on 25 November said the real test of a demo is a crowded room, not an empty one. Its gallery already contains a text-to-speech radio host, so a plain talking DJ will not impress.

What the API gives you (docs checked 25 Nov):

- **Speech-to-text**, streaming, with an end-of-turn probability every 80 ms and keyword boosting for up to 500 single-word terms.
- **Text-to-speech**, streaming, with chunk timestamps, speed control, pauses and pronunciation dictionaries. There are no emotion tags and no singing.
- **Voice cloning** from about 10 seconds of audio, consent required. **Voice design** from a text prompt. **Live translation** between five languages in the speaker's own voice, with about 3 seconds of lag.
- **Gradbot**, an open-source loop that connects speech-to-text, any OpenAI-compatible LLM and text-to-speech, with turn-taking, barge-in and tool calls.
- **Languages:** English, French, German, Spanish, Portuguese.
- **Free-plan limits:** 1,500 characters per text-to-speech session and two concurrent sessions. Ask whether hackathon keys lift them.

There is no full-duplex conversation API and no official JavaScript SDK; browsers connect with a short-lived token minted by your server.

## 6. The shortlist, scored

| # | Idea | Demo | Fit | Fresh | Voice | Feasible | Story | Total |
|---|---|---|---|---|---|---|---|---|
| 1 | **Dédicace**: a song sent with a voice | 5 | 4.5 | 4 | 4.5 | 4 | 5 | **91** |
| 2 | **Dédicace, artist side**: approved artist voice notes | 4 | 5 | 4.5 | 4.5 | 3.5 | 5 | **89** |
| 3 | **Dis pourquoi**: skip and say why | 3.5 | 5 | 3 | 4 | 4 | 3.5 | 79 |
| 4 | **Shaker Live**: spoken group curation | 4 | 4.5 | 3 | 4 | 3.5 | 3.5 | 78 |
| 5 | **Écoute guidée**: ask the song | 5 | 3.5 | 3.5 | 3 | 3 | 4 | 76 |
| 6 | **Deezer les yeux fermés**: eyes-free Deezer | 3.5 | 3.5 | 2.5 | 4.5 | 4 | 4 | 72 |
| 7 | **Blind test vocal**: voice-hosted quiz | 4.5 | 3.5 | 2 | 4 | 3.5 | 3 | 71 |
| 8 | Voice DJ or voice-to-playlist | 3 | 3 | 1 | 3 | 4.5 | 2 | 55 |

The scores are my judgment. The gap between the top two and the rest is the real signal; ideas 3 to 5 are within a few points of each other, and team skills should decide between them.

**Do not build these.** Each is either shipped or against Deezer's stance.

- A synthetic DJ talking between tracks. Spotify's AI DJ has 94 million users and speaks French; YouTube Music tests AI hosts.
- Prompt or voice to playlist. Spotify, Apple, Amazon, YouTube and Deezer (Playlist with AI) all have it.
- Mood, selfie or "tell me about your day" to music. Deezer staff built the voice version at a 2018 hackathon.
- Generated songs or generative remixes. Deezer filters this content.
- A free-chatting AI clone of an artist. A K-pop product of this kind drew a public backlash in 2026.
- A Wrapped clone, or plain voice control of the player.

## 7. Idea 1 — Dédicace: a song, sent with a voice

"Dédicace" means both a listener's radio dedication and an artist's signed dedication, so one name covers both sides.

**The problem.** A shared song arrives as a link. In person, people say why: where they were, who it reminds them of. Spotify added text notes to playlists in August 2026 for this reason. Text is the weak version of the idea: people send 7 billion voice messages a day on WhatsApp alone (WhatsApp's 2022 figure).

**The product.**

1. You pick or name a song. A radio-style host asks one question about it, then one follow-up based on what you said.
2. The app keeps your best 10–15 seconds, cut at word boundaries and levelled.
3. The recipient opens a link: a short host intro, your voice over a quiet music bed, then the song comes up as you finish.
4. Several in a row make a playlist that speaks: a birthday gift, a trip, your year told by you.

The voice is a separate clip layered at playback. Nothing is generated, the recording is untouched, and the play counts as a normal stream, which is the principle Remix Lab uses.

**Where it lives in the app.** The share sheet of any track ("add your voice"), playlist creation ("tell the story"), and My Deezer Year, which was published in December last year. A voice note on a shared track is a one-sprint feature; the host interview and voiced playlists are two.

**The magic moment.** A juror names a song and answers one question for 20 seconds. Half a minute later the room hears that memory, edited and mixed, leading into the song. The juror scans a QR code and has it on their phone.

**Why the voice technology is load-bearing.**

- **An interviewer that lets you think.** People pause when they remember. Tune Gradium's end-of-turn probability for a careful listener (higher threshold, several consecutive steps) so the host does not cut in, and ignore "euh" and "mhm".
- **Names heard and said right.** French speech full of English titles and stylised artist names is where music voice apps break. Boost recognition with keywords from the catalogue, resolve with Deezer search, confirm aloud with the cover on screen, and give the host a pronunciation dictionary. Record 50 spoken requests, measure before and after, and show the number.
- **The edit.** Use the timestamped transcript to choose the excerpt and cut cleanly. Show the raw 30-second transcript beside the 12-second result.

**Five-minute demo.**

| Time | What happens |
|---|---|
| 0:00 | Hook, no slide: *The last song someone sent you arrived as a link. When a friend plays you a song in person, they tell you why. We built the why.* |
| 0:15 | Live. A juror names a song and holds the mic button. The host asks one question and one follow-up. The screen shows the transcript and the track found on Deezer |
| 2:15 | Playback. Host intro, the juror's voice over the music bed, the song rising as they finish. QR code on screen |
| 2:55 | Second act. *Same engine, other side.* A real artist's voice note plays before their track; a spoken question gets a real answer (section 8) |
| 3:40 | Why Deezer: 90,000 AI tracks a day, a brand built on human music, Remix Lab's consent model, time-to-production per piece |
| 4:25 | The measured result (names recognised before and after), then the close: *Spotify gave its algorithm a voice. Deezer can give the voice back to people.* |

**Architecture.**

```
Browser                                   Server (Python)
hold-to-talk mic, 24 kHz PCM  ───────►    Gradbot loop: Gradium STT (French, keyword boost)
                                            → LLM with tools → Gradium TTS
Web Audio: voice clip + preview           Tools: search Deezer, confirm track, save story
  (gain node ducks the music)             After the talk: pick excerpt from timestamped
share page /d/<id> + QR code                transcript → cut → normalise loudness
                                          Store: voice clips + track IDs. No Deezer audio.
```

At playback, fetch a fresh preview URL, start the music quietly three seconds before the voice ends, and bring it up as the voice finishes.

**Scope ladder.**

| By hour | Must work |
|---|---|
| 8 | Hold to talk → transcript → song found → voice clip then preview on a share page. Ugly, but end to end |
| 16 | Host with one follow-up, tuned turn-taking, automatic edit, ducked mix, QR share, the 50-request measurement |
| 22 | Artist side as a thin slice: real clips, spoken question finds the right clip, list of unanswered questions |
| Stretch | An artist clip translated into Portuguese in the artist's own voice, with a consent label |

If you are behind at hour 14, reduce the artist side to one real clip played before a track. Never cut the live interview.

**Risks.**

| Risk | What to do |
|---|---|
| Noisy room breaks recognition | Hold-to-talk with a handheld or headset mic; duck the music while the mic is open; never use an open mic next to speakers |
| Song title misheard | Keyword boosting, Deezer search, spoken confirmation |
| Host cuts in or waits too long | Tune the threshold on real stories on Saturday; cap answers at 30 seconds |
| Live demo fails | Pre-rendered opening line, a finished dedication ready to play, a two-minute backup video |
| "It is only a voice note" | Show raw answer and edit side by side; the host, the edit and the mix are the product |

**Questions the jury will ask.**

- **Who is it for?** Anyone who shares songs. Start with gifts and the year-in-review season.
- **Would people record themselves?** They already send billions of voice notes a day, and the host removes the blank page: you answer a question, you do not record a podcast.
- **Spotify closed its Music + Talk format in 2024.** That was a publishing tool for podcasters, which Spotify said gained little traction and could not be monetised. Dédicace is one to one, takes 30 seconds and needs no production.
- **Moderation?** Every clip is transcribed, so it can be screened automatically. Links are private by default and carry a report button.
- **Rights?** The voice never touches the recording, and the stream counts normally.
- **What breaks at scale?** Name recognition across the long tail of the catalogue. That is why you measured it.

## 8. Idea 2 — Dédicace, artist side

This is the second act of idea 1, or a project of its own if you have a musician willing to record on Saturday.

**The problem.** Among 16–24-year-olds who discovered an artist they loved in the past year, only 19% went on to listen to more of that artist (MIDiA Research). The step from song to artist is where discovery leaks. Meanwhile AI-generated tracks flood every service, and the thing they cannot supply is a person explaining why they made the song.

**The product, inside Deezer Club.**

- **Artist:** a five-minute spoken interview with the host about a release. The app cuts one clip per answer and the artist approves or re-records each one. Consent is built into the flow, as in Remix Lab.
- **First listen:** when Flow plays an artist you have never heard, you get an eight-second hello in the artist's real voice, once, skippable.
- **Ask:** hold a button and ask a question aloud. The app plays the closest approved clip. If none fits, it says so and adds the question to the artist's list. It never invents words for the artist.
- **Translation:** a clip can be heard in the fan's language in the artist's own voice, with the artist's consent and a visible "translated with AI" label. French to Portuguese matters: Deezer Club launched in Brazil in August 2026.

**The magic moment.** You ask a question out loud and a real artist answers. Then you switch the language and the same voice answers in Portuguese.

**Pitch line:** *AI can fake a song. It cannot fake the story behind it.*

**What it needs.** One real artist recorded during the hackathon, with explicit consent for any cloning; search over clip transcripts; a list of unanswered questions. Time to production is about two sprints, reusing Remix Lab's approval workflow.

**Expect this question:** will artists bother? It takes five minutes by voice, artists already record station idents for radio, and the list of questions fans actually asked gives them a reason to return.

## 9. The other contenders

**3. Dis pourquoi — skip and say why.** A skip is the most frequent signal in streaming and the least informative. Say "not now", "too sad" or "sick of this one" as you skip, and each reason updates Flow differently (snooze, mood shift, long-term down-weight), shown in a "what Flow learned" panel. "Why this track?" and "is this AI-made?" are answered aloud from real signals. It is the most literal answer to the event page's question about how the app knows what you want next, it extends Flow Tuner, and it is a one-sprint feature. The weakness is a quiet demo, and it must not look like voice control. Best for an ML-heavy team: seed from a public profile's Flow sample and artist radio, then rerank.

**4. Shaker Live — spoken group curation.** Everyone joins by QR code and says what they want into their own phone. A host voice arbitrates aloud and fairly, and explains each pick. It extends Shaker and answers users who have asked for a shared live queue since Deezer removed its remote-control feature in 2025. Party queues win hackathons repeatedly, but a plain shared queue is shipped (Spotify's Request to Jam), so the spoken mediation has to be the hero. The live multi-phone demo is the risk.

**5. Écoute guidée — ask the song.** On Remix Lab's artist-approved stems: "isolate the bass", "what is that sound?", with a narrator who takes the song apart as it plays. Kyutai's MuScriptor could show the notes. It is the most striking audio demo on the list and builds on Deezer's Spleeter. But it is niche, buttons could replace the voice, and it needs audio processing that the public API terms forbid without Deezer's agreement.

**6. Deezer les yeux fermés — eyes-free Deezer.** A blind-first, fully spoken Deezer that repairs mistakes in conversation ("no, the live version"). Accessibility wins prizes, and Car Mode is the one internal hack Deezer is known to have shipped. It sits close to voice control, though, which is the trap described in section 2.

**7. Blind test vocal — a voice game-show host for Music Quiz.** Fun, and Deezer's internal hackathons have an award for the most fun project. A voice-led multiplayer music quiz was already among the winners of a Musixmatch hackathon in June 2026, so it would look derivative.

## 10. What you can build on

**Deezer's public API, tested 25 Nov without any key.**

| Works | Caveat |
|---|---|
| Search, track, album, artist top, related artists, artist radio, charts, genres | The JSON API sends no CORS header: use `?output=jsonp` or a small proxy. A burst of about 50 requests per 5 seconds triggers a quota error |
| 30-second MP3 previews, playable and decodable in the browser | URLs are signed and expire after 15 minutes: store track IDs and fetch at play time |
| Public profiles: playlists, top tracks, a sample of the user's Flow | Listening history and library writes need a login token, and new app registration is closed |
| ISRC lookup, label, genres, fan counts | BPM is missing on many tracks and BPM search returned nothing |
| | No lyrics. LRCLIB offers open, time-synced lyrics if an idea needs them |

**Terms warning.** Deezer rewrote its developer terms on 27 October 2026. They reserve the API for approved developers, allow audio only through the Deezer widget, forbid local copies, and forbid using any content with AI systems or LLMs. A Deezer-hosted hackathon will presumably grant an exception, but nothing is published. Ask at kickoff, get the answer in writing, and say in the pitch that you designed within it. Dédicace stores only track IDs and its own voice clips, which keeps it on the safe side.

**Stage audio.**

- Hold-to-talk is the default. Music from speakers into an open mic makes the recogniser transcribe the lyrics and its own voice.
- Route music through a gain node and duck it the moment the mic opens.
- To interrupt the host, close the text-to-speech socket and flush your own audio buffer; the docs describe no cancel message.
- Keep host lines short. They sound better and stay under the free-plan cap.
- Test sound on the real stage, bring your own mic and speaker, and keep a phone hotspot ready.

## 11. The 30 hours

**Roles for four** (for three, merge the last two):

1. **Voice loop:** Gradbot, turn-taking, keyword boosting, host persona.
2. **Music and audio:** Deezer search, previews, mixing, the automatic edit.
3. **Front end:** recorder, share page, QR code, artist view.
4. **Pitch and proof:** script, the artist recording, the 50-request measurement, backup video, answers.

A balanced team beats four back-end developers. If you are still recruiting on Discord, look for a front-end person and a presenter first.

**Before Saturday.**

- Agree the idea and roles. Write the demo script before any code.
- Create Gradium accounts and run Gradbot's sample in French. Try a Deezer search, a preview and a ducked mix in the browser.
- Line up one musician to record on Saturday evening.
- Write the list of 50 spoken requests.
- Pack a handheld or headset mic, a small speaker, adapters and a power strip.
- Treat pre-hackathon code as rehearsal and write the real project on site unless the organisers say otherwise. Unaite's Build Challenge reviewed existing projects for eligibility.

**Questions for kickoff.**

1. Judging criteria, and the format of the final: how many finalists, how many minutes, slides or not?
2. What may we do with the Deezer API: LLMs on metadata, previews outside the widget, audio analysis? Is there special access or a dataset?
3. Do Gradium keys lift the free-plan limits? Can we use the new expressive beta voice model?
4. Rules on code written before the event.
5. What must be submitted, and when: repo, video, live table demo?

**On the day** (hours from kickoff; adjust to the announced deadline):

| Hours | Goal |
|---|---|
| 0–2 | Kickoff questions answered, script final, empty repo that deploys |
| 2–8 | Walking skeleton, end to end |
| 8–16 | The host, the edit, the mix, the share page |
| 16–22 | Artist slice; record the musician; sleep in shifts |
| 22–24 | Measurement, backup video; feature freeze |
| 24–28 | Five full rehearsals, a 90-second table version, answers |

## 12. The pitch

- **Something works on screen within 90 seconds.** Problem in 15 seconds, one sentence of solution, then the demo.
- **One speaker, one driver.** If the demo breaks, say you are switching to the recording, and switch back if it recovers.
- **Open on one named person,** not on a market.
- **Name the Deezer surface and the time to production** for each piece. That is how Deezer's own juries have scored.
- **Name the Gradium features you used** and show the measured result.
- **Answer limits honestly.** Judges mark down vague answers about who it is for and what was built this weekend.
- **Play sound early.** It is a music hackathon.

## 13. If you take the data track

Nothing about the task, metric or platform is published. The most likely tasks, in order: listen-or-skip prediction on Flow logs (Deezer's 2017 student challenge was this), next-session track recommendation (it matches the two large session datasets Deezer Research has released), AI-generated track detection, fraudulent-stream detection, cold-start recommendation. One pipeline of logs, features and gradient boosting covers the first, second and fourth, so rehearse that one.

Three lessons from earlier music challenges, as reported in the write-ups (re-check the figures before quoting them):

- **Split by time, per user.** In Deezer's 2017 challenge a random split scored 0.86 AUC locally against 0.64 on the leaderboard. Validate on each user's last event.
- **Start with recency and frequency.** In Deezer's public session data most next-session tracks are repeats, and a plain recency-frequency scorer beat transformer models on overall ranking in Deezer's 2025 paper.
- **Retrieve, then rerank.** Recent winners fuse several cheap candidate generators (co-occurrence, ALS, BM25, embeddings) and rerank with LightGBM, using each generator's rank as a feature.

**Before Saturday:** download one of Deezer's public session datasets (8–10 GB of Parquet on Zenodo) and run the whole loop once: load with Polars or DuckDB, not pandas; split by time; recency baseline; LightGBM ranker; submission file. Prepare metric functions (AUC, log-loss, NDCG@k, Recall@k) and identical environments on every laptop.

**On the day:** submit the sample file in the first hour. Freeze one validation split. Make one submission per validated gain. Trust local validation over the public leaderboard. Stop new ideas four hours before the end, then blend two or three different model families.

## 14. What I could not verify

- The judging criteria, jury, prizes and pitch format for this event.
- Whether participants get special Deezer API access, datasets or an exception to the developer terms, and whether Gradium lifts its free-plan limits.
- The quality of Gradium's French and of mid-sentence language switching. These are vendor claims: test on day one.
- The Unaite winner stories come partly from participants' own posts.
- Deezer having no voice feature means none surfaced in the research, not proof that none is in development.
- The competitor and Deezer product timelines, and the data-track figures, were read by research agents and only partly re-checked by me.
- One research agent read some rubric pages through a third-party reader after the sites refused direct access. Those figures are left out of this document.

## 15. Sources

**The event and Unaite**

- [Deezer Hackathon on Luma](https://luma.com/0dfd8jau)
- [ShipFast](https://luma.com/geb98kx6) and [Iterate](https://luma.com/du5lsiiu) (finals format)
- [ShipFast highlights](https://42-ai.github.io/posts/ShipFastHackathonHighlights/) (AvoPoint)
- [What people built at {Tech: Europe} Paris](https://slng.ai/posts/what-people-built-at-techeurope-paris-2026) (ApplePie)
- [Unaite](https://www.unaite.fr/)

**Deezer**

- [Story of a hackathon at Deezer](https://newsroom-deezer.com/2019/03/hack-as-you-are-story-of-a-hackathon-at-deezer/) (jury, awards, time to production, voice control)
- [Musicathon, 2018](https://newsroom-deezer.com/2018/05/musicathon-lets-rock-it-innovation/) (voice-to-mood hack by Deezer staff)
- [AI music toggle, 13 Oct 2026](https://newsroom-deezer.com/2026/10/deezer-ai-music-toggle/)
- [Deezer/Ipsos survey, 17 Nov 2026](https://newsroom-deezer.com/2026/11/ai-music-labeling-deezer-ipsos-survey/)
- [Remix Lab, Siècle Digital](https://siecledigital.fr/2026/06/25/vous-pouvez-desormais-creer-votre-propre-remix-en-quelques-secondes-grace-a-deezer/) and [Deezer newsroom](https://newsroom-deezer.com/2026/06/remix-lab-deezer-fan-remix-feature/)
- [Deezer Club in Brazil](https://newsroom-deezer.com/2026/08/deezer-club-brazil/)
- [Flow Tuner](https://newsroom-deezer.com/2026/02/deezer-launches-flow-tuner-personalized-recommendations/)
- [CEO interview, Tsugi](https://www.tsugi.fr/alexis-lanternier-directeur-general-de-deezer-nous-allons-evoluer-vers-un-modele-de-remuneration-plus-juste/)
- [Developer terms of use](https://developers.deezer.com/termsofuse)
- [Deezer Research](https://research.deezer.com/) and [Spleeter](https://github.com/deezer/spleeter)

**Gradium**

- [Turn-taking](https://docs.gradium.ai/guides/recipes/turn-taking.md), [keyword boosting](https://docs.gradium.ai/guides/recipes/keyword-boosting.md), [limits](https://docs.gradium.ai/guides/limits.md), [text-to-speech WebSocket](https://docs.gradium.ai/api-reference/endpoint/tts-websocket.md)
- [Gradbot](https://github.com/gradium-ai/gradbot)
- [Voice cloning](https://gradium.ai/voice-cloning) and [live translation](https://docs.gradium.ai/guides/speech-to-speech-overview.md)
- [Gradium voice contest rubric](https://www.tensortonic.com/contests/gradium-voice-challenge)
- [MuScriptor](https://github.com/muscriptor/muscriptor)

**Competitors and user evidence**

- [Spotify Playlist Notes, TechCrunch](https://techcrunch.com/2026/08/17/spotifys-new-playlist-notes-let-users-and-editors-explain-their-song-picks/)
- [Spotify AI DJ update, TechCrunch](https://techcrunch.com/2026/11/10/spotifys-ai-dj-gets-new-voices-personalities-and-an-option-for-less-chatter/)
- [Talk to Spotify, TechCrunch](https://techcrunch.com/2026/07/14/spotify-expands-its-ai-push-with-a-chatgpt-like-music-assistant/)
- [Spotify ends Music + Talk, TechCrunch](https://techcrunch.com/2024/02/12/spotify-for-podcasters-adds-new-integration-with-riverside-sunsets-some-legacy-podcasting-tools/)
- [Gen Z and the discovery funnel, MIDiA Research](https://www.midiaresearch.com/blog/gen-z-social-habits-spell-trouble-for-music-discovery)
- [7 billion voice messages a day, WhatsApp](https://blog.whatsapp.com/making-voice-messages-better)
- [AI idol voice backlash](https://letsdatascience.com/news/bloomingtalk-launch-draws-backlash-over-ai-recreated-idol-vo-cfe790eb)
- [Musixmatch Musicathon 2026](https://interspacemusic.com/blog/?p=7123) (voice-led quiz)

**Rubrics and pitch craft**

- [Mistral Paris hackathon rules, participant copy](https://raw.githubusercontent.com/bparpette/MistralHackathonMCP/main/doc/regleHackathon.md)
- [Anthropic hackathon rules, participant copy](https://huggingface.co/datasets/introvoyz041/postvisit/raw/main/data/docs/hackathon-rules.md)
- [HackEurope terms](https://www.hackeurope.com/terms-and-conditions)
- [AngelHack tips for winners](https://angelhack.com/blog/hackathon-tips-for-winners/)
- [Notes from a year of hackathon judging](https://dev.to/kurbaitaev/what-judges-actually-score-notes-from-a-year-of-hackathon-judging-3p4l)

**Data track**

- [Deezer session dataset, 2022](https://zenodo.org/records/13890194) and [2023](https://zenodo.org/records/17154089)
- [Data Science Game 2017 slides](http://lgmoneda.github.io/resources/presentations/DSG17%20Presentation.pdf)
- [RecSys Challenge 2026](https://www.recsyschallenge.com/2026/)
- [Kaggle grandmasters' playbook, NVIDIA](https://developer.nvidia.com/blog/the-kaggle-grandmasters-playbook-7-battle-tested-modeling-techniques-for-tabular-data)
