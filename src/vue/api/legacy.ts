/**
 * Legacy backend adapter for `backend.php`.
 *
 * The Vue client talks to the same legacy dispatch the Dojo client uses, so it
 * must reproduce the real wire contract rather than the external JSON API:
 *
 * - `backend.php` dispatches a handler class (`op`) and a method
 *   (`method`, lowercased). Unknown pairs answer with an `error` object.
 * - CSRF is validated from `$_POST['csrf_token']` only. A query-string token or
 *   the literal string `auto` never validates, so every request is POSTed and
 *   the real per-session token is sent in the body.
 * - Responses are not uniformly `{status, content}`. Most handlers print a
 *   plain JSON object, some print nothing, and errors use `{error: {code}}`.
 */

import { markNetworkFailure, markNetworkSuccess } from '../utils/networkStatus';

export type LegacyParam = string | number | boolean;
export type LegacyParams = Record<string, LegacyParam | LegacyParam[] | undefined>;

/** Thrown when the backend reports a structured error. */
export class LegacyApiError extends Error {
  readonly code: string;
  readonly params: Record<string, unknown>;

  constructor(code: string, params: Record<string, unknown> = {}) {
    const detail = Object.keys(params).length > 0 ? ` ${JSON.stringify(params)}` : '';
    super(`${code}${detail}`);
    this.name = 'LegacyApiError';
    this.code = code;
    this.params = params;
  }
}

/**
 * A request that never answers would hold the poll, the sidebar spinner and the
 * counters forever, so every request gets a deadline. Uploads carry a file, so
 * they get the longer one.
 */
const REQUEST_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

/** Thrown when the request could not be completed as specified. */
export class LegacyProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LegacyProtocolError';
  }
}

/** Thrown for operations that have no legacy `backend.php` equivalent. */
export class LegacyUnsupportedOperation extends Error {
  constructor(operation: string) {
    super(
      `The legacy backend.php does not expose an endpoint for "${operation}". ` +
        'This action requires the external JSON API (see VITE_MIGRATION.md).'
    );
    this.name = 'LegacyUnsupportedOperation';
  }
}

export interface LegacyResponse {
  /** Parsed JSON body, or `null` when the handler printed nothing / non-JSON. */
  body: Record<string, unknown> | null;
  /** Raw response text, kept for handlers that print plain text. */
  raw: string;
}

const CSRF_PLACEHOLDER = 'auto';

/** The declaration the PHP shell embeds the session token in. */
const CSRF_MARKER = '__csrf_token';

/**
 * Locates the session CSRF token.
 *
 * The PHP shell embeds it as `const __csrf_token = "...";`. There is no JSON
 * endpoint that returns it, so the shell is fetched and parsed when the global
 * is not already present. The literal `auto` is never returned: sending it can
 * never pass `validate_csrf()` and would silently mask a missing session.
 */
export async function fetchCsrfToken(shellPath = '/index.php', force = false): Promise<string> {
  const win = window as unknown as Record<string, unknown>;
  const embedded = win.__csrf_token;
  if (!force && typeof embedded === 'string' && embedded !== '' && embedded !== CSRF_PLACEHOLDER) {
    return embedded;
  }

  // The shell is served with an ETag and answers 304 when the client already
  // has a copy. After logging in the previous copy is stale (it embeds an empty
  // token), so the revalidation must be bypassed to get the authenticated body.
  // A forced refresh also gets a cache-busting query so an intermediate cache
  // cannot replay the stale token.
  const url = force ? `${shellPath}?_=${Date.now()}` : shellPath;
  const response = await fetch(url, {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'text/html', 'Cache-Control': 'no-cache' },
  });

  if (!response.ok) {
    throw new LegacyProtocolError(
      `Unable to load ${shellPath} to obtain a CSRF token (HTTP ${response.status}).`
    );
  }

  const shell = await response.text();
  const token = readTokenDeclaration(shell);

  if (token === '' || token === CSRF_PLACEHOLDER) {
    throw new LegacyProtocolError(
      `${shellPath} did not contain a session CSRF token. The session is probably not authenticated.`
    );
  }

  return token;
}

/**
 * Read the value from the shell's `const __csrf_token = "..."` declaration.
 *
 * Scanned rather than matched with a regex: the input is a whole document, and
 * a pattern over it both invites backtracking concerns and obscures that only
 * one exact declaration is being read. Returns '' when it is absent.
 */
