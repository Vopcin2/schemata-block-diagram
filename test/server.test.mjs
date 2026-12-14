import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT_DIR, 'server.mjs');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHealth(baseUrl, child, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Schemata server exited early with code ${child.exitCode}`);
    }
    try {
      const resp = await fetch(`${baseUrl}/api/health`);
      if (resp.ok) return;
    } catch {
      // wait for server bind
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error('Timed out waiting for Schemata /api/health');
}

describe('Schemata server.mjs HTTP API & static security', () => {
  let tmpDir;
  let docFile;
  let port;
  let baseUrl;
  let child;

  before(async () => {
    tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'schemata-srv-'));
    docFile = path.join(tmpDir, 'diagram.json');
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;

    child = spawn(process.execPath, [SERVER_PATH], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(port),
        SCHEMATA_PROJECT: 'test-suite',
        SCHEMATA_FILE: docFile,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    await waitForHealth(baseUrl, child);
  });

  after(async () => {
    if (child && child.exitCode === null) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          resolve();
        }, 2000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill('SIGTERM');
      });
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('serves GET /api/health with security headers', async () => {
    const resp = await fetch(`${baseUrl}/api/health`);
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(resp.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(resp.headers.get('referrer-policy'), 'same-origin');

    const body = await resp.json();
    assert.equal(body.ok, true);
    assert.equal(body.app, 'schemata');
    assert.equal(body.project, 'test-suite');
  });

  it('round-trips PUT and GET /api/doc atomically and rejects invalid payloads', async () => {
    const sampleDoc = {
      name: 'RoundTrip Test',
      blocks: [{ id: 'b1', title: 'Input', x: 0, y: 0, width: 120, height: 60 }],
      edges: [],
    };
    const putResp = await fetch(`${baseUrl}/api/doc`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sampleDoc),
    });
    assert.equal(putResp.status, 200);
    const putJson = await putResp.json();
    assert.equal(putJson.ok, true);
    assert.equal(fs.existsSync(docFile), true);

    const getResp = await fetch(`${baseUrl}/api/doc`);
    assert.equal(getResp.status, 200);
    const getJson = await getResp.json();
    assert.equal(getJson.document.name, 'RoundTrip Test');
    assert.equal(getJson.document.blocks.length, 1);

    const badResp = await fetch(`${baseUrl}/api/doc`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invalid: true }),
    });
    assert.equal(badResp.status, 400);
  });

  it('returns 400 on malformed URI encoding and serves HTML on GET /', async () => {
    const badUri = await fetch(`${baseUrl}/%E0%A4%A`);
    assert.equal(badUri.status, 400);

    const rootResp = await fetch(`${baseUrl}/`);
    assert.equal(rootResp.status, 200);
    assert.match(rootResp.headers.get('content-type') || '', /^text\/html/);
    assert.equal(rootResp.headers.get('x-frame-options'), 'SAMEORIGIN');
  });

  it('shuts down cleanly on loopback POST /api/shutdown', async () => {
    const exitPromise = new Promise((resolve) => child.once('exit', resolve));
    const resp = await fetch(`${baseUrl}/api/shutdown`, { method: 'POST' });
    assert.equal(resp.status, 200);
    const body = await resp.json();
    assert.equal(body.stopping, true);
    const code = await exitPromise;
    assert.equal(code, 0);
  });
});
