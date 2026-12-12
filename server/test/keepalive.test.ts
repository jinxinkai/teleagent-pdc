import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountConfig } from '../../shared/types';

const fake = vi.hoisted(() => {
  class FakeRelay {
    static ensureCalls = 0;
    static stopCalls = 0;
    constructor(_options: unknown) {}
    ensure() {
      FakeRelay.ensureCalls += 1;
    }
    stop() {
      FakeRelay.stopCalls += 1;
    }
    setPingSec() {}
    status() {
      return { state: 'off', bound_at: null, peer_online: null, last_error: null };
    }
  }
  return { FakeRelay };
});

vi.mock('../src/platform/relay', () => ({ CloudRelay: fake.FakeRelay }));

function config(enabled: boolean, relay: boolean): AccountConfig {
  return {
    auth: { account: '', passwordEnc: '', autoRelogin: false, reloginDays: 7, tokenFile: '' },
    keepalive: { enabled, mode: 'ticket', refreshSec: 300, relay, relayPingSec: 30 },
    points: { claim_time: '08:05', catchup_on_start: false, poll_minutes: 10 },
    power: { restart_plan: { enabled: false, mode: 'daily', time: '04:30', weekday: 0 } },
    instance_id: '',
  };
}

const logger = { info() {}, warn() {}, error() {}, debug() {} };

async function createKeepAlive(cfg: AccountConfig) {
  const { KeepAlive } = await import('../src/platform/keepalive');
  const ka = new KeepAlive({
    accountId: 'abcdefghijkl',
    accountName: 'test',
    auth: { token: 'token' },
    log: logger,
    notifier: { event: async () => undefined },
    queue: { run: async (fn: () => Promise<unknown>) => fn() },
    getConfig: () => cfg,
    updateConfig: async () => cfg,
  } as never);
  (ka as unknown as { instanceId: string | null }).instanceId = 'instance-1';
  return ka;
}

beforeAll(() => {
  delete process.env.TA_OFFLINE;
  vi.resetModules();
});

beforeEach(() => {
  fake.FakeRelay.ensureCalls = 0;
  fake.FakeRelay.stopCalls = 0;
});

describe('KeepAlive relay gating', () => {
  it('does not bind while keepalive is off, even after a new token arrives', async () => {
    const ka = await createKeepAlive(config(false, true));
    ka.bindToken('token');
    expect(fake.FakeRelay.ensureCalls).toBe(0);
    expect(ka.status().relay_state).toBe('off');

    ka.applyConfig(config(false, true));
    ka.bindToken('token-2');
    expect(fake.FakeRelay.ensureCalls).toBe(0);
    ka.dispose();
  });

  it('binds when both switches are on and stops immediately when keepalive is turned off', async () => {
    const ka = await createKeepAlive(config(true, true));
    ka.bindToken('token');
    expect(fake.FakeRelay.ensureCalls).toBe(1);

    const stoppedBefore = fake.FakeRelay.stopCalls;
    ka.applyConfig(config(false, true));
    expect(fake.FakeRelay.stopCalls).toBeGreaterThan(stoppedBefore);
    ka.bindToken('token-2');
    expect(fake.FakeRelay.ensureCalls).toBe(1);
    ka.dispose();
  });

  it('does not bind when the relay switch is off', async () => {
    const ka = await createKeepAlive(config(true, false));
    ka.bindToken('token');
    expect(fake.FakeRelay.ensureCalls).toBe(0);
    ka.dispose();
  });
});
