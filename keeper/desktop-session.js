#!/usr/bin/env node
/**
 * 天翼云云电脑 Web 客户端会话保活。
 *
 * 背景：天翼云对公版/OpenClaw 云电脑按“是否还有客户端连着桌面”判定活跃，
 * 断开连接 1 小时后休眠、24 小时后关机。旧版本只调用 instance/connect 换票、
 * 从不真正打开桌面，所以票一直在换、云电脑照样休眠。
 *
 * 本进程用真实浏览器（Chromium）打开 TeleAgent 下发的 fullview 一次性链接，
 * 建立 CLINK WebSocket（MAIN/DISPLAY/INPUTS/...），周期性轻量输入事件，
 * 保持“有客户端连着”的状态；到期后重新取票再连。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const BASE = (process.env.TA_BASE || 'http://teleagent-pdc:8590').replace(/\/+$/, '');
const USER = process.env.TA_PANEL_USER || '';
const PASS = process.env.TA_PANEL_PASSWORD || '';
const HOLD_SEC = Number(process.env.HOLD_SEC || 2700);
const GAP_SEC = Number(process.env.GAP_SEC || 30);
const MAX_CONCURRENCY = Math.max(1, Number(process.env.MAX_CONCURRENCY || 4));
const RETRY_SEC = Number(process.env.RETRY_SEC || 120);
const THUMB_SEC = Math.max(0, Number(process.env.THUMBNAIL_SEC ?? 60));
const THUMB_QUALITY = Math.min(90, Math.max(20, Number(process.env.THUMBNAIL_QUALITY || 55)));
const THUMB_MAX_BYTES = 512 * 1024;
const LOG_DIR = process.env.LOG_DIR || '/var/log/keeper';
const ONLY = (process.env.ONLY_ACCOUNTS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

fs.mkdirSync(LOG_DIR, { recursive: true });

/** 按本地日期分文件（容器 TZ=Asia/Shanghai），跨天自动切换。 */
function logFile() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return path.join(LOG_DIR, `session-${stamp}.jsonl`);
}

