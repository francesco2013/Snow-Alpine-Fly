import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4173);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};
// Text assets are gzipped on the fly; binary assets (GLB, HDR, JPG, PNG, WASM)
// are already compressed or not worth the CPU.
const compressible = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg']);

http
  .createServer((req, res) => {
    const raw = decodeURIComponent((req.url || '/').split('?')[0]);
    let target = path.join(root, raw === '/' ? '/index.html' : raw);
    if (!target.startsWith(root)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.stat(target, (err, stat) => {
      if (!err && stat.isDirectory()) target = path.join(target, 'index.html');
      fs.readFile(target, (readErr, data) => {
        if (readErr) {
          res.writeHead(404).end('Not found');
          return;
        }
        const ext = path.extname(target);
        // The page itself is always revalidated; the ~100 MB of assets behind
        // it are cached for a day and revalidated with If-Modified-Since.
        const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=86400';
        const lastModified = stat.mtime.toUTCString();
        const headers = {
          'Content-Type': mime[ext] || 'application/octet-stream',
          'Cache-Control': cacheControl,
          'Last-Modified': lastModified,
          Vary: 'Accept-Encoding',
        };
        if (req.headers['if-modified-since'] === lastModified) {
          res.writeHead(304, { 'Cache-Control': cacheControl, 'Last-Modified': lastModified });
          res.end();
          return;
        }
        const accept = req.headers['accept-encoding'] || '';
        if (compressible.has(ext) && data.length > 1024 && /\bgzip\b/.test(accept)) {
          zlib.gzip(data, (zipErr, packed) => {
            if (zipErr) {
              res.writeHead(200, { ...headers, 'Content-Length': data.length });
              res.end(data);
              return;
            }
            res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': packed.length });
            res.end(packed);
          });
          return;
        }
        res.writeHead(200, { ...headers, 'Content-Length': data.length });
        res.end(data);
      });
    });
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`ALPINE preview: http://127.0.0.1:${port}/`);
  });
