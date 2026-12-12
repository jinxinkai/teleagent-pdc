import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { URL } from 'node:url';
import zlib from 'node:zlib';
import type { Logger } from '../logger';
import { accountPaths, dataPaths } from '../store/paths';
import { writeTextAtomic } from '../store/atomic';
import {
  AUTH_ENTRY,
  AUTH_ORIGIN,
  FALLBACK_CLIENT_ID,
  FALLBACK_REDIRECT_URI,
  MASTER_AUTH_ORIGIN,
  TELEAI_API,
  API_BASE_DEFAULT,
} from '../../../shared/constants';
import {
  UA,
  computeRetryDelayMs,
  getNetworkSettings,
  getNetworkErrorCode,
  httpAgent,
  httpsAgent,
  isRetryableNetworkError,
  RequestTimeoutError,
} from './http';

const REFERER = `${MASTER_AUTH_ORIGIN}/master-auth`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface LoginOptions {
  accountId: string;
  accountName: string;
  log: Logger;
  tokenFile?: string;
}

export interface LoginResult {
  operationToken: string;
  expiresAt: number | null;
  refreshToken: string;
  via: string;
}

export interface AuthParams {
  clientId: string;
  redirectUri: string;
  discovered: boolean;
}

interface RsaKey {
  publicKey: string;
  keyId: string;
}

interface LoginResponse {
  status: number;
  headers: Headers;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
}

