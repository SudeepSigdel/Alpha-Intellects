import { createServer, type Server, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { AddressInfo } from 'node:net';

export interface StaticServerHandle {
  url: string;
  close: () => Promise<void>;
}

export async function startStaticServer(rootDir: string): Promise<StaticServerHandle> {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;

    if (request.method !== 'GET') {
      response.statusCode = 405;
      response.end('Method Not Allowed');
      return;
    }

    if (pathname === '/' || pathname === '/test-site' || pathname === '/test-site/') {
      await serveFile(response, resolve(rootDir, 'test-site', 'index.html'));
      return;
    }

    if (pathname === '/test-site/index.html') {
      await serveFile(response, resolve(rootDir, 'test-site', 'index.html'));
      return;
    }

    if (pathname.startsWith('/test-pages/')) {
      const fileName = pathname.slice('/test-pages/'.length);
      if (/^[A-Za-z0-9._-]+\.html$/.test(fileName)) {
        await serveFile(response, resolve(rootDir, 'src', 'test-pages', fileName));
        return;
      }
    }

    response.statusCode = 404;
    response.end('Not Found');
  });

  await new Promise<void>((resolvePromise) => {
    server.listen(0, '127.0.0.1', resolvePromise);
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    await closeServer(server);
    throw new Error('Static server failed to start');
  }

  const port = (address as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      await closeServer(server);
    },
  };
}

async function serveFile(response: ServerResponse, filePath: string): Promise<void> {
  try {
    const html = await readFile(filePath, 'utf8');
    response.statusCode = 200;
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(html);
  } catch {
    response.statusCode = 404;
    response.end('Not Found');
  }
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolvePromise, rejectPromise) => {
    server.close((error) => {
      if (error) {
        rejectPromise(error);
        return;
      }

      resolvePromise();
    });
  }).catch(() => undefined);
}
