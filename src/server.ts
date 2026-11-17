import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Config } from './config.js';
import { MoodleClient } from './moodle/client.js';
import { CourseService } from './moodle/courses.js';
import { ForumService } from './moodle/forums.js';
import { MaterialsService } from './moodle/materials.js';
import { TokenBucket } from './moodle/rateLimiter.js';
import type { ToolContext } from './tools/common.js';
import { registerDiscussoesRecentes } from './tools/discussoesRecentes.js';
import { registerFicheirosRecentes } from './tools/ficheirosRecentes.js';
import { registerListarCadeiras } from './tools/listarCadeiras.js';
import { registerLerDiscussao } from './tools/lerDiscussao.js';
import { registerListarForuns } from './tools/listarForuns.js';
import { registerListarMateriais } from './tools/listarMateriais.js';
import { registerPrazos } from './tools/prazos.js';
import { registerSincronizarFicheiros } from './tools/sincronizarFicheiros.js';

export const SERVER_NAME = 'moodle-isep';
export const SERVER_VERSION = '0.2.0';

/** Builds the tool context from config. `fetch` is injectable for tests. */
export function createContext(config: Config, fetchFn?: typeof fetch): ToolContext {
  const client = new MoodleClient({
    baseUrl: config.moodleUrl,
    token: config.token,
    timeoutMs: config.timeoutMs,
    rateLimiter: new TokenBucket({ ratePerSecond: config.rateLimitRps }),
    ...(fetchFn ? { fetch: fetchFn } : {}),
  });
  return {
    config,
    client,
    courses: new CourseService(client, config.cacheTtlMs),
    materials: new MaterialsService(client, config.cacheTtlMs),
    forums: new ForumService(client, config.cacheTtlMs),
  };
}

export function createServer(ctx: ToolContext): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerListarCadeiras(server, ctx);
  registerListarMateriais(server, ctx);
  registerPrazos(server, ctx);
  registerFicheirosRecentes(server, ctx);
  registerSincronizarFicheiros(server, ctx);
  registerListarForuns(server, ctx);
  registerDiscussoesRecentes(server, ctx);
  registerLerDiscussao(server, ctx);
  return server;
}
