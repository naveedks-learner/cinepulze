import type { APIRoute } from 'astro';
import { buildTemplate } from '../../../lib/excel/template';

export const GET: APIRoute = () =>
  new Response(buildTemplate(), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="cinepulze-movie-template.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
