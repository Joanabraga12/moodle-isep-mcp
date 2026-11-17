#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ConfigError, loadConfig } from './config.js';
import { createContext, createServer } from './server.js';
import { logger } from './util/logger.js';
import { redactError } from './util/redact.js';

/*
 * IMPORTANT: with the stdio transport, stdout carries the MCP protocol.
 * Never write to stdout here (no console.log); use `logger`, which writes to stderr.
 */

// Load .env from the project root, regardless of the cwd Claude starts us in.
const envPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

async function main(): Promise<void> {
  const config = loadConfig();
  const server = createServer(createContext(config));
  await server.connect(new StdioServerTransport());
  logger.info('moodle-isep MCP server running on stdio');
}

main().catch((e: unknown) => {
  if (e instanceof ConfigError) {
    process.stderr.write(`${e.message}\n`);
  } else {
    logger.error('fatal', { error: redactError(e) });
  }
  process.exit(1);
});
