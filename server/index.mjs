import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { DB_PATH, flushCheckpoint, resetDemoData } from './db/connection.mjs';
import { applySecurityHeaders } from './security/room-guard.mjs';
import { handleAuthRoutes } from './routes/auth.routes.mjs';
import { handleRoomRoutes } from './routes/rooms.routes.mjs';
import { handleCollabRoutes } from './routes/collab.routes.mjs';
import { attachWebSocketSignaling } from './ws/signaling.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg']);
const staticCache = new Map();

function serveStaticFile(req, res, targetPath) {
  let stat;
  try {
    stat = fs.statSync(targetPath);
    if (!stat.isFile()) return false;
  } catch {
    return false;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const etag = `W/"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304);
    res.end();
    return true;
  }

  let entry = staticCache.get(targetPath);
  if (!entry || entry.etag !== etag) {
    const raw = fs.readFileSync(targetPath);
    const gz = COMPRESSIBLE.has(ext) && raw.length > 512 ? zlib.gzipSync(raw, { level: 6 }) : null;
    entry = { etag, raw, gz, type: MIME_TYPES[ext] || 'application/octet-stream' };
    staticCache.set(targetPath, entry);
  }

  const headers = {
    'Content-Type': entry.type,
    ETag: etag,
    'Cache-Control': 'no-cache',
  };

  const acceptEnc = req.headers['accept-encoding'] || '';
  if (entry.gz && acceptEnc.includes('gzip')) {
    headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, headers);
    res.end(entry.gz);
  } else {
    res.writeHead(200, headers);
    res.end(entry.raw);
  }
  return true;
}

function parseBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 5 * 1024 * 1024) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function createAppServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      applySecurityHeaders(res);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Room-Ticket');
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const json = (data, status = 200) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(data));
        return true;
      };
      const errJson = (message, status = 400) => json({ error: message }, status);

      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/health') {
          return json({ status: 'ok', database: DB_PATH, uptime: Math.round(process.uptime()) });
        }
        if (url.pathname === '/api/rtc-config') {
          const iceServers = [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:stun.cloudflare.com:3478' },
          ];
          if (process.env.TURN_URL) {
            iceServers.push({
              urls: process.env.TURN_URL,
              username: process.env.TURN_USERNAME || '',
              credential: process.env.TURN_PASSWORD || '',
            });
          }
          return json({ iceServers });
        }
        if (req.method === 'POST' && url.pathname === '/api/demo/reset') {
          resetDemoData();
          return json({ ok: true, message: 'Đã khôi phục bộ dữ liệu mẫu mặc định.' });
        }

        const body = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await parseBody(req) : {};
        if (await handleAuthRoutes(req, url, body, json, errJson)) return;
        if (await handleRoomRoutes(req, url, body, json, errJson)) return;
        if (await handleCollabRoutes(req, url, body, json, errJson)) return;
        return errJson('Không tìm thấy API endpoint', 404);
      }

      const relPath = url.pathname === '/' ? '/index.html' : url.pathname;
      const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(PUBLIC_DIR, safePath);

      if (serveStaticFile(req, res, filePath)) return;
      if (serveStaticFile(req, res, path.join(PUBLIC_DIR, 'index.html'))) return;

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Không tìm thấy tài nguyên');
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err?.message || 'Lỗi xử lý máy chủ' }));
      }
    }
  });

  server.keepAliveTimeout = 65000;
  attachWebSocketSignaling(server);
  return server;
}

function getLanIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return null;
}

function freePortOnWindows(port) {
  if (process.platform !== 'win32') return false;
  try {
    const out = execSync(`netstat -aon | findstr :${port} | findstr LISTENING`, { encoding: 'utf8' });
    const pids = new Set(
      out
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/).pop())
        .filter((pid) => pid && /^\d+$/.test(pid) && Number(pid) !== process.pid),
    );
    for (const pid of pids) {
      execSync(`taskkill /F /PID ${pid}`, { stdio: 'ignore' });
    }
    return pids.size > 0;
  } catch {
    return false;
  }
}

function startMainServer(port, retried = false) {
  const server = createAppServer();

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && !retried) {
      console.log(`Cổng ${port} đang bận — tự động giải phóng tiến trình cũ...`);
      if (freePortOnWindows(port)) {
        setTimeout(() => startMainServer(port, true), 350);
        return;
      }
      startMainServer(port + 1, true);
      return;
    }
    console.error('Lỗi khởi động máy chủ:', err.message);
    process.exit(1);
  });

  server.listen(port, HOST, () => {
    const lanIp = getLanIp();
    console.log('=====================================================');
    console.log('NovaMeet Server (SQLite + WebRTC) đã sẵn sàng:');
    console.log(`  • Trên máy này:  http://localhost:${port}`);
    if (lanIp) console.log(`  • Mạng LAN/WiFi: http://${lanIp}:${port}`);
    console.log(`  • CSDL SQLite:   ${DB_PATH}`);
    console.log('  • Tài khoản mẫu: doanh@novameet.vn / 123456 | thang@novameet.vn / 123456');
    console.log('=====================================================');
  });

  const shutdown = () => {
    flushCheckpoint();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

process.on('uncaughtException', (err) => console.error('[UncaughtException]', err.message));
process.on('unhandledRejection', (err) => console.error('[UnhandledRejection]', err));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startMainServer(PORT);
}
