import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { forumType } from '../moodle/forums.js';
import { type ToolContext, UNTRUSTED_NOTE, ok, safely } from './common.js';

export const listarForunsInput = {
  cadeira: z
    .string()
    .min(1)
    .optional()
    .describe('Opcional: id, nome curto ou parte do nome. Sem cadeira, lista os fóruns de todas.'),
};

export const listarForunsOutput = {
  foruns: z.array(
    z.object({
      cadeira: z.string(),
      cadeira_id: z.number(),
      forum_id: z.number(),
      nome: z.string(),
      tipo: z.string(),
      discussoes: z.number(),
    }),
  ),
};

export async function listarForuns(ctx: ToolContext, args: { cadeira?: string }) {
  const courses = args.cadeira
    ? [await ctx.courses.resolve(args.cadeira)]
    : await ctx.courses.listCourses();
  const byId = new Map(courses.map((c) => [c.id, c]));
  const foruns = (await ctx.forums.forums(courses)).map((f) => ({
    cadeira: byId.get(f.course)?.shortname ?? String(f.course),
    cadeira_id: f.course,
    forum_id: f.id,
    nome: f.name,
    tipo: forumType(f.type),
    discussoes: f.numdiscussions,
  }));

  const lines = foruns.length
    ? [`${foruns.length} fórum(s):`]
    : ['Não há fóruns visíveis' + (args.cadeira ? ` em ${courses[0]?.shortname}.` : '.')];
  let current = '';
  for (const f of foruns) {
    if (f.cadeira !== current) {
      current = f.cadeira;
      lines.push(`\n## ${current}`);
    }
    lines.push(`- ${f.nome} [${f.tipo}] — ${f.discussoes} discussões (forum_id ${f.forum_id})`);
  }
  return ok(lines.join('\n'), { foruns });
}

export function registerListarForuns(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'listar_foruns',
    {
      title: 'Listar fóruns',
      description:
        'Lista os fóruns das cadeiras (incluindo os fóruns de avisos), com o tipo e o número de discussões. ' +
        'Usa para saber que fóruns existem; para ver o que foi publicado, usa discussoes_recentes. ' +
        UNTRUSTED_NOTE,
      inputSchema: listarForunsInput,
      outputSchema: listarForunsOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safely((args: { cadeira?: string | undefined }) =>
      listarForuns(ctx, args.cadeira ? { cadeira: args.cadeira } : {}),
    ),
  );
}
