import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const PROJECT = (process.env.SCHEMATA_PROJECT || '').trim();
const BOUND_FILE = process.env.SCHEMATA_FILE ? path.resolve(process.env.SCHEMATA_FILE) : '';
const STARTED_AT = Date.now();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

if (!fs.existsSync(DIST_DIR)) {
  console.error('Error: dist/ directory not found. Run "npm run build" first.');
  process.exit(1);
}

let inMemoryDoc = null;
let serverVersion = 1;
let lastDiskMtimeMs = 0;

function readBoundDiagram() {
  if (BOUND_FILE) {
    try {
      if (fs.existsSync(BOUND_FILE)) {
        const stat = fs.statSync(BOUND_FILE);
        if (stat.mtimeMs !== lastDiskMtimeMs) {
          const raw = fs.readFileSync(BOUND_FILE, 'utf8').replace(/^\uFEFF/, '');
          const parsed = JSON.parse(raw);
          inMemoryDoc = parsed;
          if (lastDiskMtimeMs !== 0) {
            serverVersion += 1;
          }
          lastDiskMtimeMs = stat.mtimeMs;
        }
      }
    } catch {
      // Keep last valid in-memory document if file is mid-write
    }
  }
  return inMemoryDoc;
}

function writeBoundDiagram(doc) {
  inMemoryDoc = doc;
  serverVersion += 1;
  if (BOUND_FILE) {
    fs.mkdirSync(path.dirname(BOUND_FILE), { recursive: true });
    const serialized = JSON.stringify(doc, null, 2);
    const tmpFile = `${BOUND_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, BOUND_FILE);
    try {
      lastDiskMtimeMs = fs.statSync(BOUND_FILE).mtimeMs;
    } catch {
      // ignore
    }
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'same-origin',
  });
  res.end(body);
}

function isLoopback(req) {
  const addr = req.socket?.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function readBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Preload bound file if present on startup
readBoundDiagram();

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const method = (req.method || 'GET').toUpperCase();

  // --- Live Project Sync & Health API ---
  if (urlPath === '/api/health' && method === 'GET') {
    const doc = readBoundDiagram();
    return sendJson(res, 200, {
      ok: true,
      app: 'schemata',
      pid: process.pid,
      port: PORT,
      host: HOST,
      project: PROJECT || null,
      file: BOUND_FILE || null,
      version: serverVersion,
      hasDocument: Boolean(doc),
      diagramName: doc?.name || null,
      blockCount: Array.isArray(doc?.blocks) ? doc.blocks.length : 0,
      edgeCount: Array.isArray(doc?.edges) ? doc.edges.length : 0,
      uptimeMs: Date.now() - STARTED_AT,
    });
  }

  if ((urlPath === '/api/doc' || urlPath === '/api/diagram') && method === 'GET') {
    const doc = readBoundDiagram();
    return sendJson(res, 200, {
      ok: true,
      project: PROJECT || null,
      file: BOUND_FILE || null,
      doc: BOUND_FILE || null,
      version: serverVersion,
      syncEnabled: Boolean(BOUND_FILE || PROJECT),
      document: doc,
    });
  }

  if ((urlPath === '/api/doc' || urlPath === '/api/diagram') && (method === 'PUT' || method === 'POST')) {
    try {
      const raw = await readBody(req);
      const parsed = JSON.parse(raw);
      const doc = parsed && typeof parsed === 'object' && parsed.document ? parsed.document : parsed;
      if (!doc || typeof doc !== 'object' || !Array.isArray(doc.blocks) || !Array.isArray(doc.edges)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid Schemata diagram payload' });
      }
      writeBoundDiagram(doc);
      return sendJson(res, 200, {
        ok: true,
        project: PROJECT || null,
        file: BOUND_FILE || null,
        version: serverVersion,
        updatedAt: Date.now(),
      });
    } catch (err) {
      return sendJson(res, 400, {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to save diagram',
      });
    }
  }

  if (urlPath === '/api/shutdown' && method === 'POST') {
    if (!isLoopback(req)) {
      return sendJson(res, 403, { ok: false, error: 'Shutdown permitted from localhost only' });
    }
    sendJson(res, 200, { ok: true, stopping: true, pid: process.pid, port: PORT, project: PROJECT || null });
    setTimeout(() => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 500).unref();
    }, 50);
    return;
  }

  // --- Static Frontend Serving ---
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(urlPath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const safePath = path.normalize(decodedPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.resolve(DIST_DIR, safePath === '/' || safePath === '\\' ? 'index.html' : safePath.replace(/^[/\\]+/, ''));

  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isAsset = filePath.includes(`${path.sep}assets${path.sep}`);

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'same-origin',
    });

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      res.writeHead(500);
      res.end('Internal Server Error');
    });
    stream.pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  const label = PROJECT ? ` [${PROJECT}]` : '';
  console.log(`Schemata${label} running at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (BOUND_FILE) {
    console.log(`Bound diagram file: ${BOUND_FILE}`);
  }
});
