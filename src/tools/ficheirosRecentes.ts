import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { TokenInvalidError } from '../moodle/errors.js';
import { recentFiles } from '../moodle/materials.js';
import { formatLisbon, fromUnix, toLisbonIso, toUnix } from '../util/dates.js';
import { formatBytes } from '../util/format.js';
import { redactError } from '../util/redact.js';
import { type ToolContext, UNTRUSTED_NOTE, ok, safely } from './common.js';

export const ficheirosRecentesInput = {
  dias: z
    .number()
    .int()
    .min(1)
    .max(60)
    .default(7)
    .describe('Quantos dias para trás procurar (1–60). Por defeito 7.'),
};

const RecentOut = z.object({
  nome: z.string(),
  seccao: z.string(),
  modulo: z.string(),
  caminho: z.string(),
  tamanho: z.number(),
  timemodified: z.number(),
  data: z.string(),
});

export const ficheirosRecentesOutput = {
  desde: z.string(),
  dias: z.number(),
  total: z.number(),
  cadeiras: z.array(
    z.object({ cadeira: z.string(), cadeira_id: z.number(), ficheiros: z.array(RecentOut) }),
  ),
  erros: z.array(z.object({ cadeira: z.string(), erro: z.string() })),
};

export async function ficheirosRecentes(ctx: ToolContext, args: { dias: number }) {
  const now = ctx.now?.() ?? new Date();
  const since = toUnix(now) - args.dias * 86_400;
  const courses = await ctx.courses.listCourses();

  // Requests go through the shared rate limiter, so firing them together is safe.
  const results = await Promise.all(
    courses.map(async (course) => {
      try {
        return { course, files: recentFiles(await ctx.materials.get(course), since) };
      } catch (e) {
        if (e instanceof TokenInvalidError) throw e; // affects every course: fail the whole call
        return { course, error: redactError(e) };
      }
    }),
  );

  const cadeiras = results
    .filter((r) => r.files && r.files.length > 0)
    .map((r) => ({
      cadeira: r.course.shortname,
      cadeira_id: r.course.id,
      ficheiros: (r.files ?? []).map((f) => ({
        ...f,
        data: toLisbonIso(fromUnix(f.timemodified)),
      })),
    }))
    .sort((a, b) => (b.ficheiros[0]?.timemodified ?? 0) - (a.ficheiros[0]?.timemodified ?? 0));
  const erros = results.flatMap((r) =>
    r.error ? [{ cadeira: r.course.shortname, erro: r.error }] : [],
  );
  const total = cadeiras.reduce((n, c) => n + c.ficheiros.length, 0);

  const lines = [
    total
      ? `${total} ficheiro(s) novo(s) ou alterado(s) nos últimos ${args.dias} dias:`
      : `Nenhum ficheiro novo ou alterado nos últimos ${args.dias} dias.`,
  ];
  for (const c of cadeiras) {
    lines.push(`\n## ${c.cadeira}`);
    for (const f of c.ficheiros) {
      lines.push(
        `- ${f.nome} (${formatBytes(f.tamanho)}, ${formatLisbon(fromUnix(f.timemodified))}) — ${f.seccao} › ${f.modulo}`,
      );
    }
  }
  if (erros.length) {
    lines.push(
      `\nNão foi possível ler: ${erros.map((e) => `${e.cadeira} (${e.erro})`).join('; ')}`,
    );
  }

  return ok(lines.join('\n'), {
    desde: toLisbonIso(fromUnix(since)),
    dias: args.dias,
    total,
    cadeiras,
    erros,
  });
}

export function registerFicheirosRecentes(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'ficheiros_recentes',
    {
      title: 'Ficheiros recentes',
      description:
        'Lista os ficheiros publicados ou alterados nos últimos dias em todas as cadeiras, agrupados por cadeira ' +
        'e do mais recente para o mais antigo. Usa quando a utilizadora pergunta se saíram materiais, slides ' +
        'ou enunciados novos (por exemplo "saíram slides novos de ARQCP?"). ' +
        UNTRUSTED_NOTE,
      inputSchema: ficheirosRecentesInput,
      outputSchema: ficheirosRecentesOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safely((args: { dias: number }) => ficheirosRecentes(ctx, args)),
  );
}
