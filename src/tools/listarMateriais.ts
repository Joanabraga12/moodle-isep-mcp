import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { MaterialSection } from '../moodle/materials.js';
import { formatLisbon, fromUnix, toLisbonIso } from '../util/dates.js';
import { formatBytes } from '../util/format.js';
import { type ToolContext, UNTRUSTED_NOTE, ok, safely } from './common.js';

export const listarMateriaisInput = {
  cadeira: z.string().min(1).describe('Id, nome curto (ex.: "arqcp") ou parte do nome da cadeira.'),
};

const FileOut = z.object({
  nome: z.string(),
  caminho: z.string(),
  tamanho: z.number(),
  mimetype: z.string().nullable(),
  timemodified: z.number(),
  data: z.string(),
});

export const listarMateriaisOutput = {
  cadeira: z.object({ id: z.number(), shortname: z.string(), fullname: z.string() }),
  seccoes: z.array(
    z.object({
      numero: z.number(),
      nome: z.string(),
      modulos: z.array(
        z.object({
          nome: z.string(),
          tipo: z.string(),
          url: z.string().nullable(),
          ficheiros: z.array(FileOut),
        }),
      ),
    }),
  ),
};

/** Shape returned to the model: no fileurl, no internal ids. */
function toOutput(sections: MaterialSection[]) {
  return sections.map((s) => ({
    numero: s.numero,
    nome: s.nome,
    modulos: s.modulos.map((m) => ({
      nome: m.nome,
      tipo: m.tipo,
      url: m.url,
      ficheiros: m.ficheiros.map((f) => ({
        nome: f.nome,
        caminho: f.caminho,
        tamanho: f.tamanho,
        mimetype: f.mimetype,
        timemodified: f.timemodified,
        data: toLisbonIso(fromUnix(f.timemodified)),
      })),
    })),
  }));
}

function toText(shortname: string, sections: ReturnType<typeof toOutput>): string {
  const lines = [`Materiais de ${shortname}:`];
  for (const s of sections) {
    if (s.modulos.length === 0) continue;
    lines.push(`\n## ${s.nome}`);
    for (const m of s.modulos) {
      const extra = m.tipo === 'url' && m.url ? ` → ${m.url}` : '';
      lines.push(`- ${m.nome} [${m.tipo}]${extra}`);
      for (const f of m.ficheiros) {
        const path = f.caminho === '/' ? '' : f.caminho.replace(/^\//, '');
        lines.push(
          `  - ${path}${f.nome} (${formatBytes(f.tamanho)}, ${formatLisbon(fromUnix(f.timemodified))})`,
        );
      }
    }
  }
  return lines.length > 1 ? lines.join('\n') : `${shortname} não tem materiais visíveis.`;
}

export async function listarMateriais(ctx: ToolContext, args: { cadeira: string }) {
  const course = await ctx.courses.resolve(args.cadeira);
  const seccoes = toOutput(await ctx.materials.get(course));
  return ok(toText(course.shortname, seccoes), { cadeira: course, seccoes });
}

export function registerListarMateriais(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'listar_materiais',
    {
      title: 'Listar materiais',
      description:
        'Mostra os materiais de uma cadeira, organizados por secção e módulo, com nome, tamanho e data de ' +
        'cada ficheiro (hora de Lisboa). Links externos aparecem mas não são ficheiros. ' +
        'Usa quando a utilizadora pergunta que slides, fichas ou ficheiros existem numa cadeira. ' +
        'Para "o que saiu de novo" em várias cadeiras, prefere ficheiros_recentes. ' +
        UNTRUSTED_NOTE,
      inputSchema: listarMateriaisInput,
      outputSchema: listarMateriaisOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safely((args: { cadeira: string }) => listarMateriais(ctx, args)),
  );
}
