// Thin client for the local server + live updates over Server-Sent Events.

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  state: () => call('GET', '/api/state'),
  replan: () => call('POST', '/api/replan'),
  session: (id, patch) => call('POST', `/api/sessions/${id}`, patch),
  pause: (until) => call('POST', '/api/pause', until ? { until } : {}),
  settings: (patch) => call('PUT', '/api/settings', patch),
  subject: (key, patch) => call('PUT', `/api/subjects/${encodeURIComponent(key)}`, patch),
  addExam: (exam) => call('POST', '/api/exams', exam),
  deleteExam: (id) => call('DELETE', `/api/exams/${id}`),
  addBusy: (b) => call('POST', '/api/busy', b),
  deleteBusy: (id) => call('DELETE', `/api/busy/${id}`),
  check: (unitId, line, text, checked) => call('POST', '/api/units/check', { unitId, line, text, checked }),
  rescan: () => call('POST', '/api/vault/rescan'),
  ignoreEvent: (id, ignored) => call('POST', '/api/events/ignore', { id, ignored }),
  move: (id, start, end) => call('POST', `/api/sessions/${id}/move`, { start, end }),
  focus: (action, sessionId) => call('POST', '/api/focus', { action, sessionId }),
  examSuggestion: (id, accept) => call('POST', '/api/exams/suggestions', { id, accept }),
  refreshTimetable: () => call('POST', '/api/timetable/refresh'),
  upload: (text) => call('POST', '/api/timetable/upload', { text }),
  removeUpload: () => call('DELETE', '/api/timetable/upload'),
  checkVault: (path, folder) => call('GET', `/api/vault/check?path=${encodeURIComponent(path)}&folder=${encodeURIComponent(folder || '')}`),
};

export function live(onChange) {
  if (window.cadence?.desktop) {
    window.cadence.onChange(() => onChange());
    return;
  }
  let last = null;
  const connect = () => {
    const es = new EventSource('/api/events');
    es.onmessage = (e) => {
      const { rev } = JSON.parse(e.data);
      if (rev !== last) { last = rev; onChange(); }
    };
    es.onerror = () => { es.close(); setTimeout(connect, 3000); };
  };
  connect();
}
