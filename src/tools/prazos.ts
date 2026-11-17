import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getDeadlines } from '../moodle/deadlines.js';
import { fromUnix, toLisbonIso } from '../util/dates.js';
import { type ToolContext, UNTRUSTED_NOTE, ok, safely } from './common.js';

export const prazosInput = {
  dias: z
    .number()
    .int()
    .min(1)
    .max(90)
    .default(14)
    .describe('Quantos dias para a frente procurar (1–90). Por defeito 14; "esta semana" ≈ 7.'),
  cadeira: z
    .string()
    .min(1)
    .optional()
    .describe('Opcional: id, nome curto (ex.: "arqcp") ou parte do nome da cadeira.'),
};

const DeadlineOut = z.object({
  cadeira: z.string(),
  cadeira_id: z.number(),
  titulo: z.string(),
  tipo: z.string(),
  data: z.string(),
  data_legivel: z.string(),
  falta: z.string(),
  timestamp: z.number(),
});

export const prazosOutput = {
  desde: z.string(),
  ate: z.string(),
  prazos: z.array(DeadlineOut),
};

export async function prazos(ctx: ToolContext, args: { dias: number; cadeira?: string }) {
  const now = ctx.now?.() ?? new Date();
  const courses = args.cadeira
    ? [await ctx.courses.resolve(args.cadeira)]
    : await ctx.courses.listCourses();

  const { from, to, deadlines } = await getDeadlines(ctx.client, courses, args.dias, now);
  const scope = args.cadeira ? ` em ${courses[0]?.shortname}` : '';
  const text = deadlines.length
    ? `${deadlines.length} prazo(s)${scope} nos próximos ${args.dias} dias (hora de Lisboa):\n` +
      deadlines
        .map((d) => `- ${d.data_legivel} (${d.falta}) · ${d.cadeira} · ${d.tipo} · ${d.titulo}`)
        .join('\n')
    : `Sem prazos${scope} nos próximos ${args.dias} dias.`;

  return ok(text, {
    desde: toLisbonIso(fromUnix(from)),
    ate: toLisbonIso(fromUnix(to)),
    prazos: deadlines,
  });
}

export function registerPrazos(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'prazos',
    {
      title: 'Prazos',
      description:
        'Lista entregas de trabalhos e outros prazos do Moodle (testes, eventos com ação) nos próximos dias, ' +
        'ordenados por data, em hora de Lisboa, com o tempo que falta. ' +
        'Usa quando a utilizadora pergunta o que tem para entregar ou quando acaba um prazo. ' +
        'Não indica se a entrega já foi submetida. ' +
        UNTRUSTED_NOTE,
      inputSchema: prazosInput,
      outputSchema: prazosOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safely((args: { dias: number; cadeira?: string | undefined }) =>
      prazos(ctx, args.cadeira ? { dias: args.dias, cadeira: args.cadeira } : { dias: args.dias }),
    ),
  );
}
