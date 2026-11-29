import type { ClaimResult } from '../../../shared/types';

export interface AccountState {
  last_claim_date: string | null;
  last_result: ClaimResult | null;
  last_plan_day: string;
}

export function defaultAccountState(): AccountState {
  return { last_claim_date: null, last_result: null, last_plan_day: '' };
}