export function readTokenDeclaration(shell: string): string {
  const at = shell.indexOf(CSRF_MARKER);

  if (at === -1) {
    return '';
  }

  const open = shell.indexOf('"', at);
  const close = open === -1 ? -1 : shell.indexOf('"', open + 1);

  if (open === -1 || close === -1) {
    return '';
  }

  return shell.slice(open + 1, close);
}

/** Methods the backend accepts without a valid CSRF token. */
const CSRF_IGNORED = new Set([
  'feeds/index',
  'pref_feeds/getfeedtree',
  'pref_labels/getlabeltree',
  'pref_filters/getfiltertree',
]);

/** Append one parameter, expanding arrays into repeated `key[]` entries. */
const appendParam = (
  body: URLSearchParams | FormData,
  key: string,
  value: LegacyParams[string]
): void => {
  if (value === undefined) {
    return;
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      body.append(`${key}[]`, String(entry));
    }
    return;
  }

  body.set(key, String(value));
}

export class LegacyBackend {
  private readonly baseUrl: string;
  private csrfToken: string | null = null;

  constructor(baseUrl = '/backend.php') {
    this.baseUrl = baseUrl;
  }

  setCsrfToken(token: string): void {
    this.csrfToken = token;
  }

  getCsrfToken(): string | null {
    return this.csrfToken;
  }

  /** Read the token from the shell if it has not been captured yet. */
  async ensureCsrfToken(force = false): Promise<string> {
    if (force || !this.csrfToken) {
      this.csrfToken = await fetchCsrfToken('/index.php', force);
    }
    return this.csrfToken;
  }

  /**
   * Invoke `op`/`method` on the legacy backend.
   *
   * @throws {LegacyApiError} when the backend reports `{error: {code}}`.
   * @throws {LegacyProtocolError} when no CSRF token is available for a
   *   method that requires one, or when the HTTP request fails.
   */
  async call(op: string, method: string, params: LegacyParams = {}): Promise<LegacyResponse> {
    const body = encodeParams(op, method, params);
    const needsCsrf = LegacyBackend.requiresCsrf(op, method);

    if (needsCsrf) {
      body.set('csrf_token', await this.resolveCsrfToken(op, method));
    }

    try {
      return await this.execute(op, method, body);
    } catch (error) {
      // A rotated session token shows up as E_UNAUTHORIZED. Refresh it once
      // and retry, so polling recovers instead of logging CSRF warnings forever.
      if (
        needsCsrf &&
        error instanceof LegacyApiError &&
        error.code === 'E_UNAUTHORIZED'
      ) {
        this.csrfToken = null;
        body.set('csrf_token', await this.resolveCsrfToken(op, method, true));
        return await this.execute(op, method, body);
      }
      throw error;
    }
  }

  private async execute(
    op: string,
    method: string,
    body: URLSearchParams
  ): Promise<LegacyResponse> {
    const { raw } = await this.send(op, method, body);
    const parsed = parseBody(raw);
    throwIfBackendError(parsed);

    return { body: parsed, raw };
  }

  /**
   * Invoke `op`/`method` with a multipart body (file upload). `params` become
   * form fields and `file` is sent under `fileField`. The CSRF token is added
   * as a field, since it cannot go in the query string for a POST.
   */
  async upload(
    op: string,
    method: string,
    params: LegacyParams,
    fileField: string,
    file: Blob,
    fileName = 'upload'
  ): Promise<LegacyResponse> {
    const form = new FormData();
    form.set('op', op);
    form.set('method', method);
    for (const [key, value] of Object.entries(params)) {
      appendParam(form, key, value);
    }
    if (LegacyBackend.requiresCsrf(op, method)) {
      form.set('csrf_token', await this.resolveCsrfToken(op, method));
    }
    form.set(fileField, file, fileName);

    const { raw } = await this.sendMultipart(op, method, form);
    const parsed = parseBody(raw);
    throwIfBackendError(parsed);

    return { body: parsed, raw };
  }

  /** Methods listed in CSRF_IGNORED may be called before a session exists. */
  private static requiresCsrf(op: string, method: string): boolean {
    return !CSRF_IGNORED.has(`${op}/${method}`.toLowerCase());
  }

