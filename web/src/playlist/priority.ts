// Tracks the user hand-picked for the hip-hop playlists (Deezer ids, as in catalog.json).
// The rap US / rap FR genres in catalog.json hold exactly this selection (unselected rap tracks were
// moved to pipeline/cache/removed_rap.json). PICKS always make it into a matching playlist and are
// favoured by the engine; CLASSICS (none for now) would get a lighter boost.
import type { Track } from '../engine/types';

export const PICKS: Record<string, number[]> = {
  'rap-us': [
    453844292, // Migos – Walk It Talk It
    1693337757, // Migos – Bad and Boujee
    703231522, // Mustard – Pure Water
    124603286, // Drake – Hotline Bling
    2783963122, // Kendrick Lamar – Not Like Us
    350171251, // Kendrick Lamar – DNA.
    2229726, // 50 Cent – Candy Shop
    128743595, // Dr. Dre – The Next Episode
    963042, // Outkast – Ms. Jackson
    2124739, // Lil Wayne – A Milli
    630827272, // Kanye West – Can't Tell Me Nothing
    142337683, // Future – Mask Off
    607697962, // 21 Savage – a lot
    3529770711, // Pop Smoke – Dior
    3529770671, // Pop Smoke – Welcome To The Party
    2329875155, // Gunna – fukumean
    77096688, // Nas – N.Y. State of Mind
    1591188152, // J. Cole – No Role Modelz
    132201196, // Travis Scott – goosebumps
    3553677361, // Dave – Sprinter
    4295078752, // Drake – NOKIA
    67929157, // Kendrick Lamar – Money Trees
    884266, // Lil Wayne – Lollipop
    350171311, // Kendrick Lamar – HUMBLE.
    533609232, // Drake – God's Plan
    144949268, // Lil Uzi Vert – XO Tour Llif3
    1584416372, // Coolio – Gangsta's Paradise
    3616650, // The Notorious B.I.G. – Big Poppa
    1141668, // 50 Cent – In Da Club
    87960517, // 2Pac – California Love
    128743581, // Dr. Dre – Still D.R.E.
    3616651, // The Notorious B.I.G. – Hypnotize
    2793753, // The Notorious B.I.G. – Juicy
    3495737481, // Gunna – wgft (feat. Burna Boy)
    3106586681, // Kendrick Lamar – tv off
    382428781, // French Montana – Unforgettable (feat. Swae Lee)
    500084792, // Tyga – Taste
    423097622, // Offset – Ric Flair Drip (with Metro Boomin)
    128458657, // 21 Savage – No Heart
    491446942, // Post Malone – rockstar
  ],
  'rap-fr': [
    481510452, // Zola – California Girl
    71678124, // Kaaris – Zoo
    898651622, // Ninho – Lettre à une femme
    1572268722, // Ninho – Jefe
    652380252, // Ninho – Maman ne le sait pas (feat. Niska)
    408868832, // Niska – Réseaux
    653159322, // PNL – Au DD
    112736694, // SCH – Champs-Élysées
    569245962, // SCH – Otto
    2191140397, // 13 Organisé – Bande organisée
    354918041, // Damso – Θ. Macarena
    416053412, // Kalash – Mwaka Moon
    101764813, // Nekfeu – On verra
    3023551771, // Werenoi – Chemin d'or
    3330178491, // Hamza – KYKY2BONDY
    5639256, // Sexion d'Assaut – Désolé
    3217059461, // 113 – Tonton du bled
    621314462, // Heuss L'enfoiré – Khapta
    138791745, // MHD – Afro Trap Pt. 7 (La puissance)
    4336138922, // Vald – Désaccordé
    2937703911, // Rim'K – Air Max
    1742492627, // Gazo – CELINE 3X
    3862146511, // PLK – Pocahontas
    2040509907, // Central Cee – LET GO
    745229982, // Niska – Méchant
    3579710801, // Nono La Grinta – LOVE YOU
    1036867012, // PLK – On sait jamais (feat. Niska)
  ],
};

export const CLASSICS: Record<string, number[]> = { 'rap-us': [], 'rap-fr': [] };

const pickSet = new Set(Object.values(PICKS).flat());
const classicSet = new Set(Object.values(CLASSICS).flat());

/** 2 = hand-picked, 1 = classic, 0 = normal. */
export function priorityOf(t: Pick<Track, 'id'>): 0 | 1 | 2 {
  return pickSet.has(t.id) ? 2 : classicSet.has(t.id) ? 1 : 0;
}
