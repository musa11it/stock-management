/**
 * The company a SUPER_ADMIN is currently working in (company users always work in their own,
 * so this stays empty for them). Sent to the API as X-Company-Id on every request.
 */
const KEY = 'rsm_company_id';
const listeners = new Set<() => void>();

export const companySelection = {
  get: (): string | null => localStorage.getItem(KEY),
  set: (companyId: string | null) => {
    if (companyId) localStorage.setItem(KEY, companyId);
    else localStorage.removeItem(KEY);
    listeners.forEach((fn) => fn());
  },
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};
