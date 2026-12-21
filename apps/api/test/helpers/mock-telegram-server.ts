import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface MockTelegramRequest {
  method: string;
  path: string;
  headers: http.IncomingHttpHeaders;
  body: unknown;
  rawBody: string;
}

export interface MockTelegramResponse {
  status?: number;
  body?: unknown;
  delayMs?: number;
}

export type MockTelegramHandler = (
  request: MockTelegramRequest,
) => MockTelegramResponse | Promise<MockTelegramResponse>;

export interface MockTelegramServer {
  baseUrl: string;
  requests: MockTelegramRequest[];
  close: () => Promise<void>;
}

export async function startMockTelegram(
  handler: MockTelegramHandler,
): Promise<MockTelegramServer> {
  const requests: MockTelegramRequest[] = [];

  const server = http.createServer((req, res) => {
    let rawBody = '';
    req.on('data', (chunk) => {
      rawBody += String(chunk);
    });
    req.on('end', () => {
      let parsedBody: unknown = null;
      if (rawBody.trim() !== '') {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
      }
      const record: MockTelegramRequest = {
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body: parsedBody,
        rawBody,
      };
      requests.push(record);

      void Promise.resolve(handler(record))
        .then(async (spec) => {
          if (spec.delayMs && spec.delayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, spec.delayMs));
          }
          res.statusCode = spec.status ?? 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(spec.body ?? {}));
        })
        .catch(() => {
          res.statusCode = 500;
          res.end(JSON.stringify({ ok: false, description: 'mock failure' }));
        });
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = (server.address() as AddressInfo).port;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
