import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface WhoamiHit {
  /** The `?tab=` marker the journey put on the URL, to tell the pages apart. */
  tab: string;
  /** Value of the `who` cookie the page sent, or `null` when it arrived without one. */
  cookie: string | null;
}

export interface CookieServer {
  /** `http://localhost:<port>` — `localhost`, so the cookie belongs to a host the browser tabs can share or isolate. */
  base: string;
  hits: WhoamiHit[];
  close: () => Promise<void>;
}

/**
 * A tiny site with a "login": `/login?as=<name>` sets a persistent `who` cookie, `/whoami?tab=<marker>` records
 * which cookie the page arrived with. Lets a journey prove which browser profile a tab runs in without any real site.
 */
export async function startCookieServer(): Promise<CookieServer> {
  const hits: WhoamiHit[] = [];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const cookie = /(?:^|;\s*)who=([^;]*)/.exec(req.headers.cookie ?? '')?.[1] ?? null;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    if (url.pathname === '/login') {
      const as = url.searchParams.get('as') ?? 'anon';
      res.setHeader('set-cookie', `who=${as}; Max-Age=3600; Path=/`);
      res.end(`<title>Entrou como ${as}</title><h1>Entrou como ${as}</h1>`);
      return;
    }
    if (url.pathname === '/whoami') {
      hits.push({ tab: url.searchParams.get('tab') ?? '', cookie });
      res.end(`<title>whoami</title><h1>${cookie ?? 'ninguém'}</h1>`);
      return;
    }
    res.end('<title>site de teste</title><h1>site de teste</h1>');
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://localhost:${port}`,
    hits,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
