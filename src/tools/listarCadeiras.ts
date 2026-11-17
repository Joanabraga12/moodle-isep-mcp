import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { type ToolContext, UNTRUSTED_NOTE, ok, safely } from './common.js';

const CourseOut = z.object({ id: z.number(), shortname: z.string(), fullname: z.string() });

export const listarCadeirasOutput = { cadeiras: z.array(CourseOut) };

export async function listarCadeiras(ctx: ToolContext) {
  const cadeiras = await ctx.courses.listCourses();
  const text = cadeiras.length
    ? `${cadeiras.length} cadeiras:\n` +
      cadeiras.map((c) => `- ${c.shortname} — ${c.fullname} (id ${c.id})`).join('\n')
    : 'Não há cadeiras visíveis nesta conta.';
  return ok(text, { cadeiras });
}

export function registerListarCadeiras(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'listar_cadeiras',
    {
      title: 'Listar cadeiras',
      description:
        'Lista as cadeiras do Moodle ISEP em que a utilizadora está inscrita (id, nome curto e nome completo). ' +
        'Usa quando ela pergunta que cadeiras tem, ou para descobrir o id/nome exato de uma cadeira. ' +
        UNTRUSTED_NOTE,
      outputSchema: listarCadeirasOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safely(() => listarCadeiras(ctx)),
  );
}