  /**
   * Return a token the backend will accept, or refuse to send the request.
   * Guarding here is what keeps the previous client's bug from returning: an
   * empty or literal "auto" token can never pass `validate_csrf()`.
   */
  private async resolveCsrfToken(op: string, method: string, force = false): Promise<string> {
    const token = force
      ? await this.ensureCsrfToken(true)
      : this.csrfToken ?? (await this.ensureCsrfToken());

    if (token === '' || token === CSRF_PLACEHOLDER) {
      throw new LegacyProtocolError(
        `Refusing to call ${op}->${method} without a real CSRF token.`
      );
    }

    return token;
  }

  /** POST the encoded request and read its body inside the deadline. */
  private async send(
    op: string,
    method: string,
    body: URLSearchParams
  ): Promise<{ response: Response; raw: string }> {
    return this.sendRequest(
      op,
      method,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
      REQUEST_TIMEOUT_MS
    );
  }

  /** POST a multipart body. The browser sets the Content-Type boundary. */
  private async sendMultipart(
    op: string,
    method: string,
    form: FormData
  ): Promise<{ response: Response; raw: string }> {
    return this.sendRequest(
      op,
      method,
      { method: 'POST', credentials: 'include', body: form },
      UPLOAD_TIMEOUT_MS
    );
  }

  /**
   * Send one request and read its body, all under the same deadline.
   *
   * `fetch()` resolves as soon as the headers arrive, so reading here is what
   * keeps a stalled body inside the error handling; and the deadline is built
   * from an `AbortController` so a browser without `AbortSignal.timeout()` can
   * still reach the server.
   */
  /** What to tell the reader when a request produced no answer. */
  private describeFailure(cause: unknown, timeoutMs: number): string {
    if (!(cause instanceof Error)) return String(cause);

    return cause.name === 'AbortError'
      ? `no answer within ${Math.round(timeoutMs / 1000)}s`
      : cause.message;
  }

  private async sendRequest(
    op: string,
    method: string,
    init: RequestInit,
    timeoutMs: number
  ): Promise<{ response: Response; raw: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetch(this.baseUrl, { ...init, signal: controller.signal });
      const raw = response.ok ? await response.text() : '';
      markNetworkSuccess();

      if (!response.ok) {
        if (response.status >= 500) markNetworkFailure();
        throw new LegacyProtocolError(`${op}->${method} returned HTTP ${response.status}.`);
      }

      return { response, raw };
    } catch (cause) {
      // An HTTP failure already reported its own status above.
      if (cause instanceof LegacyProtocolError) throw cause;

      markNetworkFailure();
      throw new LegacyProtocolError(`${op}->${method} request failed: ${this.describeFailure(cause, timeoutMs)}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Encode op/method/params the way backend.php expects. */
const encodeParams = (op: string, method: string, params: LegacyParams): URLSearchParams => {
  const body = new URLSearchParams();
  body.set('op', op);

  if (method) {
    body.set('method', method);
  }

  for (const [key, value] of Object.entries(params)) {
    appendParam(body, key, value);
  }

  return body;
}

/** Turn a structured `{error: {...}}` body into a LegacyApiError. */
function throwIfBackendError(parsed: Record<string, unknown> | null): void {
  const error = parsed?.error;

  if (isErrorObject(error)) {
    throw new LegacyApiError(error.code, error.params);
  }
}

function parseBody(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    // Handlers such as Pref_Feeds/inactiveFeeds print a top-level array.
    return { data: parsed };
  } catch {
    // Several mutating handlers (renameCat, removeCat, addCat, remove) print
    // nothing or plain text on success. Treat non-JSON as an opaque success.
    return null;
  }
}

function isErrorObject(value: unknown): value is { code: string; params: Record<string, unknown> } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { code?: unknown }).code === 'string'
  );
}

/** Narrow a legacy body field to an array, rejecting malformed payloads. */
export function expectArray(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new LegacyProtocolError(`${context}: expected an array, received ${typeof value}.`);
  }
  return value;
}

/** Narrow a legacy body field to an object, rejecting malformed payloads. */
export function expectObject(
  value: unknown,
  context: string
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new LegacyProtocolError(`${context}: expected an object, received ${typeof value}.`);
  }
  return value as Record<string, unknown>;
}

export const legacyBackend = new LegacyBackend();
export default legacyBackend;
