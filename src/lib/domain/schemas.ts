import { z } from 'zod';
import type { MovieInput } from './types';
import { canonicalYouTubeUrl, parseYouTubeId, safeHttpUrl } from './urls';

const MAX_TEXT = 200;

export const isoDate = z.string().refine((s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, 'Must be a real date in YYYY-MM-DD format');

const httpUrl = z.string().max(2000).refine((s) => safeHttpUrl(s) !== null, 'Must be a valid http(s) link').transform((s) => s.trim());
const shortText = z.string().trim().max(MAX_TEXT);
const optText = shortText.optional();

export const RatingInputSchema = z
  .object({
    source: shortText.min(1, 'Source is required'),
    score: z.number().min(0),
    scale: z.number().positive(),
    voteCount: z.number().int().min(0).optional(),
    url: httpUrl.optional(),
    asOfDate: isoDate.optional(),
  })
  .refine((r) => r.score <= r.scale, { message: 'Score cannot exceed the scale', path: ['score'] });

export const VideoInputSchema = z.object({
  type: z.enum(['trailer', 'teaser', 'song', 'other']),
  label: shortText.min(1, 'Label is required'),
  youtubeUrl: z
    .string()
    .refine((s) => parseYouTubeId(s) !== null, 'Must be a YouTube video link')
    .transform((s) => canonicalYouTubeUrl(parseYouTubeId(s)!)),
});

export const WatchOptionInputSchema = z.object({
  kind: z.enum(['theatre_tickets', 'ott']),
  platform: shortText.min(1, 'Platform is required'),
  url: httpUrl,
  availableFrom: isoDate.optional(),
});

export const MovieInputSchema: z.ZodType<MovieInput> = z.object({
  title: z.string({ error: 'Title is required' }).trim().max(MAX_TEXT).min(1, 'Title is required'),
  alternateTitles: z.array(shortText.min(1)).max(20),
  languages: z.array(shortText.min(1)).min(1, 'At least one language is required').max(20),
  releaseDate: isoDate.optional(),
  certificate: z.string().trim().max(20).optional(),
  runtimeMinutes: z.number().int().min(1).max(1000).optional(),
  genres: z.array(shortText.min(1)).max(20),
  synopsis: z.string().trim().max(5000).optional(),
  director: optText,
  cast: z.array(z.object({ name: shortText.min(1), role: optText })).max(100),
  producer: optText,
  musicDirector: optText,
  productionHouse: optText,
  ratings: z.array(RatingInputSchema).max(20),
  videos: z.array(VideoInputSchema).max(50),
  watchOptions: z.array(WatchOptionInputSchema).max(30),
}) as z.ZodType<MovieInput>;
