import { read, utils, type WorkSheet } from 'xlsx';
import type { z } from 'zod';
import { MovieInputSchema, RatingInputSchema, VideoInputSchema, WatchOptionInputSchema } from '../domain/schemas';
import type { CastMember, MovieInput, RatingInput, VideoInput, WatchOptionInput } from '../domain/types';
import { EXAMPLE_MARKER, MOVIE_FIELDS, SHEETS, type MovieFieldDef } from './template';

export type ParseIssue = { sheet: string; row?: number; field: string; message: string };
export type RowSection = 'ratings' | 'videos' | 'watchOptions';
export type ParsedMovie = {
  input: Partial<MovieInput>;
  presentFields: Set<keyof MovieInput>;
  sectionsWithRows: Set<RowSection>;
};
export type ParseResult = { ok: true; parsed: ParsedMovie } | { ok: false; issues: ParseIssue[] };

const MAX_ROWS_PER_SHEET = 200;
type Cell = string | number | boolean | null | undefined;

// ---------- cell helpers ----------

function cellText(v: Cell): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function isBlank(v: Cell): boolean {
  return cellText(v) === '';
}

function splitList(v: Cell): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of cellText(v).split(/[,\n]/)) {
    const t = part.trim();
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out;
}

function parseCast(v: Cell): CastMember[] {
  return cellText(v)
    .split(/[\n;]/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(.*?)\s+[-–—]\s+(.*)$/);
      if (m && m[1]!.trim() && m[2]!.trim()) return { name: m[1]!.trim(), role: m[2]!.trim() };
      return { name: line };
    });
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function ymd(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Excel serial or text (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, "1 Jan 2027") → YYYY-MM-DD.
 * Serials count from 1899-12-30, or from 1904-01-01 when the workbook uses the 1904 date system.
 */
export function parseDateCell(v: Cell, date1904 = false): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v < (date1904 ? 0 : 1) || v > 2958465) return null;
    const ms = Date.UTC(1899, 11, 30) + (Math.floor(v) + (date1904 ? 1462 : 0)) * 86_400_000;
    return new Date(ms).toISOString().slice(0, 10);
  }
  const s = cellText(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return ymd(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return ymd(+m[3]!, +m[2]!, +m[1]!); // day-first (Indian convention)
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})$/);
  if (m) {
    const month = MONTHS[m[2]!.toLowerCase().slice(0, m[2]!.toLowerCase().startsWith('sept') ? 4 : 3)];
    if (month) return ymd(+m[3]!, month, +m[1]!);
  }
  return null;
}

function parseNumberCell(v: Cell): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = cellText(v).replace(/,/g, '').replace(/\/\s*\d+(\.\d+)?$/, '').trim();
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*([kKmM])?\+?$/);
  if (!m) return null;
  const n = parseFloat(m[1]!);
  const mult = m[2] ? (m[2].toLowerCase() === 'k' ? 1_000 : 1_000_000) : 1;
  return Math.round(n * mult * 1000) / 1000;
}

