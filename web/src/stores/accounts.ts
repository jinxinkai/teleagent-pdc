import { computed, reactive } from 'vue';
import type { AccountSummary } from '@shared/types';
import { api, ApiError } from '@/api/client';

interface AccountsState {
  accounts: AccountSummary[];
  defaultId: string | null;
  loading: boolean;
  loaded: boolean;
  error: string;
}

const state = reactive<AccountsState>({
  accounts: [],
  defaultId: null,
  loading: false,
  loaded: false,
  error: '',
});

let inflight: Promise<void> | null = null;
let reloadQueued = false;

async function load(force = false): Promise<void> {
  if (inflight) {
    // 轮询与操作后的刷新可能重叠；只保留一个请求，并排队补一次最新数据。
    if (force) reloadQueued = true;
    return inflight;
  }
  state.loading = true;
  inflight = (async () => {
    try {
      const res = await api.accounts();
      state.accounts = res.accounts;
      state.defaultId = res.default_account_id;
      state.error = '';
      state.loaded = true;
    } catch (error) {
      state.error = error instanceof ApiError ? error.message : '加载账号失败';
      throw error;
    } finally {
      state.loading = false;
      inflight = null;
      if (reloadQueued) {
        reloadQueued = false;
        void load().catch(() => {});
      }
    }
  })();
  return inflight;
}

function upsert(account: AccountSummary): void {
  const index = state.accounts.findIndex((item) => item.id === account.id);
  if (index >= 0) state.accounts[index] = account;
  else state.accounts.push(account);
  if (account.is_default) state.defaultId = account.id;
}

function remove(id: string): void {
  state.accounts = state.accounts.filter((item) => item.id !== id);
  if (state.defaultId === id) state.defaultId = state.accounts[0]?.id ?? null;
}

const defaultAccount = computed(() => state.accounts.find((item) => item.id === state.defaultId) || state.accounts[0] || null);

export function useAccounts() {
  return { state, load, upsert, remove, defaultAccount };
}
