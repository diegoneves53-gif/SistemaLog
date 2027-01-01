const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

function findHtmlFile(rootDir) {
  const candidates = [
    path.join(rootDir, 'index.html'),
    path.join(rootDir, 'public', 'index.html'),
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
      if (entry.isDirectory()) queue.push(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.html')) return full;
    }
  }
  return null;
}

function readState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      const state = {
        quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
        loads: Array.isArray(parsed.loads) ? parsed.loads : [],
        carriers: Array.isArray(parsed.carriers) ? parsed.carriers : [],
        quoteReplies: Array.isArray(parsed.quoteReplies) ? parsed.quoteReplies : [],
        auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : [],
        updatedAt: parsed.updatedAt || new Date().toISOString()
      };
      reconcileRepliesIntoQuotes(state);
      return state;
    }
  } catch (e) {}
  return { quotes: [], loads: [], carriers: [], quoteReplies: [], auditLog: [], updatedAt: new Date().toISOString() };
}

function writeState(obj) {
  obj.updatedAt = new Date().toISOString();
  fs.writeFileSync(STATE_FILE, JSON.stringify(obj, null, 2), 'utf8');
}

function normalizeKey(item, fallbackPrefix) {
  const plate = (item.plate || item.placa || '').toString().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const cpf = (item.cpf || item.doc || '').toString().replace(/\D/g, '');
  if (item.id) return String(item.id);
  if (plate && cpf) return `${plate}-${cpf}`;
  if (plate) return `plate-${plate}`;
  if (cpf) return `cpf-${cpf}`;
  return `${fallbackPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function mergeArrayByKey(baseArr, incomingArr, prefix) {
  const map = new Map();
  for (const item of (Array.isArray(baseArr) ? baseArr : [])) {
    map.set(normalizeKey(item, prefix), item);
  }
  for (const item of (Array.isArray(incomingArr) ? incomingArr : [])) {
    const key = normalizeKey(item, prefix);
    const prev = map.get(key) || {};
    map.set(key, { ...prev, ...item, syncedAt: new Date().toISOString() });
  }
  return Array.from(map.values());
}

function buildProposalFromReply(reply) {
  const cpfDigits = (reply.cpf || '').toString().replace(/\D/g, '');
  return {
    carrierId: reply.carrierId || ('cpf-' + (cpfDigits || '000')),
    carrierName: reply.carrierName || reply.driver || 'Parceiro',
    cpf: reply.cpf || '',
    type: reply.type || 'Autônomo',
    paymentMode: reply.paymentMode || 'Pamcard',
    phone: reply.phone || '',
    plate: (reply.plate || '').toString().toUpperCase(),
    driver: reply.driver || reply.carrierName || '',
    price: Number(reply.price || 0),
    respondedAt: reply.respondedAt || new Date().toLocaleString('pt-BR'),
    notes: reply.notes || ''
  };
}

function attachReplyToQuotes(state, reply) {
  if (!reply || !reply.quoteId) return;
  const quoteId = String(reply.quoteId).trim();
  if (!quoteId) return;

  const proposal = buildProposalFromReply(reply);
  state.quotes = Array.isArray(state.quotes) ? state.quotes : [];

  let quote = state.quotes.find(
    q => String(q.id || q.quoteId || q.code || '').trim() === quoteId
  );

  if (!quote) {
    quote = {
      id: quoteId,
      code: quoteId,
      status: 'respondida',
      createdFromReply: true,
      proposals: []
    };
    state.quotes.push(quote);
  }

  quote.proposals = Array.isArray(quote.proposals) ? quote.proposals : [];
  const proposalCpfDigits = (proposal.cpf || '').replace(/\D/g, '');

  quote.proposals = quote.proposals.filter(p => {
    const pCpfDigits = (p.cpf || '').toString().replace(/\D/g, '');
    const sameCpf = proposalCpfDigits && pCpfDigits === proposalCpfDigits;
    const sameCarrier = proposal.carrierId && p.carrierId === proposal.carrierId;
    return !(sameCpf || sameCarrier);
  });

  quote.proposals.push(proposal);
}

function reconcileRepliesIntoQuotes(state) {
  if (!Array.isArray(state.quoteReplies)) return;
  for (const reply of state.quoteReplies) {
    attachReplyToQuotes(state, reply);
  }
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

  if (urlPath === '/api/carriers' && req.method === 'GET') {
    const st = readState();
    return sendJson(res, 200, { ok: true, carriers: st.carriers, updatedAt: st.updatedAt });
  }

  if (urlPath === '/api/state' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString('utf8'); if (body.length > 5e6) req.destroy(); });
    req.on('end', () => {
      try {
        const incoming = JSON.parse(body || '{}');
        const current = readState();
        const mode = incoming.mode === 'replace' ? 'replace' : 'merge';

        const nextState = mode === 'replace'
          ? {
              ...current,
              ...incoming,
              quotes: Array.isArray(incoming.quotes) ? incoming.quotes : current.quotes,
              loads: Array.isArray(incoming.loads) ? incoming.loads : current.loads,
              carriers: Array.isArray(incoming.carriers) ? incoming.carriers : current.carriers,
              quoteReplies: Array.isArray(incoming.quoteReplies) ? incoming.quoteReplies : current.quoteReplies,
              auditLog: Array.isArray(incoming.auditLog) ? incoming.auditLog : current.auditLog
            }
          : {
              quotes: mergeArrayByKey(current.quotes, incoming.quotes, 'q'),
              loads: mergeArrayByKey(current.loads, incoming.loads, 'l'),
              carriers: mergeArrayByKey(current.carriers, incoming.carriers, 'c'),
              quoteReplies: mergeArrayByKey(current.quoteReplies, incoming.quoteReplies, 'r'),
              auditLog: Array.isArray(incoming.auditLog) ? incoming.auditLog.concat(current.auditLog).slice(0, 500) : current.auditLog
            };

        reconcileRepliesIntoQuotes(nextState);
        writeState(nextState);
        return sendJson(res, 200, {
          ok: true,
          mode,
          quotesCount: nextState.quotes.length,
          carriersCount: nextState.carriers.length,
          updatedAt: nextState.updatedAt
        });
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
        const nowIso = new Date().toISOString();
        const replyCpfDigits = (reply.cpf || '').toString().replace(/\D/g, '');

        st.quoteReplies = (st.quoteReplies || []).filter(item => {
          const sameQuote = String(item.quoteId || '').trim() === String(reply.quoteId || '').trim();
          const itemCpfDigits = (item.cpf || '').toString().replace(/\D/g, '');
          const sameCpf = replyCpfDigits && itemCpfDigits === replyCpfDigits;
          const sameCarrier = reply.carrierId && item.carrierId === reply.carrierId;
          return !(sameQuote && (sameCpf || sameCarrier));
        });

        st.quoteReplies.unshift({ ...reply, receivedAt: nowIso });

        if (reply.plate || reply.cpf) {
          st.carriers = mergeArrayByKey(st.carriers, [{
            carrierId: reply.carrierId || ('cpf-' + (replyCpfDigits || '000')),
            carrierName: reply.carrierName || reply.driver || 'Parceiro',
            cpf: reply.cpf || '',
            type: reply.type || 'Autônomo',
            paymentMode: reply.paymentMode || 'Pamcard',
            phone: reply.phone || '',
            plate: (reply.plate || '').toString().toUpperCase(),
            driver: reply.driver || reply.carrierName || '',
            unitId: reply.unitId || 'CD-16-CG'
          }], 'c');
        }

        attachReplyToQuotes(st, reply);
        writeState(st);
        return sendJson(res, 200, { ok: true, quoteId: reply.quoteId || null });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: 'Payload invalido' });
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
