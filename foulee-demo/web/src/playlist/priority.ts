// Tracks the user hand-picked for the hip-hop playlists (Deezer ids, as in catalog.json).
// PICKS always make it into a matching playlist and are favoured by the engine; CLASSICS get a lighter boost.
import type { Track } from '../engine/types';

export const PICKS: Record<string, number[]> = {
  'rap-us': [
    4295078752, // Drake – NOKIA
    453844292, // Migos – Walk It Talk It
    1693337757, // Migos – Bad and Boujee
    703231522, // Mustard, Migos – Pure Water
  ],
  'rap-fr': [
    481510452, // Zola – California Girl
  ],
};

/** Big classics imported with the picks (pipeline/deezer_import.py, one track at a time). */
export const CLASSICS: Record<string, number[]> = {
  'rap-us': [
    128743595, // Dr. Dre – The Next Episode
    1142460, // DMX – X Gon' Give It To Ya
    1761305797, // Snoop Dogg – Drop It Like It's Hot
    2229726, // 50 Cent – Candy Shop
    628266, // Outkast – Hey Ya!
    350171251, // Kendrick Lamar – DNA.
    69589795, // Migos – Versace
    3529770711, // Pop Smoke – Dior
    373063001, // Cardi B – Bodak Yellow
  ],
  'rap-fr': [
    71678124, // Kaaris – Zoo
    408868832, // Niska – Réseaux
    2191140397, // 13 Organisé – Bande organisée
    354918041, // Damso – Θ. Macarena
    414838122, // Orelsan – Basique
    3437034, // Diam's – La Boulette (Génération Nan Nan)
    5639256, // Sexion d'Assaut – Désolé
    870857, // Suprême NTM – Ma Benz (feat. Lord Kossity)
    106095102, // GIMS – Sapés comme jamais (feat. Niska)
    621314462, // Heuss L'enfoiré – Khapta
    138791745, // MHD – Afro Trap Pt. 7 (La puissance)
    1572268722, // Ninho – Jefe
  ],
};

const pickSet = new Set(Object.values(PICKS).flat());
const classicSet = new Set(Object.values(CLASSICS).flat());

/** 2 = hand-picked, 1 = classic, 0 = normal. */
export function priorityOf(t: Pick<Track, 'id'>): 0 | 1 | 2 {
  return pickSet.has(t.id) ? 2 : classicSet.has(t.id) ? 1 : 0;
}
