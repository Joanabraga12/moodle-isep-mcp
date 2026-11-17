import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sincronizarFicheiros, summaryText } from '../../src/tools/sincronizarFicheiros.js';
import { FakeMoodle } from '../helpers/fakeMoodle.js';
import { connect, testConfig, textOf } from '../helpers/mcp.js';

const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

interface Out {
  dry_run: boolean;
  cadeiras: number;
  totais: { novos: number; atualizados: number; links: number };
  novos: string[];
  listas_truncadas: boolean;
}

describe('sincronizar_ficheiros (via MCP)', () => {
  let tmp: string;
  let root: string;
  let moodle: FakeMoodle;

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'moodle-tool-'));
    root = join(tmp, 'MoodleISEP');
    moodle = new FakeMoodle();
    moodle.setCourse(101, [
      {
        section: 1,
        name: 'Introdução',
        modules: [
          {
            id: 11,
            name: 'Aula',
            modname: 'resource',
            contextid: 500,
            files: [{ ctx: 500, path: '/', name: 'aula01.pdf', modified: 1 }],
          },
          { id: 12, name: 'Link', modname: 'url', url: 'https://example.test/x' },
        ],
      },
    ]);
  });
  afterEach(() => rm(tmp, { recursive: true, force: true }));

  const start = () =>
    connect(moodle.fetch().fetch, { config: { ...testConfig, downloadDir: root } });

  it('is declared as non-destructive and idempotent', async () => {
    const { client } = await start();
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'sincronizar_ficheiros')!;
    expect(tool.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
  });

  it('dry_run for one course reports without writing', async () => {
    const { client } = await start();
    const res = await client.callTool({
      name: 'sincronizar_ficheiros',
      arguments: { cadeira: 'arqcp', dry_run: true },
    });
    expect(res.isError).toBeFalsy();
    const data = res.structuredContent as unknown as Out;
    expect(data).toMatchObject({
      dry_run: true,
      cadeiras: 1,
      novos: ['ARQCP/01 - Introdução/aula01.pdf'],
    });
    expect(data.totais.links).toBe(1);
    expect(textOf(res)).toContain('Simulação: nada foi descarregado');
    expect(textOf(res)).toContain('Seriam descarregados (novos) (1):');
    expect(await exists(root)).toBe(false);
  });

  it('syncs, then reports nothing new on the second run', async () => {
    const { client } = await start();
    const first = await client.callTool({
      name: 'sincronizar_ficheiros',
      arguments: { cadeira: 'arqcp' },
    });
    expect((first.structuredContent as unknown as Out).totais.novos).toBe(1);
    expect(await exists(join(root, 'ARQCP/01 - Introdução/aula01.pdf'))).toBe(true);

    const second = await client.callTool({
      name: 'sincronizar_ficheiros',
      arguments: { cadeira: 'arqcp' },
    });
    expect((second.structuredContent as unknown as Out).totais).toMatchObject({
      novos: 0,
      atualizados: 0,
    });
    expect(textOf(second)).toContain('1 cadeira(s): 0 novos, 0 atualizados');
  });

  it('without cadeira syncs every visible course', async () => {
    const { client } = await start();
    const res = await client.callTool({ name: 'sincronizar_ficheiros', arguments: {} });
    expect((res.structuredContent as unknown as Out).cadeiras).toBe(7);
  });

  it('sends progress notifications when the client asks for them', async () => {
    const { client } = await start();
    const progress: { progress: number; total?: number; message?: string }[] = [];
    await client.callTool(
      { name: 'sincronizar_ficheiros', arguments: { cadeira: 'arqcp', dry_run: true } },
      undefined,
      { onprogress: (p) => void progress.push(p) },
    );
    expect(progress.map((p) => [p.progress, p.total])).toEqual([
      [0, 1],
      [1, 1],
    ]);
    expect(progress[0]!.message).toContain('ARQCP(85515)');
  });

  it('refuses to run two syncs at the same time', async () => {
    const { ctx } = await start();
    const args = { cadeira: 'arqcp', dry_run: true };
    const [a, b] = await Promise.allSettled([
      sincronizarFicheiros(ctx, args),
      sincronizarFicheiros(ctx, args),
    ]);
    expect(a.status).toBe('fulfilled');
    expect(b.status).toBe('rejected');
    expect(String((b as PromiseRejectedResult).reason)).toContain('Já está a decorrer');
    // and the lock is released afterwards
    await expect(sincronizarFicheiros(ctx, args)).resolves.toBeDefined();
  });
});

describe('summaryText', () => {
  it('caps long lists', () => {
    const novos = Array.from({ length: 40 }, (_, i) => `f${i}.pdf`);
    const text = summaryText({
      pasta: '/x',
      dry_run: false,
      cadeiras: 1,
      novos,
      atualizados: [],
      ignorados: [{ ficheiro: 'big.mp4', motivo: '300 MB' }],
      erros: [{ item: 'a.pdf', erro: 'HTTP 404' }],
      removidos: ['old.pdf'],
      links: 0,
    });
    expect(text).toContain('Novos (40):');
    expect(text).toContain('… e mais 15');
    expect(text).toContain('big.mp4 — 300 MB');
    expect(text).toContain('a.pdf — HTTP 404');
    expect(text).toContain('Removidos no Moodle (1):');
  });
});
