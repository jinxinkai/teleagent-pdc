import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_NETWORK_SETTINGS } from '../../shared/constants';
import type { Logger } from '../src/logger';
import { Api } from '../src/platform/api';
import { PlatformError, requestRaw, setNetworkSettings } from '../src/platform/http';

interface TestServer {
  base: string;
  readonly hits: number;
  close: () => Promise<void>;
}

function serve(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<TestServer> {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    handler(req, res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        base: `http://127.0.0.1:${port}`,
        get hits() {
          return hits;
        },
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

const dropConnection = (req: http.IncomingMessage): void => {
  req.socket.destroy();
};

describe('平台 HTTP 请求的重试与超时', () => {
  beforeEach(() => {
    setNetworkSettings({ ...DEFAULT_NETWORK_SETTINGS, retries: 2, retryDelayMs: 200 });
  });

  afterEach(() => {
    setNetworkSettings({ ...DEFAULT_NETWORK_SETTINGS });
  });

  it('GET 连接中断后按设置重试并最终成功', async () => {
    let firstAttempt = true;
    const server = await serve((req, res) => {
      if (firstAttempt) {
        firstAttempt = false;
        return dropConnection(req);
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"code":0}');
    });
    try {
      const res = await requestRaw({ base: server.base, path: '/probe', method: 'GET' });
      expect(res.status).toBe(200);
      expect(server.hits).toBe(2);
    } finally {
      await server.close();
    }
  });

  it('重试次数用尽后抛出最后一次网络错误', async () => {
    const server = await serve(dropConnection);
    try {
      const error = await requestRaw({ base: server.base, path: '/probe', method: 'GET' }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PlatformError);
      expect((error as PlatformError).code).toBe('ECONNRESET');
      expect(server.hits).toBe(3);
    } finally {
      await server.close();
    }
  });

  it('POST 默认不重试，避免重放写操作', async () => {
    const server = await serve(dropConnection);
    try {
      const error = await requestRaw({ base: server.base, path: '/probe', method: 'POST', body: { id: 1 } }).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(PlatformError);
      expect(server.hits).toBe(1);
    } finally {
      await server.close();
    }
  });

  it('调用方显式 retries: 0 时 GET 不重试（有副作用的领取接口）', async () => {
    const server = await serve(dropConnection);
    try {
      const error = await requestRaw({ base: server.base, path: '/probe', method: 'GET', retries: 0 }).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(PlatformError);
      expect(server.hits).toBe(1);
    } finally {
      await server.close();
    }
  });

  it('未指定 timeoutMs 时按面板设置超时，并抛出可读文案', async () => {
    setNetworkSettings({ ...DEFAULT_NETWORK_SETTINGS, timeoutSec: 5, retries: 0 });
    const server = await serve(() => {
      /* 永不响应 */
    });
    try {
      const error = await requestRaw({ base: server.base, path: '/probe' }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PlatformError);
      expect((error as PlatformError).code).toBe('ETIMEDOUT');
      expect((error as PlatformError).message).toContain('请求超时');
    } finally {
      await server.close();
    }
  });

  it('调用方显式的 timeoutMs 优先于面板设置', async () => {
    setNetworkSettings({ ...DEFAULT_NETWORK_SETTINGS, timeoutSec: 5, retries: 0 });
    const server = await serve(() => {
      /* 永不响应 */
    });
    try {
      const startedAt = Date.now();
      const error = await requestRaw({ base: server.base, path: '/probe', timeoutMs: 150 }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PlatformError);
      expect((error as PlatformError).code).toBe('ETIMEDOUT');
      expect(Date.now() - startedAt).toBeLessThan(2000);
    } finally {
      await server.close();
    }
  });

  it('HTTP 500 不触发网络重试', async () => {
    const server = await serve((_req, res) => {
      res.writeHead(500);
      res.end('boom');
    });
    try {
      const res = await requestRaw({ base: server.base, path: '/probe', method: 'GET' });
      expect(res.status).toBe(500);
      expect(server.hits).toBe(1);
    } finally {
      await server.close();
    }
  });
});

describe('平台业务请求的重试策略', () => {
  const log = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;

  beforeEach(() => {
    setNetworkSettings({ ...DEFAULT_NETWORK_SETTINGS, retries: 2, retryDelayMs: 200 });
  });

  afterEach(() => {
    setNetworkSettings({ ...DEFAULT_NETWORK_SETTINGS });
  });

  it('每日领取（有副作用的 GET）不重试', async () => {
    const server = await serve(dropConnection);
    try {
      const api = new Api({ accountId: 'acc', accountName: 'acc', apiBase: server.base, log });
      api.bindToken('jwt');
      const error = await api.claimDailyLogin().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PlatformError);
      expect(server.hits).toBe(1);
    } finally {
      await server.close();
    }
  });

  it('普通查询 GET 仍按设置重试', async () => {
    let firstAttempt = true;
    const server = await serve((req, res) => {
      if (firstAttempt) {
        firstAttempt = false;
        return dropConnection(req);
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"code":0,"data":{"current_points_balance":"100"}}');
    });
    try {
      const api = new Api({ accountId: 'acc', accountName: 'acc', apiBase: server.base, log });
      api.bindToken('jwt');
      const snapshot = await api.refreshPoints();
      expect(snapshot.ok).toBe(true);
      expect(snapshot.balance).toBe(100);
      expect(server.hits).toBe(2);
    } finally {
      await server.close();
    }
  });
});
