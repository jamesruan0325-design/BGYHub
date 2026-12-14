// Minimal static file server for local play and tests: node tools/serve.mjs [port] [rootDir]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.map': 'application/json',
};

export function startServer({ port = 0, root } = {}) {
  const base = path.resolve(root || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  // With the separator, so a sibling folder whose name merely begins like the root's is outside it.
  const inside = base.endsWith(path.sep) ? base : base + path.sep;
  const server = http.createServer((req, res) => {
    // A path that cannot be decoded, or holds a NUL (fs throws on those), would otherwise end the process.
    let rel = null;
    try { rel = decodeURIComponent((req.url || '/').split('?')[0]); } catch { /* answered below */ }
    if (rel === null || rel.includes('\0')) { res.writeHead(400).end(); return; }
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(base, rel);
    if (file !== base && !file.startsWith(inside)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    });
  });
  // Connections still open are dropped, so close() settles even if a client never hung up.
  const close = () => new Promise((done) => {
    server.close(() => done());
    server.closeAllConnections?.();
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    resolve({ server, port: server.address().port, url: `http://127.0.0.1:${server.address().port}/`, close });
  }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { url } = await startServer({ port: Number(process.argv[2]) || 8080, root: process.argv[3] });
  console.log('serving on', url);
}
