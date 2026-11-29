import { reactive } from 'vue';
import { api, ApiError } from '@/api/client';

interface SessionState {
  ready: boolean;
  authenticated: boolean;
  authEnabled: boolean;
  user: string;
  hint: boolean;
  offline: boolean;
  version: string;
  error: string;
}

const state = reactive<SessionState>({
  ready: false,
  authenticated: false,
  authEnabled: false,
  user: '',
  hint: false,
  offline: false,
  version: '',
  error: '',
});

async function refresh(): Promise<void> {
  try {
    const res = await api.panelStatus();
    state.authenticated = res.authenticated;
    state.authEnabled = res.auth_enabled;
    state.user = res.user;
    state.hint = res.hint;
    state.offline = res.offline;
    state.version = res.version;
    state.error = '';
  } catch (error) {
    state.authenticated = false;
    state.error = error instanceof ApiError ? error.message : '无法连接服务';
  } finally {
    state.ready = true;
  }
}

async function login(user: string, password: string): Promise<void> {
  await api.panelLogin(user, password);
  await refresh();
  if (!state.authenticated) throw new Error('登录状态未生效，请重试');
}

async function logout(): Promise<void> {
  try {
    await api.panelLogout();
  } finally {
    state.authenticated = false;
    state.user = '';
  }
}

export function useSession() {
  return { state, refresh, login, logout };
}
