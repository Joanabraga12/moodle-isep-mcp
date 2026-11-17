/**
 * Live smoke test (npm run test:live). Uses the real .env and only calls
 * core_webservice_get_site_info, listar_cadeiras and prazos. Never downloads
 * files and never runs in CI. Assertions avoid printing personal data.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { SiteInfo } from '../../src/moodle/schemas.js';
import { createContext } from '../../src/server.js';
import { listarCadeiras } from '../../src/tools/listarCadeiras.js';
import { prazos } from '../../src/tools/prazos.js';

const envPath = resolve(import.meta.dirname, '../../.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);
const enabled = !process.env.CI && Boolean(process.env.MOODLE_TOKEN);

describe.skipIf(!enabled)('live Moodle', () => {
  const ctx = enabled ? createContext(loadConfig()) : (undefined as never);

  it('site info: token works and the required functions are available', async () => {
    const info = await ctx.client.call('core_webservice_get_site_info', {}, SiteInfo);
    expect(info.userid).toBeGreaterThan(0);
    const available = new Set(info.functions.map((f) => f.name));
    for (const fn of [
      'core_enrol_get_users_courses',
      'core_course_get_contents',
      'mod_assign_get_assignments',
      'core_calendar_get_action_events_by_timesort',
    ]) {
      expect(available.has(fn), fn).toBe(true);
    }
  });

  it('listar_cadeiras returns at least one course', async () => {
    const res = await listarCadeiras(ctx);
    const data = res.structuredContent as { cadeiras: unknown[] };
    expect(res.isError).toBeFalsy();
    expect(data.cadeiras.length).toBeGreaterThan(0);
  });

  it('prazos runs without errors', async () => {
    const res = await prazos(ctx, { dias: 30 });
    expect(res.isError).toBeFalsy();
    expect(Array.isArray((res.structuredContent as { prazos: unknown[] }).prazos)).toBe(true);
  });
});