export class LoginError extends Error {
  readonly code?: string | number;
  constructor(message: string, code?: string | number) {
    super(message);
    this.name = 'LoginError';
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function normalizeExpires(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

/** 从登录响应/会话响应里提取 operationToken（优先 operationToken，避免误用 refresh token）。 */
export function extractToken(value: unknown, depth = 0): string | null {
  if (depth > 5 || value == null) return null;
  if (typeof value === 'string') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractToken(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  const keys = ['operationToken', 'operation_token', 'oper_token', 'operToken', 'token', 'jwt'];
  for (const key of keys) {
    const v = value[key];
    if (typeof v === 'string' && v.split('.').length === 3 && v.length > 40) return v;
  }
  for (const v of Object.values(value)) {
    if (isRecord(v) || Array.isArray(v)) {
      const found = extractToken(v, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

export function extractCode(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    const code = url.searchParams.get('code');
    if (code) return code;
  } catch {
    /* not a url */
  }
  const m = /[?&#]code=([^&#\s]+)/.exec(value);
  return m ? decodeURIComponent(m[1]!) : null;
}

export class Login {
  private readonly log: Logger;
  private authParams: AuthParams | null = null;
  private authParamsAt = 0;
  private tokenFile: string;

  constructor(private readonly options: LoginOptions) {
    this.log = options.log;
    this.tokenFile = options.tokenFile || '';
  }

  setTokenFile(file: string | undefined): void {
    this.tokenFile = file || '';
  }

  jwtPath(): string {
    return this.tokenFile || accountPaths.jwt(this.options.accountId);
  }

  // ---------- 本地密码加密（AES-256-GCM，按账号 HKDF 派生） ----------
  private loadSecret(): Buffer {
    const file = dataPaths.secretFile;
    const read = (): Buffer => {
      const key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
      if (key.length !== 32) throw new Error('密钥长度不正确');
      return key;
    };
    try {
      return read();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const key = crypto.randomBytes(32);
    try {
      const fd = fs.openSync(file, 'wx', 0o600);
      try {
        fs.writeFileSync(fd, key.toString('hex'), 'utf8');
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      return key;
    } catch (error) {
      // 另一个账号同时首次加密时可能已经创建，读取它而不是覆盖。
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return read();
      throw error;
    }
  }

  private deriveAccountKey(): Buffer {
    const master = this.loadSecret();
    const derived = crypto.hkdfSync(
      'sha256',
      master,
      Buffer.from(this.options.accountId, 'utf8'),
      Buffer.from('ta-password-v1', 'utf8'),
      32,
    );
    return Buffer.from(derived);
  }

  encryptPassword(plain: string): string {
    if (!plain) return '';
    const key = this.deriveAccountKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(this.options.accountId, 'utf8'));
    const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return ['v2', iv.toString('base64'), ct.toString('base64'), cipher.getAuthTag().toString('base64')].join(':');
  }

  decryptPassword(blob: string): string {
    if (!blob) return '';
    const [ver, ivB64, ctB64, tagB64] = String(blob).split(':');
    if (ver !== 'v2' || !ivB64 || !ctB64 || !tagB64) throw new LoginError('已保存密码格式不受支持，请重新登录');
    const key = this.deriveAccountKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAAD(Buffer.from(this.options.accountId, 'utf8'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
  }

  // ---------- HTTP ----------
  private toHeaders(rawHeaders: http.IncomingHttpHeaders): Headers {
    const normalized = new Headers();
    for (const [headerName, headerValue] of Object.entries(rawHeaders)) {
      if (headerValue === undefined) continue;
      if (Array.isArray(headerValue)) {
        for (const item of headerValue) normalized.append(headerName, item);
      } else {
        normalized.set(headerName, headerValue);
      }
    }
    return normalized;
  }

  private requestOnce(
    targetUrl: string,
    method: string,
    headers: Record<string, string>,
    payload: string | null,
    timeoutMs: number,
  ): Promise<LoginResponse> {
    const parsedUrl = new URL(targetUrl);
    const isHttp = parsedUrl.protocol === 'http:';
    const transport = isHttp ? http : https;
    const requestHeaders: Record<string, string> = { ...headers };
    if (payload !== null) {
      requestHeaders['Content-Length'] = String(Buffer.byteLength(payload));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const finishResolve = (response: LoginResponse): void => {
        if (settled) return;
        settled = true;
        clearTimeout(totalTimer);
        resolve(response);
      };
      const finishReject = (error: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(totalTimer);
        reject(error);
      };
      const req = transport.request(
        {
          hostname: parsedUrl.hostname,
          port: parsedUrl.port || (isHttp ? 80 : 443),
          path: parsedUrl.pathname + parsedUrl.search,
          method,
          headers: requestHeaders,
          agent: isHttp ? httpAgent : httpsAgent,
          timeout: timeoutMs,
        },
        (res) => {
          let bodyText = '';
          res.setEncoding('utf8');
          res.on('data', (chunk: string) => {
            bodyText += chunk;
            if (bodyText.length > 4_000_000) {
              req.destroy(new Error('响应过大'));
            }
          });
          res.on('end', () => {
            finishResolve({
              status: res.statusCode || 0,
              headers: this.toHeaders(res.headers),
              text: async () => bodyText,
              json: async () => JSON.parse(bodyText) as unknown,
            });
          });
          res.on('error', (error) => finishReject(error));
        },
      );
      const totalTimer = setTimeout(() => {
        req.destroy(new RequestTimeoutError(timeoutMs, parsedUrl.host));
      }, timeoutMs);
      totalTimer.unref();
      req.on('timeout', () => req.destroy(new RequestTimeoutError(timeoutMs, parsedUrl.host)));
      req.on('error', (error) => finishReject(error));
      if (payload !== null) req.write(payload);
      req.end();
    });
  }

  private async requestWithRetry(
    targetUrl: string,
    method: string,
    headers: Record<string, string>,
    payload: string | null,
  ): Promise<LoginResponse> {
    const network = getNetworkSettings();
    const timeoutMs = network.timeoutSec * 1000;
    const maxRetries = network.retries;
    const host = new URL(targetUrl).host;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.requestOnce(targetUrl, method, headers, payload, timeoutMs);
      } catch (error) {
        if (attempt < maxRetries && isRetryableNetworkError(error)) {
          const delayMs = computeRetryDelayMs(attempt + 1, network.retryDelayMs);
          const reason = getNetworkErrorCode(error) || (error instanceof Error ? error.message : String(error));
          this.log.warn(
            'Login',
            `请求 ${host} 失败（${reason}），${delayMs}ms 后重试（${attempt + 1}/${maxRetries}）`,
            { accountId: this.options.accountId, accountName: this.options.accountName },
          );
          await sleep(delayMs);
          continue;
        }
        if (error instanceof RequestTimeoutError) {
          throw new LoginError(error.message, error.code);
        }
        if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
          const sec = Math.max(1, Math.round(timeoutMs / 1000));
          throw new LoginError(`请求超时（${sec}s）：${host}，部署机到该域名网络不通或过慢，可在「全局设置 → 网络与重试」中调大超时与重试`);
        }
        const code = getNetworkErrorCode(error);
        if (code) throw new LoginError(`网络错误 ${code}: ${host}`, code);
        throw error;
      }
    }
    throw new LoginError(`网络请求失败: ${host}`);
  }

  private async req(
    url: string,
    options: { method?: string; body?: unknown; headers?: Record<string, string>; redirect?: 'follow' | 'error' | 'manual'; cookie?: string } = {},
  ): Promise<LoginResponse> {
    const baseHeaders: Record<string, string> = {
      'User-Agent': UA,
      Accept: 'application/json, text/plain, */*',
      Origin: MASTER_AUTH_ORIGIN,
      Referer: REFERER,
      ...(options.headers || {}),
    };
    if (options.body !== undefined) baseHeaders['Content-Type'] = 'application/json';
    if (options.cookie) baseHeaders.Cookie = options.cookie;

    const redirectMode = options.redirect || 'follow';
    let currentUrl = url;
    let currentMethod = options.method || 'POST';
    let currentPayload = options.body === undefined ? null : JSON.stringify(options.body);

    for (let hop = 0; hop < 10; hop++) {
      const response = await this.requestWithRetry(currentUrl, currentMethod, baseHeaders, currentPayload);
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        if (redirectMode === 'manual') return response;
        if (redirectMode === 'error') throw new LoginError(`拒绝重定向（HTTP ${response.status}）`);
        currentUrl = new URL(location, currentUrl).toString();
        if (response.status === 303 || ((response.status === 301 || response.status === 302) && currentMethod === 'POST')) {
          currentMethod = 'GET';
          currentPayload = null;
          delete baseHeaders['Content-Type'];
        }
        continue;
      }
      return response;
    }
    throw new LoginError(`重定向次数过多：${new URL(currentUrl).host}`);
  }

  private async postJson(pathname: string, body: unknown): Promise<Record<string, unknown>> {
    const res = await this.req(TELEAI_API + pathname, { body });
    const text = await res.text();
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new LoginError(`${pathname} 响应非 JSON（HTTP ${res.status}）`);
    }
  }

  private async getRsaPublicKey(): Promise<RsaKey> {
    const res = await this.req(`${TELEAI_API}/upms/public/auth/getRsaPublicKey`, { method: 'GET' });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!json || String(json.code) !== '10980001') {
      throw new LoginError(`获取公钥失败: ${String(json?.message || res.status)}`);
    }
    const data = json.data as Record<string, unknown> | undefined;
    const publicKey = String(data?.publicKey || '');
    const keyId = String(data?.keyId || '');
    if (!publicKey || !keyId) throw new LoginError('公钥响应缺少 publicKey/keyId');
    return { publicKey, keyId };
  }

  // ---------- 极简 PNG 解码（8bit 非隔行 RGB/RGBA） ----------
  private decodePng(buf: Buffer): { width: number; height: number; ch: number; data: Buffer } {
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('不是 PNG');
    let off = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    const idat: Buffer[] = [];
    while (off < buf.length) {
      const len = buf.readUInt32BE(off);
      const type = buf.toString('ascii', off + 4, off + 8);
      const data = buf.subarray(off + 8, off + 8 + len);
      if (type === 'IHDR') {
        width = data.readUInt32BE(0);
        height = data.readUInt32BE(4);
        bitDepth = data[8]!;
        colorType = data[9]!;
        if (data[12] !== 0) throw new Error('不支持隔行 PNG');
      } else if (type === 'IDAT') {
        idat.push(data);
      } else if (type === 'IEND') {
        break;
      }
      off += 12 + len;
    }
    if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error('不支持的 PNG 格式');
    const ch = colorType === 6 ? 4 : 3;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * ch;
    const out = Buffer.alloc(height * stride);
    let pos = 0;
    for (let y = 0; y < height; y++) {
      const filter = raw[pos++]!;
      const line = raw.subarray(pos, pos + stride);
      pos += stride;
      const cur = out.subarray(y * stride, (y + 1) * stride);
      const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
      for (let x = 0; x < stride; x++) {
        const a = x >= ch ? cur[x - ch]! : 0;
        const b = prev[x]!;
        const c = x >= ch ? prev[x - ch]! : 0;
        let v = line[x]!;
        if (filter === 1) v += a;
        else if (filter === 2) v += b;
        else if (filter === 3) v += (a + b) >> 1;
        else if (filter === 4) {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        cur[x] = v & 0xff;
      }
    }
    return { width, height, ch, data: out };
  }

  private solveOffset(origPng: Buffer): number {
    const img = this.decodePng(origPng);
    const { width, height, ch, data } = img;
    const isWhite = (x: number, y: number): boolean => {
      const i = (y * width + x) * ch;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      return Math.min(r, g, b) > 225 && Math.max(r, g, b) - Math.min(r, g, b) < 18;
    };
    const seen = new Uint8Array(width * height);
    let best: { n: number; x: number; y: number } | null = null;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (seen[y * width + x] || !isWhite(x, y)) continue;
        const stack: Array<[number, number]> = [[x, y]];
        seen[y * width + x] = 1;
        let n = 0;
        let minX = x;
        let minY = y;
        while (stack.length) {
          const [cx, cy] = stack.pop()!;
          n++;
          if (cx < minX) minX = cx;
          if (cy < minY) minY = cy;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
              if (seen[ny * width + nx]) continue;
              if (!isWhite(nx, ny)) continue;
              seen[ny * width + nx] = 1;
              stack.push([nx, ny]);
            }
          }
        }
        if (n > 60 && (!best || n > best.n)) best = { n, x: minX, y: minY };
      }
    }
    if (!best) throw new Error('滑块图未识别到缺口');
    return Math.max(0, best.x - 2);
  }

  private aesEcbBase64(key: string, plain: string): string {
    const cipher = crypto.createCipheriv('aes-128-ecb', Buffer.from(key, 'utf8'), null);
    return Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64');
  }

  private async solveCaptcha(): Promise<{ captchaVerification: string }> {
    for (let i = 0; i < 6; i++) {
      if (i > 0) await sleep(2000);
      const r = await this.postJson('/upms/public/captcha/get', { captchaType: 'blockPuzzle' });
      const data = r.repData as Record<string, unknown> | undefined;
      if (!data || !data.originalImageBase64) throw new LoginError('验证码图获取失败');
      let x: number;
      try {
        x = this.solveOffset(Buffer.from(String(data.originalImageBase64), 'base64'));
      } catch (error) {
        this.log.warn('Login', `滑块图识别失败（第 ${i + 1} 次）：${(error as Error).message}，换一张`, {
          accountId: this.options.accountId,
          accountName: this.options.accountName,
        });
        continue;
      }
      const pointJson = JSON.stringify({ x, y: 5 });
      const secretKey = String(data.secretKey || '');
      const check = await this.postJson('/upms/public/captcha/check', {
        captchaType: 'blockPuzzle',
        pointJson: this.aesEcbBase64(secretKey, pointJson),
        token: data.token,
      });
      if (String(check.repCode) === '0000') {
        this.log.info('Login', `滑块已自动通过（x=${x}，第 ${i + 1} 次）`, {
          accountId: this.options.accountId,
          accountName: this.options.accountName,
        });
        return { captchaVerification: this.aesEcbBase64(secretKey, `${String(data.token)}---${pointJson}`) };
      }
      this.log.warn('Login', `滑块校验未通过（x=${x}），换一张重试（第 ${i + 1} 次）`, {
        accountId: this.options.accountId,
        accountName: this.options.accountName,
      });
    }
    throw new LoginError('滑块连续 6 次未通过；可改用 operationToken 粘贴导入');
  }

  // ---------- 动态发现 client_id / redirect_uri ----------
  async discoverAuthParams(): Promise<AuthParams> {
    if (this.authParams && Date.now() - this.authParamsAt < 10 * 60_000) return this.authParams;
    const fallback: AuthParams = {
      clientId: FALLBACK_CLIENT_ID,
      redirectUri: FALLBACK_REDIRECT_URI,
      discovered: false,
    };
    // source=4 是原项目实测参数；source=3 是网页端入口。两者都试一遍，失败再回退。
    for (const source of [4, 3]) {
      let url = `${AUTH_ENTRY}?source=${source}&state=${encodeURIComponent(`${AUTH_ORIGIN}/teleagent`)}`;
      for (let hop = 0; hop < 6 && url; hop++) {
        let res: LoginResponse;
        try {
          res = await this.req(url, { method: 'GET', redirect: 'manual', headers: { Accept: 'text/html,application/json,*/*' } });
        } catch {
          break;
        }
        const fromUrl = this.parseAuthParams(url);
        if (fromUrl) {
          this.authParams = fromUrl;
          this.authParamsAt = Date.now();
          return fromUrl;
        }
        const loc = res.headers.get('location');
        if (!loc) break;
        url = new URL(loc, url).toString();
        const parsed = this.parseAuthParams(url);
        if (parsed) {
          this.authParams = parsed;
          this.authParamsAt = Date.now();
          return parsed;
        }
      }
    }
    this.authParams = fallback;
    this.authParamsAt = Date.now();
    return fallback;
  }

  private parseAuthParams(url: string): AuthParams | null {
    try {
      const u = new URL(url);
      const clientId = u.searchParams.get('client_id');
      const redirectUri = u.searchParams.get('redirect_uri');
      if (clientId && redirectUri) {
        return { clientId, redirectUri, discovered: true };
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  // ---------- 账号密码登录 ----------
  async loginByPassword(account: string, password: string): Promise<LoginResult> {
    if (!account || !password) throw new LoginError('账号或密码为空');
    const loginName = String(account).trim().toLowerCase();
    const authParams = await this.discoverAuthParams();
    const key = await this.getRsaPublicKey();
    const captcha = await this.solveCaptcha();

    const aesKey = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const timestamp = Date.now();
    const requestId = crypto.randomUUID();
    const aad = `loginName=${loginName}&keyId=${key.keyId}&timestamp=${timestamp}&requestId=${requestId}&clientId=${authParams.clientId}`;

    const gcm = crypto.createCipheriv('aes-128-gcm', aesKey, iv);
    gcm.setAAD(Buffer.from(aad, 'utf8'));
    const ct = Buffer.concat([gcm.update(password, 'utf8'), gcm.final()]);
    const tag = gcm.getAuthTag();

    const pub = crypto.createPublicKey({ key: Buffer.from(key.publicKey, 'base64'), format: 'der', type: 'spki' });
    const encryptedKeyIv = crypto.publicEncrypt(
      { key: pub, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
      Buffer.concat([aesKey, iv]),
    );

    const body = {
      loginName,
      keyId: key.keyId,
      timestamp,
      requestId,
      redirectUri: authParams.redirectUri,
      clientId: authParams.clientId,
      encryptedKeyIv: encryptedKeyIv.toString('base64'),
      ciphertext: ct.toString('base64'),
      tag: tag.toString('base64'),
      invitationCode: '',
      captchaCheckResult: captcha,
      publicKey: key.publicKey,
    };

    const res = await this.req(`${TELEAI_API}/upms/public/auth/accountNameLogin`, {
      method: 'POST',
      body,
      headers: { Origin: MASTER_AUTH_ORIGIN, Referer: REFERER },
    });
    const login = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!login || String(login.code) !== '10980001') {
      const msg = String(login?.message || '登录失败');
      throw new LoginError(login?.code ? `${msg}（code=${String(login.code)}）` : msg, login?.code as string | undefined);
    }
    const data = (login.data || {}) as Record<string, unknown>;
    this.log.info('Login', `密码校验通过，账号 ${this.mask(loginName)}`, {
      accountId: this.options.accountId,
      accountName: this.options.accountName,
    });

    const direct = extractToken(data) || extractToken(login);
    if (direct) return this.finish(direct, data, 'login-response');

    const redirectUri = typeof data.redirectUri === 'string' ? data.redirectUri : authParams.redirectUri;
    const code = extractCode(redirectUri) || (typeof data.code === 'string' ? data.code : null);
    if (code) {
      try {
        return this.finish(await this.exchangeCode(code), data, 'code-exchange');
      } catch (error) {
        // 平台对 code 交换有额外校验（如会话 Cookie），失败时回落到原项目验证过的回跳取 Cookie。
        this.log.warn('Login', `code 交换失败，改用回跳取 operationToken：${(error as Error).message}`, {
          accountId: this.options.accountId,
          accountName: this.options.accountName,
        });
      }
    }

    const fromRedirect = await this.followRedirectForToken(redirectUri);
    return this.finish(fromRedirect, data, 'redirect-cookie');
  }

  private finish(token: string, data: Record<string, unknown>, via: string): LoginResult {
    const jwt = this.validateJwt(token);
    const expiresAt = jwt.exp ? jwt.exp * 1000 : normalizeExpires(data.expiresAt);
    return {
      operationToken: token,
      expiresAt: expiresAt && expiresAt > 1e12 ? expiresAt : expiresAt ? expiresAt * 1000 : null,
      refreshToken: String(data.refreshToken || ''),
      via,
    };
  }

  async exchangeCode(code: string): Promise<string> {
    const url = `${API_BASE_DEFAULT}/api/v1/auth/session?code=${encodeURIComponent(code)}`;
    const res = await this.req(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'application/json, text/plain, */*',
        Origin: AUTH_ORIGIN,
        Referer: `${AUTH_ORIGIN}/teleagent`,
        'X-Client-Platform': 'web',
      },
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* html */
    }
    const token = extractToken(json);
    if (token) {
      this.log.info('Login', '已通过 code 换取 operationToken', {
        accountId: this.options.accountId,
        accountName: this.options.accountName,
      });
      return token;
    }
    // 兜底：从 HTML/文本里直接抓 JWT
    const m = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.exec(text);
    if (m) return m[0]!;
    throw new LoginError(`code 换取 operationToken 失败（HTTP ${res.status}）`);
  }

  private async followRedirectForToken(startUrl: string): Promise<string> {
    let current = startUrl;
    const jar: Record<string, string> = {};
    for (let hop = 0; hop < 10 && current; hop++) {
      const res = await this.req(current, {
        method: 'GET',
        redirect: 'manual',
        headers: { Accept: 'text/html,application/json,*/*' },
        cookie: Object.entries(jar)
          .map(([k, v]) => `${k}=${v}`)
          .join('; '),
      });
      for (const [k, v] of Object.entries(this.parseSetCookie(res.headers))) jar[k] = v;
      if (jar.operationToken) {
        this.log.info('Login', `回跳已获得 operationToken（${hop + 1} 跳）`, {
          accountId: this.options.accountId,
          accountName: this.options.accountName,
        });
        return jar.operationToken;
      }
      const code = extractCode(current);
      if (code && current.includes('teleagent-login')) {
        return this.exchangeCode(code);
      }
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        current = new URL(loc, current).toString();
        continue;
      }
      const text = await res.text();
      const token = extractToken(text ? this.tryJson(text) : null);
      if (token) return token;
      const jwtMatch = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.exec(text);
      if (jwtMatch) return jwtMatch[0]!;
      const htmlMatch =
        /window\.location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/.exec(text) ||
        /location\.replace\(\s*['"]([^'"]+)['"]\s*\)/.exec(text);
      if (htmlMatch) {
        current = new URL(htmlMatch[1]!, current).toString();
        continue;
      }
      break;
    }
    throw new LoginError('回跳未拿到 operationToken');
  }

  private tryJson(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  private parseSetCookie(headers: Headers): Record<string, string> {
    const anyHeaders = headers as Headers & { getSetCookie?: () => string[] };
    const list = anyHeaders.getSetCookie?.() ?? (headers.get('set-cookie') ? [headers.get('set-cookie')!] : []);
    const jar: Record<string, string> = {};
    for (const cookie of list) {
      const first = cookie.split(';')[0]!;
      const i = first.indexOf('=');
      if (i <= 0) continue;
      const name = first.slice(0, i).trim();
      let value = first.slice(i + 1).trim();
      try {
        value = decodeURIComponent(value);
      } catch {
        /* keep */
      }
      if (name) jar[name] = value;
    }
    return jar;
  }

  validateJwt(token: string): { exp: number | null } {
    const clean = String(token || '').trim().replace(/^Bearer\s+/i, '');
    const parts = clean.split('.');
    if (parts.length !== 3) throw new LoginError('operationToken 不是有效的 JWT');
    const payload = decodeJwtPayload(clean);
    if (!payload) throw new LoginError('operationToken 解析失败');
    const rawExp = payload.exp;
    const exp = typeof rawExp === 'number' ? (rawExp > 1e12 ? Math.floor(rawExp / 1000) : rawExp) : null;
    if (exp && exp * 1000 <= Date.now()) throw new LoginError('operationToken 已过期，请重新登录');
    return { exp };
  }

  async importToken(token: string): Promise<{ expiresAt: number | null }> {
    const clean = String(token || '').trim().replace(/^Bearer\s+/i, '');
    const { exp } = this.validateJwt(clean);
    await writeTextAtomic(this.jwtPath(), clean + '\n');
    return { expiresAt: exp ? exp * 1000 : null };
  }

  private mask(account: string): string {
    if (/^\d{11}$/.test(account)) return `${account.slice(0, 3)}****${account.slice(7)}`;
    return account.length > 4 ? `${account.slice(0, 2)}***${account.slice(-1)}` : account;
  }
}
