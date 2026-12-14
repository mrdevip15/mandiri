export class ApiError extends Error {
  constructor(public status: number, public data: { error?: string; issues?: unknown[] }) {
    super(data.error ?? 'Permintaan gagal.');
  }
}

export async function api<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const upload = body instanceof FormData;
  const response = await fetch('/api' + url, {
    method,
    headers: body !== undefined && !upload ? { 'Content-Type': 'application/json' } : undefined,
    body: upload ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new ApiError(response.status, await response.json().catch(() => ({})));
  return response.json() as Promise<T>;
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Terjadi kesalahan. Coba lagi.';
}
