const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const engine = require('./src/gameEngine.js');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const SRC_DIR = path.join(__dirname, 'src');

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

/** @type {Map<string, object>} */
const rooms = new Map();

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? randomCode() : code;
}

function randomId() {
  return crypto.randomBytes(8).toString('hex');
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 65536) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function getPlayerView(room, viewerId) {
  const turnPlayer = room.players[room.turnIndex] || null;
  const isFinished = room.status === 'finished';

  return {
    code: room.code,
    status: room.status, // 'lobby' | 'playing' | 'finished'
    maxPlayers: room.maxPlayers,
    autoStrike: room.autoStrike,
    hostId: room.hostId,
    calledNumbers: room.calledNumbers,
    lastCalled: room.calledNumbers.length > 0 ? room.calledNumbers[room.calledNumbers.length - 1] : null,
    turnPlayerId: turnPlayer ? turnPlayer.id : null,
    winnerId: room.winnerId,
    winnerName: room.winnerName,
    players: room.players.map((p) => {
      const evalRes = engine.evaluateBoard(p.board, p.struckNumbers);
      const isSelf = p.id === viewerId;
      return {
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        isHost: p.id === room.hostId,
        struckLetters: evalRes.struckLetters,
        canClaimBingo: evalRes.canClaimBingo,
        // Only reveal board & struck cells to the owner (or everyone after game finishes)
        board: isSelf || isFinished ? p.board : null,
        struckNumbers: isSelf || isFinished ? Array.from(p.struckNumbers) : null,
        completedLines: isSelf || isFinished ? evalRes.completedLines : null,
      };
    }),
  };
}

function broadcastRoom(room) {
  for (const [playerId, clients] of room.sseClients.entries()) {
    const payload = `data: ${JSON.stringify(getPlayerView(room, playerId))}\n\n`;
    for (const res of clients) {
      res.write(payload);
    }
  }
}

function clearTimers(room) {
  if (room.botTurnTimer) {
    clearTimeout(room.botTurnTimer);
    room.botTurnTimer = null;
  }
  for (const t of room.botBingoTimers) {
    clearTimeout(t);
  }
  room.botBingoTimers = [];
}

function checkBotBingoClaims(room) {
  if (room.status !== 'playing') return;
  for (const p of room.players) {
    if (!p.isBot) continue;
    const evalRes = engine.evaluateBoard(p.board, p.struckNumbers);
    if (evalRes.canClaimBingo && !p.bingoScheduled) {
      p.bingoScheduled = true;
      const delay = 1300 + Math.floor(Math.random() * 900);
      const timer = setTimeout(() => {
        if (room.status !== 'playing') return;
        room.status = 'finished';
        room.winnerId = p.id;
        room.winnerName = p.name;
        clearTimers(room);
        broadcastRoom(room);
      }, delay);
      room.botBingoTimers.push(timer);
    }
  }
}

function advanceTurn(room) {
  if (room.status !== 'playing') return;
  if (room.calledNumbers.length >= 25) {
    return;
  }
  room.turnIndex = (room.turnIndex + 1) % room.players.length;
  scheduleBotTurnIfNeeded(room);
}

function applyCalledNumber(room, number) {
  room.calledNumbers.push(number);
  for (const p of room.players) {
    if (room.autoStrike || p.isBot) {
      p.struckNumbers.add(number);
    }
  }
  checkBotBingoClaims(room);
}

function scheduleBotTurnIfNeeded(room) {
  if (room.status !== 'playing') return;
  const current = room.players[room.turnIndex];
  if (!current || !current.isBot) return;

  room.botTurnTimer = setTimeout(() => {
    if (room.status !== 'playing') return;
    const pick = engine.chooseBotNumber(current.board, room.calledNumbers);
    if (pick !== null) {
      applyCalledNumber(room, pick);
      advanceTurn(room);
      broadcastRoom(room);
    }
  }, 950);
}

