import { staticDownload, staticFallback } from '@/lib/staticApi';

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

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');

function resolveApiUrl(path: string): string {
  if (!API_BASE || !path.startsWith('/api/') || path.startsWith('//')) return path;
  return `${API_BASE}${path}`;
}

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

async function tryStatic<T>(path: string, method: string): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    const payload = await staticFallback(path, method);
    if (!payload) return { ok: false };
    return { ok: true, value: (payload.type === 'json' ? payload.data : payload.text) as T };
  } catch (error) {
    if (error instanceof Error && error.message) {
      throw new ApiError(error.message, 400, 'invalid_query');
    }
    return { ok: false };
  }
}

function isHtmlResponse(contentType: string, body: unknown): boolean {
  if (contentType.includes('text/html')) return true;
  return typeof body === 'string' && /^\s*<(?:!doctype|html)/i.test(body);
}

function unavailableError(method: string, status: number): ApiError {
  if (method !== 'GET') {
    return new ApiError(
      'This action requires the live SentinelX API, which is not connected on this deployment. The workspace is showing read-only snapshot data.',
      status,
      'static_read_only'
    );
  }
  return new ApiError(
    'This view is not included in the static snapshot. Connect the SentinelX API to load it live.',
    status,
    'api_unavailable'
  );
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || 'GET').toUpperCase();
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(resolveApiUrl(path), { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    const fallback = await tryStatic<T>(path, method);
    if (fallback.ok) return fallback.value;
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

  if (isHtmlResponse(contentType, body)) {
    const fallback = await tryStatic<T>(path, method);
    if (fallback.ok) return fallback.value;
    throw unavailableError(method, response.status);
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

function saveBlob(blob: Blob, filename?: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'download';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function triggerDownload(url: string, filename?: string): Promise<void> {
  if (!url.startsWith('/api/')) {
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
    return;
  }

  try {
    const response = await fetch(resolveApiUrl(url));
    const contentType = response.headers.get('content-type') || '';
    if (response.ok && !contentType.includes('text/html')) {
      saveBlob(await response.blob(), filename);
      return;
    }
  } catch {
    // fall through to the static snapshot
  }

  const fallback = await staticDownload(url);
  if (fallback) {
    saveBlob(fallback, filename);
    return;
  }
  window.alert(
    'This export requires the live SentinelX API, which is not connected on this deployment. The workspace is showing read-only snapshot data.'
  );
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
