import { spawn } from 'node:child_process';
import { createServer } from 'vite';

process.env.VITE_E2E_MOCK = '1';

const server = await createServer({
  configFile: './vite.config.ts',
  mode: 'e2e',
  server: {
    host: '127.0.0.1',
    port: 4174,
    strictPort: true,
  },
  logLevel: 'error',
});

await server.listen();

const args = process.argv.slice(2);
const child = spawn(
  process.execPath,
  ['node_modules/@playwright/test/cli.js', 'test', ...args],
  {
    stdio: 'inherit',
    env: { ...process.env, VITE_E2E_MOCK: '1' },
  },
);

const exitCode = await new Promise((resolve) => {
  child.on('exit', (code) => resolve(code ?? 1));
  child.on('error', () => resolve(1));
});

await server.close();
process.exit(exitCode);
