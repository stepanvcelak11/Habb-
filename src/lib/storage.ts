// localStorage může chybět (soukromý režim, sandbox) nebo být plné; aplikace pak jen běží bez mezipaměti.
export const store = {
  get<T>(key: string): T | null {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
  },
  set(key: string, value: unknown): boolean {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  },
  del(key: string) { try { localStorage.removeItem(key); } catch { /* nevadí */ } },
};