function sheetRows(ws: WorkSheet): Cell[][] {
  return utils.sheet_to_json<Cell[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
}

function zodIssues(sheet: string, row: number | undefined, err: z.ZodError): ParseIssue[] {
  return err.issues.map((i) => ({
    sheet,
    ...(row !== undefined ? { row } : {}),
    field: String(i.path[0] ?? 'row'),
    message: i.message,
  }));
}

// ---------- sheet parsers ----------

function normaliseLabel(s: string): string {
  return s.replace(/\*/g, '').trim().toLowerCase();
}

function parseMovieSheet(ws: WorkSheet, issues: ParseIssue[], date1904: boolean) {
  const byLabel = new Map<string, MovieFieldDef>(MOVIE_FIELDS.map((f) => [normaliseLabel(f.label), f]));
  const values: Partial<Record<keyof MovieInput, unknown>> = {};
  const present = new Set<keyof MovieInput>();

  sheetRows(ws).forEach((row, idx) => {
    const def = byLabel.get(normaliseLabel(cellText(row[0])));
    if (!def) return;
    const v = row[1];
    if (isBlank(v)) return;
    const rowNo = idx + 1;
    switch (def.kind) {
      case 'text':
        values[def.key] = cellText(v).replace(/\s+/g, ' ');
        break;
      case 'longtext':
        values[def.key] = cellText(v);
        break;
      case 'list':
        values[def.key] = splitList(v);
        break;
      case 'cast':
        values[def.key] = parseCast(v);
        break;
      case 'int': {
        const n = parseNumberCell(v);
        if (n === null || !Number.isInteger(n)) {
          issues.push({ sheet: SHEETS.movie, row: rowNo, field: def.key, message: `${def.label} must be a whole number` });
          return;
        }
        values[def.key] = n;
        break;
      }
      case 'date': {
        const d = parseDateCell(v, date1904);
        if (!d) {
          issues.push({ sheet: SHEETS.movie, row: rowNo, field: def.key, message: `${def.label}: could not read date "${cellText(v)}" (use YYYY-MM-DD or DD/MM/YYYY)` });
          return;
        }
        values[def.key] = d;
        break;
      }
    }
    present.add(def.key);
  });
  return { values, present };
}

/** Iterates data rows (after header), skipping blank and example rows; yields Excel row numbers. */
function* dataRows(ws: WorkSheet | undefined, sheet: string, issues: ParseIssue[]): Generator<{ row: Cell[]; rowNo: number }> {
  if (!ws) return;
  const rows = sheetRows(ws);
  let count = 0;
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if (row.every(isBlank)) continue;
    if (cellText(row[0]).toLowerCase().startsWith(EXAMPLE_MARKER)) continue;
    if (++count > MAX_ROWS_PER_SHEET) {
      issues.push({ sheet, field: 'row', message: `Too many rows (max ${MAX_ROWS_PER_SHEET})` });
      return;
    }
    yield { row, rowNo: i + 1 };
  }
}

function optional<T>(v: T | null | undefined | ''): T | undefined {
  return v === null || v === undefined || v === '' ? undefined : v;
}

function parseRatings(ws: WorkSheet | undefined, issues: ParseIssue[], date1904: boolean): RatingInput[] {
  const out: RatingInput[] = [];
  for (const { row, rowNo } of dataRows(ws, SHEETS.ratings, issues)) {
    const asOfRaw = row[5];
    const asOf = isBlank(asOfRaw) ? undefined : parseDateCell(asOfRaw, date1904);
    if (asOf === null) {
      issues.push({ sheet: SHEETS.ratings, row: rowNo, field: 'asOfDate', message: `Could not read date "${cellText(asOfRaw)}"` });
      continue;
    }
    const candidate = {
      source: cellText(row[0]),
      score: parseNumberCell(row[1]) ?? Number.NaN,
      scale: isBlank(row[2]) ? 10 : (parseNumberCell(row[2]) ?? Number.NaN),
      voteCount: optional(isBlank(row[3]) ? undefined : (parseNumberCell(row[3]) ?? Number.NaN)),
      url: optional(cellText(row[4])),
      asOfDate: asOf,
    };
    const r = RatingInputSchema.safeParse(candidate);
    if (r.success) out.push(r.data as RatingInput);
    else issues.push(...zodIssues(SHEETS.ratings, rowNo, r.error));
  }
  return out;
}

function parseVideos(ws: WorkSheet | undefined, issues: ParseIssue[]): VideoInput[] {
  const out: VideoInput[] = [];
  for (const { row, rowNo } of dataRows(ws, SHEETS.videos, issues)) {
    const type = cellText(row[0]).toLowerCase() || 'trailer';
    const label = cellText(row[1]) || type.charAt(0).toUpperCase() + type.slice(1);
    const r = VideoInputSchema.safeParse({ type, label, youtubeUrl: cellText(row[2]) });
    if (r.success) out.push(r.data);
    else issues.push(...zodIssues(SHEETS.videos, rowNo, r.error));
  }
  return out;
}