function log(level, msg, extra) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...(extra || {}) });
  console.log(line);
  try {
    fs.appendFileSync(logFile(), line + '\n');
  } catch {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cookie = '';

async function panelLogin() {
  if (!USER) return;
  const res = await fetch(`${BASE}/api/panel/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: USER, password: PASS }),
  });
  if (!res.ok) throw new Error(`面板登录失败：HTTP ${res.status}`);
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  cookie = cookies.map((c) => c.split(';')[0]).join('; ');
  log('info', '面板登录成功');
}

async function api(pathname, method = 'GET', body, retried = false) {
  const headers = cookie ? { cookie } : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    if (res.status !== 401) throw new Error(`响应不是 JSON：${text.slice(0, 120)}`);
  }
  if (res.status === 401) {
    // 平台会话失效应交给调用方退避重试；仅面板鉴权失败时重登一次，避免登录风暴
    if (!retried && json?.code !== 'platform_error') {
      await panelLogin();
      return api(pathname, method, body, true);
    }
    throw new Error(json?.error || 'HTTP 401');
  }
  if (!res.ok || json.ok === false) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

async function listTargets() {
  const body = await api('/api/accounts');
  const accounts = Array.isArray(body.accounts) ? body.accounts : [];
  return accounts
    .filter((a) => a && a.keepalive && a.keepalive.enabled && a.auth && a.auth.ok)
    .filter((a) => (ONLY.length ? ONLY.includes(a.name) || ONLY.includes(a.id) : true))
    .map((a) => ({ id: a.id, name: a.name }));
}

async function mintUrl(id) {
  const body = await api(`/api/accounts/${encodeURIComponent(id)}/desktop/open`, 'POST');
  if (!body.url) throw new Error('平台未返回桌面链接');
  return body.url;
}

/** 面板当前仍希望该账号保持桌面连接（保活总开关或账号启用被关掉时返回 false）。 */
async function isActive(account) {
  try {
    const targets = await listTargets();
    return targets.some((item) => item.id === account.id);
  } catch {
    return true;
  }
}

async function uploadThumbnail(page, account) {
  if (!THUMB_SEC) return;
  try {
    const shot = await page.screenshot({ type: 'jpeg', quality: THUMB_QUALITY });
    if (!shot.length || shot.length > THUMB_MAX_BYTES) {
      log('warn', '缩略图过大或为空，跳过上传', { account: account.name, bytes: shot.length });
      return;
    }
    await api(`/api/accounts/${encodeURIComponent(account.id)}/desktop/thumbnail`, 'POST', {
      image: shot.toString('base64'),
    });
  } catch (error) {
    log('warn', '缩略图上传失败', { account: account.name, error: String(error.message || error).slice(0, 160) });
  }
}

async function runSession(browser, account) {
  const url = await mintUrl(account.id);
  const context = await browser.newContext({
    viewport: { width: 1024, height: 640 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const page = await context.newPage();
  let clink = 0;
  let mainClosed = false;
  page.on('websocket', (ws) => {
    if (ws.url().includes('clinkProxy')) {
      clink += 1;
      const isMain = ws.url().endsWith('/MAIN');
      log('info', 'CLINK 已连接', {
        account: account.name,
        channel: ws.url().split('/').pop(),
        url: ws.url().replace(/\/\d+\//, '/<id>/'),
      });
      ws.on('close', () => {
        if (isMain) mainClosed = true;
      });
    }
  });
  page.on('crash', () => log('warn', '页面崩溃', { account: account.name }));
  page.on('pageerror', (e) => log('warn', '页面异常', { account: account.name, error: String(e.message || e).slice(0, 200) }));

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90_000 });
  } catch (error) {
    log('warn', '打开桌面链接失败', { account: account.name, error: String(error.message || error) });
    await context.close().catch(() => {});
    throw error;
  }

  const started = Date.now();
  const thumbEveryTicks = THUMB_SEC ? Math.max(1, Math.round(THUMB_SEC / 15)) : 0;
  let lastActiveCheck = Date.now();
  log('info', '会话已打开', { account: account.name, hold_sec: HOLD_SEC, thumbnail_sec: THUMB_SEC });
  let tick = 0;
  while (Date.now() - started < HOLD_SEC * 1000) {
    await sleep(15_000);
    if (page.isClosed()) {
      log('warn', '页面已关闭，提前结束', { account: account.name });
      break;
    }
    if (mainClosed) {
      log('warn', 'CLINK MAIN 已断开，重新连接', { account: account.name });
      break;
    }
    tick += 1;
    if (tick === 4 && clink === 0) {
      log('warn', '60 秒内未建立 CLINK，链接可能已失效，重新取票', { account: account.name });
      break;
    }
    if (tick % 40 === 0) {
      log('info', '会话保持中', {
        account: account.name,
        minutes: Math.round((Date.now() - started) / 60000),
        clink_connections: clink,
      });
    }
    if (Date.now() - lastActiveCheck >= 60_000) {
      lastActiveCheck = Date.now();
      if (!(await isActive(account))) {
        log('info', '账号已停用保活，结束桌面会话', { account: account.name });
        break;
      }
    }
    if (thumbEveryTicks && tick % thumbEveryTicks === 0) {
      await uploadThumbnail(page, account);
    }
    try {
      // 轻量输入事件，避免云桌面被判定为无人操作而锁屏休眠
      const x = 200 + ((tick * 37) % 400);
      const y = 200 + ((tick * 53) % 300);
      await page.mouse.move(x, y);
      await page.evaluate(() => {
        window.dispatchEvent(new Event('focus'));
      });
    } catch {}
  }

  await context.close().catch(() => {});
  const mins = Math.round((Date.now() - started) / 60000);
  log('info', '会话结束', { account: account.name, minutes: mins, clink_connections: clink });
  return clink;
}

async function loopAccount(browser, account) {
  for (;;) {
    if (!(await isActive(account))) {
      log('info', '账号已停用保活，退出会话循环', { account: account.name });
      return;
    }
    try {
      await runSession(browser, account);
      await sleep(GAP_SEC * 1000);
    } catch (error) {
      log('error', '会话失败，稍后重试', { account: account.name, error: String(error.message || error) });
      await sleep(RETRY_SEC * 1000);
    }
  }
}

async function main() {
  log('info', '桌面会话保活启动', {
    base: BASE,
    hold_sec: HOLD_SEC,
    gap_sec: GAP_SEC,
    concurrency: MAX_CONCURRENCY,
    thumbnail_sec: THUMB_SEC,
  });
  await panelLogin();
  let browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-CN', '--disable-gpu'],
  });

  const running = new Map();
  for (;;) {
    let targets = [];
    try {
      targets = await listTargets();
    } catch (error) {
      log('error', '读取账号失败', { error: String(error.message || error) });
      await sleep(30_000);
      continue;
    }

    for (const account of targets) {
      if (running.has(account.id) || running.size >= MAX_CONCURRENCY) continue;
      running.set(account.id, true);
      void loopAccount(browser, account).finally(() => running.delete(account.id));
    }

    if (!browser.isConnected()) {
      log('warn', '浏览器已退出，重新启动');
      browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-CN', '--disable-gpu'] });
    }
    await sleep(60_000);
  }
}

process.on('SIGTERM', () => {
  log('info', '收到 SIGTERM，退出');
  process.exit(0);
});

main().catch((error) => {
  log('error', '启动失败', { error: String(error.stack || error) });
  process.exit(1);
});
