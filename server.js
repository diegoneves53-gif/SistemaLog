const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const HTML_FILE = path.join(__dirname, 'public', 'index.html');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function readState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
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
    return sendJson(res, 200, { ok: true, service: 'premixlog-render', time: new Date().toISOString() });
  }

  if (urlPath === '/api/state' && req.method === 'GET') {
    return sendJson(res, 200, readState());
  }

  if (urlPath === '/api/state' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString('utf8'); if (body.length > 5e6) req.destroy(); });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        writeState(parsed);
        return sendJson(res, 200, { ok: true, updatedAt: new Date().toISOString() });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: 'JSON invalido' });
      }
    });
    return;
  }

  if (urlPath === '/api/quote-reply' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString('utf8'); if (body.length > 2e6) req.destroy(); });
    req.on('end', () => {
      try {
        const reply = JSON.parse(body || '{}');
        const st = readState();
        st.quoteReplies = Array.isArray(st.quoteReplies) ? st.quoteReplies : [];
        st.quoteReplies.unshift({ ...reply, receivedAt: new Date().toISOString() });
        const q = (st.quotes || []).find(x => x.id === reply.quoteId);
        if (q) {
          q.proposals = Array.isArray(q.proposals) ? q.proposals : [];
          q.proposals = q.proposals.filter(p => p.cpf !== reply.cpf);
          q.proposals.push({
            carrierId: reply.carrierId || ('cpf-' + (reply.cpf || '000')),
            carrierName: reply.carrierName || 'Parceiro',
            cpf: reply.cpf || '',
            type: reply.type || 'Autônomo',
            paymentMode: reply.paymentMode || 'Pamcard',
            phone: reply.phone || '',
            plate: (reply.plate || '').toUpperCase(),
            driver: reply.driver || reply.carrierName || '',
            price: Number(reply.price || 0),
            respondedAt: reply.respondedAt || new Date().toLocaleString('pt-BR'),
            notes: reply.notes || ''
          });
        }
        writeState(st);
        return sendJson(res, 200, { ok: true });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: 'Payload invalido' });
      }
    });
    return;
  }

  // Serve SPA for /, /sistema, /cotacao
  if (fs.existsSync(HTML_FILE)) {
    const html = fs.readFileSync(HTML_FILE, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log('PremixLog Render server running on port ' + PORT);
});
