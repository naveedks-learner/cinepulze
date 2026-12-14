export type VideoType = 'trailer' | 'teaser' | 'song' | 'other';
export type WatchKind = 'theatre_tickets' | 'ott';
export type MovieStatus = 'draft' | 'published' | 'unpublished';
export type ImageRole = 'hero' | 'banner' | 'poster' | 'gallery';

export type RatingInput = {
  source: string;
  score: number;
  scale: number;
  voteCount?: number;
  url?: string;
  asOfDate?: string;
};

export type VideoInput = { type: VideoType; label: string; youtubeUrl: string };

export type WatchOptionInput = { kind: WatchKind; platform: string; url: string; availableFrom?: string };

export type CastMember = { name: string; role?: string };

export type MovieInput = {
  title: string;
  alternateTitles: string[];
  languages: string[];
  releaseDate?: string; // YYYY-MM-DD
  certificate?: string;
  runtimeMinutes?: number;
  genres: string[];
  synopsis?: string;
  director?: string;
  cast: CastMember[];
  producer?: string;
  musicDirector?: string;
  productionHouse?: string;
  ratings: RatingInput[];
  videos: VideoInput[];
  watchOptions: WatchOptionInput[];
};

export type MovieImage = {
  id: string;
  movieId: string;
  role: ImageRole;
  keyOriginal: string;
  keyWatermarked: string;
  width: number;
  height: number;
  altText: string;
  sort: number;
};

export type Movie = Omit<MovieInput, 'videos'> & {
  id: string;
  slug: string;
  status: MovieStatus;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  videos: (VideoInput & { youtubeId: string })[];
  images: MovieImage[];
};
