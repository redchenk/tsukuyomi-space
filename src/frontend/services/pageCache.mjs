// Short-lived route data only. The caller partitions keys by account, filters
// and language. A pending promise owns its slot until invalidation or settlement.
export function createPageCache({ ttl = 30_000, capacity = 12 } = {}) {
  const pages = new Map();
  const pending = new Map();

  function clear() {
    pages.clear();
    // A late response can still satisfy its original caller, but it cannot
    // write through to the new cache or remove a newer in-flight request.
    pending.clear();
  }

  async function read(key, load, { force = false } = {}) {
    const cached = pages.get(key);
    if (!force && cached && cached.expires > Date.now()) return cached.value;
    if (pending.has(key)) return pending.get(key);

    const request = load().then(value => {
      if (pending.get(key) === request) {
        pages.delete(key);
        pages.set(key, { value, expires: Date.now() + ttl });
        if (pages.size > capacity) pages.delete(pages.keys().next().value);
      }
      return value;
    }).finally(() => {
      if (pending.get(key) === request) pending.delete(key);
    });
    pending.set(key, request);
    return request;
  }

  return { clear, read };
}
