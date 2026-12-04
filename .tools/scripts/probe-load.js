const a = window.__ALPINE__;
const res = performance.getEntriesByType('resource').map((r) => ({ name: r.name.replace(/^.*\/assets\//, 'assets/'), size: r.transferSize || r.encodedBodySize || 0, ms: Math.round(r.duration) }));
res.sort((x, y) => y.size - x.size);
const total = res.reduce((s, r) => s + r.size, 0);
const nav = performance.getEntriesByType('navigation')[0];
return {
  timings: a.loadTimings,
  domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
  loadEvent: Math.round(nav.loadEventEnd),
  requests: res.length,
  totalMB: +(total / 1048576).toFixed(1),
  largest: res.slice(0, 12).map((r) => `${r.name} ${(r.size / 1048576).toFixed(1)}MB ${r.ms}ms`),
};