function serveStatic(reqPath, res) {
  let filePath;
  if (reqPath === '/src/gameEngine.js') {
    filePath = path.join(SRC_DIR, 'gameEngine.js');
  } else {
    const clean = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    filePath = path.join(PUBLIC_DIR, clean);
  }

  // Prevent directory traversal
  if (!filePath.startsWith(PUBLIC_DIR) && filePath !== path.join(SRC_DIR, 'gameEngine.js')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname;

  // SSE stream
  const sseMatch = pathname.match(/^\/api\/rooms\/([A-Z0-9]{4})\/events$/);
  if (req.method === 'GET' && sseMatch) {
    const code = sseMatch[1];
    const playerId = url.searchParams.get('playerId');
    const room = rooms.get(code);
    if (!room || !room.players.some((p) => p.id === playerId)) {
      return sendJson(res, 404, { error: 'Room or player not found' });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    if (!room.sseClients.has(playerId)) {
      room.sseClients.set(playerId, new Set());
    }
    room.sseClients.get(playerId).add(res);
    res.write(`data: ${JSON.stringify(getPlayerView(room, playerId))}\n\n`);

    req.on('close', () => {
      const set = room.sseClients.get(playerId);
      if (set) {
        set.delete(res);
      }
    });
    return;
  }

  // API Routes
  if (req.method === 'POST' && pathname === '/api/rooms') {
    try {
      const body = await readBody(req);
      const maxPlayers = [2, 3, 4].includes(body.maxPlayers) ? body.maxPlayers : 2;
      const autoStrike = body.autoStrike !== false;
      const hostName = String(body.playerName || 'Player 1').trim().slice(0, 20) || 'Player 1';
      const code = randomCode();
      const hostId = randomId();
      const board = engine.validateBoard(body.board) ? body.board : engine.generateBoard();

      const room = {
        code,
        status: 'lobby',
        maxPlayers,
        autoStrike,
        hostId,
        turnIndex: 0,
        calledNumbers: [],
        winnerId: null,
        winnerName: null,
        botTurnTimer: null,
        botBingoTimers: [],
        sseClients: new Map(),
        players: [
          {
            id: hostId,
            name: hostName,
            isBot: false,
            board,
            struckNumbers: new Set(),
            bingoScheduled: false,
          },
        ],
      };
      rooms.set(code, room);
      return sendJson(res, 201, { playerId: hostId, state: getPlayerView(room, hostId) });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  const roomActionMatch = pathname.match(/^\/api\/rooms\/([A-Z0-9]{4})\/(join|board|start|call|strike|bingo|rematch)$/);
  if (req.method === 'POST' && roomActionMatch) {
    const [, code, action] = roomActionMatch;
    const room = rooms.get(code);
    if (!room) {
      return sendJson(res, 404, { error: 'Room not found' });
    }

    try {
      const body = await readBody(req);

      if (action === 'join') {
        if (room.status !== 'lobby') {
          return sendJson(res, 400, { error: 'Game already started' });
        }
        if (room.players.length >= room.maxPlayers) {
          return sendJson(res, 400, { error: 'Room is full' });
        }
        const playerId = randomId();
        const name = String(body.playerName || `Player ${room.players.length + 1}`).trim().slice(0, 20) || `Player ${room.players.length + 1}`;
        const board = engine.validateBoard(body.board) ? body.board : engine.generateBoard();
        room.players.push({
          id: playerId,
          name,
          isBot: false,
          board,
          struckNumbers: new Set(),
          bingoScheduled: false,
        });
        broadcastRoom(room);
        return sendJson(res, 200, { playerId, state: getPlayerView(room, playerId) });
      }

      const player = room.players.find((p) => p.id === body.playerId);
      if (!player) {
        return sendJson(res, 403, { error: 'Invalid player' });
      }

      if (action === 'board') {
        if (room.status !== 'lobby') {
          return sendJson(res, 400, { error: 'Cannot change board after game starts' });
        }
        const newBoard = body.board ? body.board : engine.generateBoard();
        if (!engine.validateBoard(newBoard)) {
          return sendJson(res, 400, { error: 'Invalid 5x5 board' });
        }
        player.board = newBoard;
        broadcastRoom(room);
        return sendJson(res, 200, { state: getPlayerView(room, player.id) });
      }

      if (action === 'start') {
        if (player.id !== room.hostId) {
          return sendJson(res, 403, { error: 'Only host can start' });
        }
        if (room.status !== 'lobby') {
          return sendJson(res, 400, { error: 'Game already started' });
        }
        // Fill remaining seats with bots if requested or needed
        const botNames = ['Nova Bot', 'Atlas Bot', 'Echo Bot'];
        let botIdx = 0;
        while (room.players.length < room.maxPlayers) {
          room.players.push({
            id: `bot-${randomId()}`,
            name: botNames[botIdx++] || `Bot ${room.players.length}`,
            isBot: true,
            board: engine.generateBoard(),
            struckNumbers: new Set(),
            bingoScheduled: false,
          });
        }
        room.status = 'playing';
        room.turnIndex = 0;
        room.calledNumbers = [];
        room.winnerId = null;
        room.winnerName = null;
        broadcastRoom(room);
        scheduleBotTurnIfNeeded(room);
        return sendJson(res, 200, { state: getPlayerView(room, player.id) });
      }

      if (action === 'call') {
        if (room.status !== 'playing') {
          return sendJson(res, 400, { error: 'Game is not active' });
        }
        const active = room.players[room.turnIndex];
        if (!active || active.id !== player.id) {
          return sendJson(res, 400, { error: 'Not your turn' });
        }
        const num = Number(body.number);
        if (!Number.isInteger(num) || num < 1 || num > 25) {
          return sendJson(res, 400, { error: 'Number must be 1..25' });
        }
        if (room.calledNumbers.includes(num)) {
          return sendJson(res, 400, { error: 'Number already called' });
        }
        applyCalledNumber(room, num);
        // Always strike the caller's own called number even in manual mode
        player.struckNumbers.add(num);
        checkBotBingoClaims(room);
        advanceTurn(room);
        broadcastRoom(room);
        return sendJson(res, 200, { state: getPlayerView(room, player.id) });
      }

      if (action === 'strike') {
        if (room.status !== 'playing') {
          return sendJson(res, 400, { error: 'Game is not active' });
        }
        const num = Number(body.number);
        if (!room.calledNumbers.includes(num)) {
          return sendJson(res, 400, { error: 'Number has not been called yet' });
        }
        player.struckNumbers.add(num);
        broadcastRoom(room);
        return sendJson(res, 200, { state: getPlayerView(room, player.id) });
      }

      if (action === 'bingo') {
        if (room.status !== 'playing') {
          return sendJson(res, 400, { error: 'Game is not active' });
        }
        const evalRes = engine.evaluateBoard(player.board, player.struckNumbers);
        if (!evalRes.canClaimBingo) {
          return sendJson(res, 400, {
            error: `Need 5 completed lines to claim BINGO (you have ${evalRes.struckLetters}/5)`,
          });
        }
        room.status = 'finished';
        room.winnerId = player.id;
        room.winnerName = player.name;
        clearTimers(room);
        broadcastRoom(room);
        return sendJson(res, 200, { state: getPlayerView(room, player.id) });
      }

      if (action === 'rematch') {
        if (player.id !== room.hostId) {
          return sendJson(res, 403, { error: 'Only host can start rematch' });
        }
        clearTimers(room);
        room.status = 'playing';
        room.turnIndex = 0;
        room.calledNumbers = [];
        room.winnerId = null;
        room.winnerName = null;
        for (const p of room.players) {
          p.board = engine.generateBoard();
          p.struckNumbers = new Set();
          p.bingoScheduled = false;
        }
        broadcastRoom(room);
        scheduleBotTurnIfNeeded(room);
        return sendJson(res, 200, { state: getPlayerView(room, player.id) });
      }
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (req.method === 'GET' && pathname === '/api/info') {
    const addr = server.address();
    const activePort = addr && typeof addr === 'object' ? addr.port : PORT;
    const lanUrls = getLanAddresses().map((ip) => `http://${ip}:${activePort}`);
    return sendJson(res, 200, { port: activePort, lanUrls });
  }

  if (req.method === 'GET') {
    return serveStatic(pathname, res);
  }

  res.writeHead(404);
  res.end('Not Found');
});

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BINGO 5x5 server running:`);
    console.log(`  Local:   http://localhost:${PORT}`);
    const lanIps = getLanAddresses();
    lanIps.forEach((ip) => {
      console.log(`  Network: http://${ip}:${PORT}  (share with other PCs on same Wi-Fi/LAN)`);
    });
  });
}

module.exports = { server, rooms };

