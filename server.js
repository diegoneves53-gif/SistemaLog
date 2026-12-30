const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function findHtmlFile(rootDir) {
  const candidates = [
    path.join(rootDir, 'public', 'index.html'),
    path.join(rootDir, 'index.html'),
    path.join(rootDir, 'src', 'index.html'),
    path.join(rootDir, 'dist', 'index.html'),
    path.join(rootDir, 'sistema', 'PremixLog_v2.32.html')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }

  const queue = [rootDir];
  const ignore = new Set(['node_modules', '.git', 'data']);
  while (queue.length) {
    const current = queue.shift();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch (e) { continue; }
    for (const entry of entries) {
      if (ignore.has(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        queue.push(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) {
        return full;
      }
    }
  }
  return null;
}

function readState() {
  try {
    if (fs.existsSync(STATE_FILE)) return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch (e) {}
  return { quotes: [], loads: [], carriers: [], auditLog: [], updatedAt: new Date().toISOString() };
}

function writeState(obj) {
  obj.updatedAt = new Date().toISOString();
  fs.writeFileSync(STATE_FILE, JSON.stringify(obj, null, 2), 'utf8');
}

function sendJson(res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  if (urlPath === '/health') {
    const htmlFile = findHtmlFile(__dirname);
    return sendJson(res, 200, {
      ok: true,
      service: 'premixlog-render',
      htmlFound: Boolean(htmlFile),
      htmlPath: htmlFile ? path.relative(__dirname, htmlFile) : null,
      time: new Date().toISOString()
    });
  }

  if (urlPath === '/api/state' && req.method === 'GET') {
    return sendJson(res, 200, readState());
  }

  if (urlPath === '/api/state' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString('utf8'); if (body.length > 5e6) req.destroy(); });
    req.on('end', () => {
      try {
        writeState(JSON.parse(body || '{}'));
        return sendJson(res, 200, { ok: true, updatedAt: new Date().toISOString() });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: 'JSON invalido' });
      }
    });
    return;
  }

  const htmlFile = findHtmlFile(__dirname);
  if (htmlFile) {
    const html = fs.readFileSync(htmlFile, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found: nenhum arquivo HTML encontrado no repositorio.');
});

server.listen(PORT, () => {
  const found = findHtmlFile(__dirname);
  console.log('PremixLog Render server running on port ' + PORT, '| HTML:', found || 'NAO ENCONTRADO');
});
