import { afterEach, describe, expect, it } from 'vitest';
import { clearSecrets, registerSecret } from '../../src/util/redact.js';
import { COURSES, SITE_INFO } from '../fixtures/courses.js';
import { TEST_TOKEN, connect, textOf } from '../helpers/mcp.js';
import { json, mockFetch } from '../helpers/mockFetch.js';

describe('listar_cadeiras (via MCP)', () => {
  afterEach(() => clearSecrets());

  it('is registered as a read-only tool', async () => {
    const { fetch } = mockFetch();
    const { client } = await connect(fetch);
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'listar_cadeiras');
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    expect(tool?.outputSchema).toBeDefined();
  });

  it('returns text and structuredContent with visible courses', async () => {
    const { fetch } = mockFetch([() => json(SITE_INFO), () => json(COURSES)]);
    const { client } = await connect(fetch);
    const res = await client.callTool({ name: 'listar_cadeiras', arguments: {} });

    expect(res.isError).toBeFalsy();
    expect(textOf(res)).toContain('ARQCP(85515) — Arquitetura de Computadores (id 101)');
    const data = res.structuredContent as { cadeiras: { id: number }[] };
    expect(data.cadeiras).toHaveLength(7);
    expect(data.cadeiras.map((c) => c.id)).not.toContain(106);
  });

  it('returns a redacted, actionable error when the token is invalid', async () => {
    registerSecret(TEST_TOKEN);
    const { fetch } = mockFetch([
      () => json({ exception: 'x', errorcode: 'invalidtoken', message: `Invalid ${TEST_TOKEN}` }),
    ]);
    const { client } = await connect(fetch);
    const res = await client.callTool({ name: 'listar_cadeiras', arguments: {} });

    expect(res.isError).toBe(true);
    expect(textOf(res)).toContain('npm run get-token');
    expect(JSON.stringify(res)).not.toContain(TEST_TOKEN);
  });

  it('turns unexpected errors into a safe error result', async () => {
    registerSecret(TEST_TOKEN);
    const { fetch } = mockFetch();
    const { client } = await connect(fetch, {
      courses: {
        listCourses: () => Promise.reject(new Error(`boom ${TEST_TOKEN}`)),
      } as never,
    });
    const res = await client.callTool({ name: 'listar_cadeiras', arguments: {} });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toBe('Erro inesperado: boom ***');
  });
});