function normaliseKind(s: string): string {
  const k = s.toLowerCase().replace(/[\s-]+/g, '_');
  if (['theatre', 'theater', 'tickets', 'theatre_tickets', 'theater_tickets'].includes(k)) return 'theatre_tickets';
  return k;
}

function parseWatch(ws: WorkSheet | undefined, issues: ParseIssue[], date1904: boolean): WatchOptionInput[] {
  const out: WatchOptionInput[] = [];
  for (const { row, rowNo } of dataRows(ws, SHEETS.watch, issues)) {
    const fromRaw = row[3];
    const from = isBlank(fromRaw) ? undefined : parseDateCell(fromRaw, date1904);
    if (from === null) {
      issues.push({ sheet: SHEETS.watch, row: rowNo, field: 'availableFrom', message: `Could not read date "${cellText(fromRaw)}"` });
      continue;
    }
    const r = WatchOptionInputSchema.safeParse({
      kind: normaliseKind(cellText(row[0])),
      platform: cellText(row[1]),
      url: cellText(row[2]),
      availableFrom: from,
    });
    if (r.success) out.push(r.data as WatchOptionInput);
    else issues.push(...zodIssues(SHEETS.watch, rowNo, r.error));
  }
  return out;
}

// ---------- entry point ----------

function isZip(data: ArrayBuffer): boolean {
  const b = new Uint8Array(data, 0, Math.min(4, data.byteLength));
  return b.length === 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
}

/** Parses and validates a CinePulze movie workbook. Never throws on bad input. */
export function parseMovieWorkbook(data: ArrayBuffer): ParseResult {
  const notXlsx: ParseResult = { ok: false, issues: [{ sheet: '-', field: 'file', message: 'Not a valid .xlsx file' }] };
  if (!isZip(data)) return notXlsx;

  let wb;
  try {
    wb = read(data, { type: 'array', cellFormula: false, cellHTML: false, cellDates: false, bookVBA: false });
  } catch {
    return notXlsx;
  }

  const movieWs = wb.Sheets[SHEETS.movie];
  if (!movieWs) {
    return { ok: false, issues: [{ sheet: SHEETS.movie, field: 'sheet', message: `Sheet "${SHEETS.movie}" not found — please use the CinePulze template` }] };
  }

  const issues: ParseIssue[] = [];
  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
  const { values, present } = parseMovieSheet(movieWs, issues, date1904);
  const ratings = parseRatings(wb.Sheets[SHEETS.ratings], issues, date1904);
  const videos = parseVideos(wb.Sheets[SHEETS.videos], issues);
  const watchOptions = parseWatch(wb.Sheets[SHEETS.watch], issues, date1904);

  const sections = new Set<RowSection>();
  if (ratings.length) sections.add('ratings');
  if (videos.length) sections.add('videos');
  if (watchOptions.length) sections.add('watchOptions');

  // Validate movie-level fields with array defaults; row sections were validated row by row above.
  const full = {
    alternateTitles: [], languages: [], genres: [], cast: [],
    ...values,
    ratings, videos, watchOptions,
  };
  const r = MovieInputSchema.safeParse(full);
  if (!r.success) {
    for (const i of r.error.issues) {
      const field = String(i.path[0] ?? 'movie');
      if (field === 'ratings' || field === 'videos' || field === 'watchOptions') continue;
      if (issues.some((x) => x.sheet === SHEETS.movie && x.field === field)) continue;
      issues.push({ sheet: SHEETS.movie, field, message: i.message });
    }
  }

  if (issues.length) return { ok: false, issues };

  const input: Partial<MovieInput> = { ...(values as Partial<MovieInput>) };
  if (ratings.length) input.ratings = ratings;
  if (videos.length) input.videos = videos;
  if (watchOptions.length) input.watchOptions = watchOptions;
  return { ok: true, parsed: { input, presentFields: present, sectionsWithRows: sections } };
}
