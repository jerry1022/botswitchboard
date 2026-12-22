import { request as httpRequest, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';

export interface PinnedPostInput {
  url: URL;
  body: string;
  headers: Record<string, string>;
  timeoutMs: number;
  addresses: string[];
  maxResponseBytes?: number;
}

export interface PinnedPostResult {
  status: number;
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

interface LookupAddress {
  address: string;
  family: number;
}

interface LookupOptions {
  all?: boolean;
}

/** Force the connection onto the addresses we already vetted. */
export function pinLookup(addresses: string[]) {
  const list: LookupAddress[] = addresses.map((address) => ({
    address,
    family: address.includes(':') ? 6 : 4,
  }));
  return function lookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
    void hostname;
    if (list.length === 0) {
      callback(Object.assign(new Error('no address'), { code: 'ENOTFOUND' }), '', 0);
      return;
    }
    if (options.all) {
      callback(null, list);
      return;
    }
    const first = list[0];
    if (!first) {
      callback(Object.assign(new Error('no address'), { code: 'ENOTFOUND' }), '', 0);
      return;
    }
    callback(null, first.address, first.family);
  };
}

/**
 * POST a webhook and do not follow redirects. The TCP connection uses `addresses`
 * rather than a fresh DNS lookup.
 */
export function postPinned(input: PinnedPostInput): Promise<PinnedPostResult> {
  const payload = Buffer.from(input.body);
  const isHttps = input.url.protocol === 'https:';
  const request = isHttps ? httpsRequest : httpRequest;
  const options: RequestOptions = {
    protocol: input.url.protocol,
    hostname: stripBrackets(input.url.hostname),
    port: input.url.port || (isHttps ? 443 : 80),
    path: `${input.url.pathname}${input.url.search}`,
    method: 'POST',
    headers: {
      ...input.headers,
      'content-length': String(payload.length),
    },
    lookup: pinLookup(input.addresses) as NonNullable<RequestOptions['lookup']>,
  };

  return new Promise((resolve, reject) => {
    const req = request(options, (res) => {
      const maxBytes = input.maxResponseBytes;
      if (maxBytes === undefined) {
        res.resume();
        resolve({ status: res.statusCode ?? 0 });
        return;
      }
      let size = 0;
      res.on('data', (chunk: Buffer | string) => {
        size += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
        if (size > maxBytes) {
          req.destroy(new Error('response_too_large'));
        }
      });
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0 });
      });
      res.on('error', reject);
    });
    req.setTimeout(input.timeoutMs, () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

function stripBrackets(host: string): string {
  if (host.startsWith('[') && host.endsWith(']')) return host.slice(1, -1);
  return host;
}
