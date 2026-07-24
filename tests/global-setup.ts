import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative, resolve, sep } from 'node:path';

const host = '127.0.0.1';
const port = 4321;
const root = resolve('dist');
const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp'],
  ['.woff2', 'font/woff2'],
]);

export default async function globalSetup() {
  await new Promise<void>((resolveBuild, rejectBuild) => {
    const build = spawn(process.execPath, ['./node_modules/astro/bin/astro.mjs', 'build'], {
      cwd: resolve('.'),
      env: {
        ...process.env,
        ASTRO_TELEMETRY_DISABLED: '1',
        PUBLIC_E2E_FIXTURE: '1',
      },
      stdio: 'inherit',
    });
    build.once('error', rejectBuild);
    build.once('exit', (code) => {
      if (code === 0) resolveBuild();
      else rejectBuild(new Error(`E2E fixture build exited with code ${code ?? 'unknown'}.`));
    });
  });

  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', `http://${host}`).pathname);
      const relativePath = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
      const filePath = resolve(root, `.${relativePath}`);
      const pathFromRoot = relative(root, filePath);

      if (pathFromRoot.startsWith(`..${sep}`) || pathFromRoot === '..') {
        response.writeHead(403).end('Forbidden');
        return;
      }

      const file = await stat(filePath);
      if (!file.isFile()) throw new Error('Not a file');

      response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': contentTypes.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream',
      });
      if (request.method === 'HEAD') {
        response.end();
        return;
      }
      createReadStream(filePath).pipe(response);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, host, resolveListen);
  });

  return async () => {
    await new Promise<void>((resolveClose, rejectClose) => {
      server.close((error) => (error ? rejectClose(error) : resolveClose()));
    });
  };
}
