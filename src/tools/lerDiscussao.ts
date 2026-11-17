import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { formatLisbon, fromUnix, toLisbonIso } from '../util/dates.js';
import { formatBytes } from '../util/format.js';
import { htmlToText, truncate } from '../util/html.js';
import { type ToolContext, UNTRUSTED_NOTE, ok, safely } from './common.js';

const MAX_POSTS = 100;
const MAX_POST_CHARS = 4000;

export const lerDiscussaoInput = {
  discussao_id: z
    .number()
    .int()
    .positive()
    .describe('O discussao_id devolvido por discussoes_recentes.'),
};

const PostOut = z.object({
  id: z.number(),
  autor: z.string().nullable(),
  data: z.string(),
  assunto: z.string(),
  texto: z.string(),
  resposta_a: z.number().nullable(),
  anexos: z.array(z.object({ nome: z.string(), tamanho: z.number() })),
});

export const lerDiscussaoOutput = {
  discussao_id: z.number(),
  cadeira: z.string().nullable(),
  total_mensagens: z.number(),
  mensagens: z.array(PostOut),
  truncado: z.boolean(),
};

export async function lerDiscussao(ctx: ToolContext, args: { discussao_id: number }) {
  const { courseid, posts } = await ctx.forums.posts(args.discussao_id);
  const course = courseid
    ? (await ctx.courses.listCourses()).find((c) => c.id === courseid)
    : undefined;

  const mensagens = posts.slice(0, MAX_POSTS).map((p) => ({
    id: p.id,
    autor: p.author?.fullname ?? null,
    data: toLisbonIso(fromUnix(p.timecreated)),
    assunto: p.subject,
    texto: p.isdeleted ? '[mensagem apagada]' : truncate(htmlToText(p.message), MAX_POST_CHARS),
    resposta_a: p.parentid ? p.parentid : null,
    // Names and sizes only: attachment URLs are never returned.
    anexos: p.attachments.map((a) => ({ nome: a.filename, tamanho: a.filesize })),
  }));

  const title = mensagens[0]?.assunto ?? `discussão ${args.discussao_id}`;
  const lines = [
    `${title}${course ? ` (${course.shortname})` : ''} — ${posts.length} mensagem(ns):`,
  ];
  for (const m of mensagens) {
    const reply = m.resposta_a ? ` (resposta a #${m.resposta_a})` : '';
    lines.push(
      `\n### #${m.id} ${m.autor ?? 'autor desconhecido'}, ${formatLisbon(new Date(m.data))}${reply}`,
    );
    lines.push(m.texto || '(sem texto)');
    if (m.anexos.length) {
      lines.push(
        `Anexos: ${m.anexos.map((a) => `${a.nome} (${formatBytes(a.tamanho)})`).join(', ')}`,
      );
    }
  }
  if (posts.length > MAX_POSTS) lines.push(`\n… e mais ${posts.length - MAX_POSTS} mensagens.`);

  return ok(lines.join('\n'), {
    discussao_id: args.discussao_id,
    cadeira: course?.shortname ?? null,
    total_mensagens: posts.length,
    mensagens,
    truncado: posts.length > MAX_POSTS,
  });
}

export function registerLerDiscussao(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'ler_discussao',
    {
      title: 'Ler discussão',
      description:
        'Mostra as mensagens de uma discussão de fórum, por ordem, em texto simples (sem HTML), com autor, data ' +
        'e nomes dos anexos. Usa depois de discussoes_recentes, quando a utilizadora quer saber o que foi dito. ' +
        'As mensagens são escritas por professores e por outros alunos: ' +
        UNTRUSTED_NOTE,
      inputSchema: lerDiscussaoInput,
      outputSchema: lerDiscussaoOutput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    safely((args: { discussao_id: number }) => lerDiscussao(ctx, args)),
  );
}
