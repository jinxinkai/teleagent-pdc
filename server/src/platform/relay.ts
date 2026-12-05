import WebSocket from 'ws';
import type { Logger } from '../logger';
import type { RelayState } from '../../../shared/types';

export const RELAY_WS_URL = 'wss://agent.teleai.com.cn/superCowork/sapi/ws';

export interface CloudRelayStatus {
  state: RelayState;
  bound_at: number | null;
  peer_online: boolean | null;
  last_error: string | null;
}

export interface CloudRelayOptions {
  accountId: string;
  accountName: string;
  log: Logger;
  url?: string;
  pingSec?: number;
}

interface RelayFrame {
  type?: string;
  role?: string;
  id?: string;
  payload?: { deviceType?: string; online?: boolean } & Record<string, unknown>;
  resp_result?: { code?: number; msg?: string; message?: string };
}

const BACKOFF_SEC = [1, 2, 5, 10, 30];

/**
 * 保持 TeleAgent 云端中继会话。
 *
 * 平台前端在进入云电脑时会绑定 wss://agent.teleai.com.cn/superCowork/sapi/ws；
 * 这条 WebSocket 就是平台侧的“活跃云端会话”。旧保活只换 ctyun 一次性票据，
 * 从未建立该会话，因此仍会被按“无连接/无任务”策略休眠。
 */
export class CloudRelay {
  private socket: WebSocket | null = null;
  private stopped = true;
  private token: string | null = null;
  private instanceId: string | null = null;
  private state: RelayState = 'off';
  private boundAt: number | null = null;
  private peerOnline: boolean | null = null;
  private lastError: string | null = null;
  private attempts = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private pingSecValue: number;
  private clientId = '';

  constructor(private readonly options: CloudRelayOptions) {
    this.pingSecValue = Math.max(10, Number(options.pingSec) || 30);
  }

  private ctx() {
    return { accountId: this.options.accountId, accountName: this.options.accountName };
  }

  private url(): string {
    return this.options.url || RELAY_WS_URL;
  }

  private pingSec(): number {
    return this.pingSecValue;
  }

  setPingSec(sec: number): void {
    this.pingSecValue = Math.max(10, Number(sec) || 30);
    if (this.pingTimer) this.startPing();
  }

  status(): CloudRelayStatus {
    return {
      state: this.state,
      bound_at: this.boundAt,
      peer_online: this.peerOnline,
      last_error: this.lastError,
    };
  }

  /** 令牌或实例变化时自动重建连接；重复调用幂等。 */
  ensure(token: string | null, instanceId: string | null): void {
    if (!token || !instanceId) {
      this.stop();
      return;
    }
    if (!this.stopped && token === this.token && instanceId === this.instanceId) {
      if (!this.socket && !this.reconnectTimer) this.connect();
      return;
    }
    this.stop();
    this.stopped = false;
    this.token = token;
    this.instanceId = instanceId;
    this.clientId = `web-${instanceId}`;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.state = 'off';
    this.boundAt = null;
    this.peerOnline = null;
    this.clearTimers();
    this.dropSocket(1000, 'client stop');
    this.token = null;
    this.instanceId = null;
  }

  private clearTimers(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.reconnectTimer = null;
    this.pingTimer = null;
  }

  private dropSocket(code: number, reason: string): void {
    const s = this.socket;
    this.socket = null;
    if (!s) return;
    try {
      s.removeAllListeners();
      s.close(code, reason);
    } catch {
      try {
        s.terminate();
      } catch {
        /* ignore */
      }
    }
  }

  private connect(): void {
    if (this.stopped || !this.token || !this.instanceId || this.socket) return;
    this.state = 'connecting';
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url(), {
        perMessageDeflate: false,
        headers: {
          Origin: 'https://agent.teleai.com.cn',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/137.0.0.0',
        },
      });
    } catch (error) {
      this.fail(error);
      return;
    }
    this.socket = socket;
    socket.on('open', () => {
      if (this.socket !== socket) return;
      this.sendBind();
      this.startPing();
    });
    socket.on('message', (data) => {
      if (this.socket === socket) this.onMessage(String(data));
    });
    socket.on('pong', () => {
      /* 服务端回应 WS ping，连接仍然活跃 */
    });
    socket.on('error', (error) => {
      if (this.socket === socket) this.fail(error);
    });
    socket.on('close', (code) => {
      if (this.socket === socket) this.onClose(code);
    });
  }

  private sendBind(): void {
    if (!this.token || !this.instanceId || !this.socket) return;
    const frame = {
      id: `bind-${Date.now()}`,
      type: 'bind_request',
      role: 'mobile',
      hostId: this.instanceId,
      clientId: this.clientId,
      timestamp: Date.now(),
      fromRole: 'web',
      toRole: 'cloud_desktop',
      token: this.token,
    };
    try {
      this.socket.send(JSON.stringify(frame));
    } catch (error) {
      this.fail(error);
    }
  }

  private startPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        try {
          this.socket.ping();
        } catch {
          /* close 事件会触发重连 */
        }
      }
    }, this.pingSec() * 1000);
    this.pingTimer.unref();
  }

  private onMessage(text: string): void {
    let frame: RelayFrame | null = null;
    try {
      frame = JSON.parse(text) as RelayFrame;
    } catch {
      return;
    }
    if (!frame || typeof frame.type !== 'string') return;
    if (frame.type === 'bind_request_ack') {
      const code = frame.resp_result?.code;
      if (code === 0) {
        this.state = 'bound';
        this.boundAt = Date.now();
        this.lastError = null;
        this.attempts = 0;
        this.options.log.info('Relay', '云端中继会话已绑定', this.ctx());
      } else {
        const message = frame.resp_result?.msg || frame.resp_result?.message || `code=${code}`;
        this.lastError = `绑定失败：${message}`;
        this.state = 'error';
        this.options.log.warn('Relay', this.lastError, this.ctx());
        this.dropSocket(1000, 'bind rejected');
        this.scheduleReconnect();
      }
      return;
    }
    if (frame.type === 'peer_status') {
      const payload = frame.payload || {};
      if (payload.deviceType === 'desktop') {
        this.peerOnline = !!payload.online;
      }
      return;
    }
    if (frame.type === 'unbind_notify' || frame.type === 'connection_replaced') {
      this.lastError = frame.type === 'unbind_notify' ? '桌面端已解除绑定' : '会话被替换';
      this.state = 'error';
      this.dropSocket(1000, frame.type);
      this.scheduleReconnect();
    }
  }

  private onClose(code: number): void {
    this.socket = null;
    this.boundAt = null;
    if (this.stopped) {
      this.state = 'off';
      return;
    }
    this.state = 'connecting';
    this.options.log.warn('Relay', `云端中继连接断开（${code}），准备重连`, this.ctx());
    this.scheduleReconnect();
  }

  private fail(error: unknown): void {
    this.lastError = (error as Error).message || String(error);
    this.state = 'error';
    if (this.attempts === 0) this.options.log.warn('Relay', `云端中继错误：${this.lastError}`, this.ctx());
    this.dropSocket(1000, 'client error');
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    const delay = BACKOFF_SEC[Math.min(this.attempts, BACKOFF_SEC.length - 1)] * 1000;
    this.attempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
    this.reconnectTimer.unref();
  }
}
