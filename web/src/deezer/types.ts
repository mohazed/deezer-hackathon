// Deezer API shapes (subset) and the Foulée track extension used for Deezer tracks (lane B).
import type { Track } from '../engine/types';

export interface DeezerArtist {
  id: number;
  name: string;
  picture_medium?: string;
}

export interface DeezerAlbum {
  id: number;
  title: string;
  cover_medium?: string;
  cover?: string;
  release_date?: string;
}

export interface DeezerTrack {
  id: number;
  title: string;
  title_short?: string;
  duration: number; // full track length (s)
  rank?: number;
  bpm?: number; // often 0 on the public API
  preview?: string; // signed, expires: never store it
  readable?: boolean;
  explicit_lyrics?: boolean;
  release_date?: string;
  artist: DeezerArtist;
  album?: DeezerAlbum;
}

export interface DeezerPlaylist {
  id: number;
  title: string;
  picture: string;
  creator: string;
  nb_tracks: number;
  tracks: DeezerTrack[];
}

/** How a track's beats were obtained. */
export type AnalysedBy = 'beat_this' | 'browser';

/**
 * A Track with Deezer provenance. Structurally a Track (the engine and buildPlaylist accept it as is);
 * the extra fields are optional so catalog tracks qualify too.
 */
export type FouleeTrack = Track & {
  analysed?: AnalysedBy;
  source?: 'catalog' | 'deezer';
  artistId?: number;
  albumId?: number;
  rank?: number;
  /** 0–1, only for analysed:'browser' (share of grid beats on a clear onset). */
  beatConfidence?: number;
  /** Where it came from in the UI ("Playlist Running 2026", "Top Drake", "Recherche: …"). */
  origin?: string;
};
