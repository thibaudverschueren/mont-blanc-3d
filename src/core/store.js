/**
 * Piepkleine state-store: één object, `set` met een patch, en `watch` om alleen te
 * reageren wanneer een geselecteerd stukje state verandert.
 */
export function createStore(initial) {
  let state = { ...initial };
  const listeners = new Set();

  const store = {
    get: () => state,

    set(patch) {
      const next = typeof patch === 'function' ? patch(state) : patch;
      if (!next) return;
      const prev = state;
      state = { ...state, ...next };
      for (const fn of listeners) fn(state, prev);
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    watch(selector, fn, { immediate = false } = {}) {
      let last = selector(state);
      if (immediate) fn(last, state, undefined);
      return store.subscribe((s) => {
        const value = selector(s);
        if (Object.is(value, last)) return;
        const prevValue = last;
        last = value;
        fn(value, s, prevValue);
      });
    },
  };
  return store;
}
