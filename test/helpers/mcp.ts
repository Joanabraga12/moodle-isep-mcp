import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Config } from '../../src/config.js';
import { createContext, createServer } from '../../src/server.js';
import type { ToolContext } from '../../src/tools/common.js';

export const TEST_TOKEN = 'abcdef0123456789abcdef0123456789';

export const testConfig: Config = {
  moodleUrl: 'https://moodle.example.test',
  token: TEST_TOKEN,
  downloadDir: '/tmp/moodle-isep-mcp-test',
  rateLimitRps: 1000,
  cacheTtlMs: 60_000,
  timeoutMs: 1000,
  maxFileBytes: 200 * 1024 * 1024,
};

/** Spins up the real MCP server and a client connected over an in-memory transport. */
export async function connect(fetchFn: typeof fetch, override: Partial<ToolContext> = {}) {
  const ctx = { ...createContext(testConfig, fetchFn), ...override };
  const server = createServer(ctx);
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, ctx };
}

export function textOf(result: unknown): string {
  const content = (result as { content: { type: string; text: string }[] }).content;
  return content.map((c) => c.text).join('\n');
}
