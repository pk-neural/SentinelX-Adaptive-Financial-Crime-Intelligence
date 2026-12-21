export class ApiError extends Error {
  status: number;
  code?: string;
  payload?: unknown;

  constructor(message: string, status: number, code?: string, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

type QueryValue = string | number | boolean | null | undefined;

export function buildQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === null || value === undefined || value === '') return;
    search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : '';
}

function extractError(body: unknown, fallback: string): { message: string; code?: string } {
  if (typeof body === 'string' && body.trim()) return { message: body };
  if (body && typeof body === 'object') {
    const obj = body as Record<string, unknown>;
    const detail = obj.detail;
    if (typeof detail === 'string') return { message: detail };
    if (detail && typeof detail === 'object') {
      const d = detail as Record<string, unknown>;
      return {
        message: typeof d.message === 'string' ? d.message : fallback,
        code: typeof d.code === 'string' ? d.code : undefined,
      };
    }
    if (typeof obj.message === 'string') return { message: obj.message };
  }
  return { message: fallback };
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(
      'Could not reach the SentinelX API. Confirm the backend is running and try again.',
      0,
      'network_error'
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  let body: unknown = null;
  try {
    body = isJson ? await response.json() : await response.text();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const { message, code } = extractError(body, `Request failed with status ${response.status}.`);
    throw new ApiError(message, response.status, code, body);
  }
  return body as T;
}

export async function apiSend<T>(path: string, method: 'POST' | 'PUT' | 'PATCH', payload: unknown): Promise<T> {
  return apiFetch<T>(path, { method, body: JSON.stringify(payload) });
}

export function triggerDownload(url: string, filename?: string): void {
  const anchor = document.createElement('a');
  anchor.href = url;
  if (filename) {
    anchor.download = filename;
  } else {
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  }
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
