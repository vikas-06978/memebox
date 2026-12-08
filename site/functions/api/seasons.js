// GET /api/seasons: the seasonal catalogue the installed extension reads.
import { json, methodNotAllowed } from '../../src/http.js';
import { seasonsAnswer } from '../../src/seasons.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  return json(await seasonsAnswer(env), 200, { 'Cache-Control': 'public, max-age=300' });
}
