// GET /api/festival-schedule: when each festival runs, for the installed extension.
import { json, methodNotAllowed } from '../../src/http.js';
import { scheduleAnswer } from '../../src/seasons.js';

export function onRequest({ request }) {
  if (request.method !== 'GET') return methodNotAllowed('GET');
  return json(scheduleAnswer(), 200, { 'Cache-Control': 'public, max-age=300' });
}
