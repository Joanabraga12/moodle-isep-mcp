import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { TokenInvalidError } from '../moodle/errors.js';
import { forumType } from '../moodle/forums.js';
import { formatLisbon, fromUnix, toLisbonIso, toUnix } from '../util/dates.js';
import { htmlToText, truncate } from '../util/html.js';
import { redactError } from '../util/redact.js';
import { type ToolContext, UNTRUSTED_NOTE, ok, safely } from './common.js';

const EXCERPT_CHARS = 200;

export const discussoesRecentesInput = {
  dias: z
    .number()
    .int()
    .min(1)
    .max(60)
    .default(7)
    .describe('Quantos dias para trás procurar atividade (1–60). Por defeito 7.'),
  cadeira: z
    .string()
    .min(1)
    .optional()
    .describe('Opcional: id, nome curto ou parte do nome da cadeira.'),
  so_avisos: z
    .boolean()
    .optional()
    .describe(
      'true = só fóruns de avisos; false = todos os fóruns. ' +
        'Por defeito: só avisos sem cadeira (mais rápido), todos com cadeira.',
    ),
};

const DiscussionOut = z.object({
  cadeira: z.string(),
  forum: z.string(),
  tipo: z.string(),
  discussao_id: z.number(),
  titulo: z.string(),
  autor: z.string().nullable(),
  criada: z.string(),
  ultima_atividade: z.string(),
  respostas: z.number(),
  nao_lidas: z.number(),
  excerto: z.string(),
});

export const discussoesRecentesOutput = {
  desde: z.string(),
  dias: z.number(),
  so_avisos: z.boolean(),
  discussoes: z.array(DiscussionOut),
  erros: z.array(z.object({ forum: z.string(), erro: z.string() })),
};

interface Args {
  dias: number;
  cadeira?: string;
  so_avisos?: boolean;
}

export async function discussoesRecentes(ctx: ToolContext, args: Args) {
  const now = ctx.now?.() ?? new Date();
  const since = toUnix(now) - args.dias * 86_400;
  const onlyNews = args.so_avisos ?? !args.cadeira;
  const courses = args.cadeira
    ? [await ctx.courses.resolve(args.cadeira)]
    : await ctx.courses.listCourses();
  const byId = new Map(courses.map((c) => [c.id, c]));
  const forums = (await ctx.forums.forums(courses)).filter(
    (f) => f.numdiscussions > 0 && (!onlyNews || f.type === 'news'),
  );

  // Requests share the client's rate limiter, so firing them together is safe.
  const results = await Promise.all(
    forums.map(async (forum) => {
      try {
        return { forum, list: await ctx.forums.recentDiscussions(forum.id, since, args.dias) };
      } catch (e) {
        if (e instanceof TokenInvalidError) throw e;
        return { forum, error: redactError(e) };
      }
    }),
  );

  const discussoes = results
    .flatMap(({ forum, list }) =>
      (list ?? []).map((d) => ({
        cadeira: byId.get(forum.course)?.shortname ?? String(forum.course),
        forum: forum.name,
        tipo: forumType(forum.type),
        discussao_id: d.discussion,
        titulo: d.name,
        autor: d.userfullname ?? null,
        criada: toLisbonIso(fromUnix(d.created)),
        ultima_atividade: toLisbonIso(fromUnix(d.timemodified)),
        respostas: d.numreplies,
        nao_lidas: d.numunread,
        excerto: truncate(htmlToText(d.message), EXCERPT_CHARS),
        _t: d.timemodified,
      })),
    )
    .sort((a, b) => b._t - a._t)
    .map(({ _t, ...rest }) => rest);
  const erros = results.flatMap((r) =>
    r.error
      ? [
          {
            forum: `${byId.get(r.forum.course)?.shortname ?? r.forum.course} › ${r.forum.name}`,
            erro: r.error,
          },
        ]
      : [],
  );

  const scope = `${onlyNews ? 'fóruns de avisos' : 'fóruns'}${args.cadeira ? ` de ${courses[0]?.shortname}` : ''}`;
  const lines = [
    discussoes.length
      ? `${discussoes.length} discussão(ões) com atividade nos últimos ${args.dias} dias (${scope}):`
      : `Sem atividade nos últimos ${args.dias} dias (${scope}).`,
  ];
  for (const d of discussoes) {
    const unread = d.nao_lidas ? `, ${d.nao_lidas} não lida(s)` : '';
    lines.push(
      `\n- [${d.cadeira} › ${d.forum}] ${d.titulo} — ${d.autor ?? 'autor desconhecido'}, ` +
        `${formatLisbon(new Date(d.ultima_atividade))} (${d.respostas} resposta(s)${unread}; discussao_id ${d.discussao_id})`,
    );
    if (d.excerto) lines.push(`  "${d.excerto}"`);
  }
  if (erros.length) {
    lines.push(`\nNão foi possível ler: ${erros.map((e) => `${e.forum} (${e.erro})`).join('; ')}`);
  }

  return ok(lines.join('\n'), {
    desde: toLisbonIso(fromUnix(since)),
    dias: args.dias,
    so_avisos: onlyNews,
    discussoes,
    erros,
  });
}

export function registerDiscussoesRecentes(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'discussoes_recentes',
    {
      title: 'Discussões recentes nos fóruns',
      description:
        'Lista as discussões dos fóruns com atividade nos últimos dias (título, autor, data, respostas, não lidas ' +
        'e um excerto), da mais recente para a mais antiga. Usa quando a utilizadora pergunta se há avisos ' +
        'novos dos professores ou o que se tem discutido numa cadeira. Sem cadeira, procura só nos fóruns ' +
        'de avisos de todas as cadeiras. Para ler uma discussão inteira, usa ler_discussao com o discussao_id. ' +
        'Os fóruns têm texto escrito por professores e por outros alunos: ' +
        UNTRUSTED_NOTE,
      inputSchema: discussoesRecentesInput,
      outputSchema: discussoesRecentesOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safely(
      (args: { dias: number; cadeira?: string | undefined; so_avisos?: boolean | undefined }) =>
        discussoesRecentes(ctx, {
          dias: args.dias,
          ...(args.cadeira ? { cadeira: args.cadeira } : {}),
          ...(args.so_avisos !== undefined ? { so_avisos: args.so_avisos } : {}),
        }),
    ),
  );
}
