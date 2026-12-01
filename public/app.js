(function () {
  'use strict';

  const engine = window.BingoEngine;

  // App State
  let selectedCount = 2;
  let autoStrike = true;
  let soundEnabled = true;
  let previewBoard = engine.generateBoard();
  let boardEditMode = 'type'; // 'type' | 'tap'
  let serverLanUrls = [];

  let mode = null; // 'local' | 'online'
  let localState = null;
  let botTimers = [];

  let onlineRoomCode = null;
  let onlinePlayerId = null;
  let eventSource = null;
  let onlineState = null;

  let prevCalledCount = 0;
  let prevStruckLetters = 0;

  // DOM Elements
  const homeScreen = document.getElementById('homeScreen');
  const lobbyScreen = document.getElementById('lobbyScreen');
  const gameScreen = document.getElementById('gameScreen');
  const winnerModal = document.getElementById('winnerModal');

  const playerNameInput = document.getElementById('playerNameInput');
  const previewBoardEl = document.getElementById('previewBoard');
  const clearPreviewBtn = document.getElementById('clearPreviewBtn');
  const fillRestBtn = document.getElementById('fillRestBtn');
  const shufflePreviewBtn = document.getElementById('shufflePreviewBtn');
  const boardStatusMsg = document.getElementById('boardStatusMsg');
  const boardHintText = document.getElementById('boardHintText');
  const playBotsBtn = document.getElementById('playBotsBtn');
  const createRoomBtn = document.getElementById('createRoomBtn');
  const joinRoomBtn = document.getElementById('joinRoomBtn');
  const roomCodeInput = document.getElementById('roomCodeInput');

  const soundToggleBtn = document.getElementById('soundToggleBtn');
  const leaveBtn = document.getElementById('leaveBtn');

  const lobbyRoomCodeEl = document.getElementById('lobbyRoomCode');
  const copyRoomCodeBtn = document.getElementById('copyRoomCodeBtn');
  const copyJoinLinkBtn = document.getElementById('copyJoinLinkBtn');
  const lanShareBox = document.getElementById('lanShareBox');
  const lanShareUrl = document.getElementById('lanShareUrl');
  const lobbyPlayersList = document.getElementById('lobbyPlayersList');
  const lobbyShuffleBtn = document.getElementById('lobbyShuffleBtn');
  const startRoomGameBtn = document.getElementById('startRoomGameBtn');
  const waitingHostMsg = document.getElementById('waitingHostMsg');

  const playersStrip = document.getElementById('playersStrip');
  const turnBanner = document.getElementById('turnBanner');
  const lastCalledNum = document.getElementById('lastCalledNum');
  const verticalBingo = document.getElementById('verticalBingo');
  const gameBoard = document.getElementById('gameBoard');
  const bingoClaimBtn = document.getElementById('bingoClaimBtn');
  const bingoProgressText = document.getElementById('bingoProgressText');
  const calledCountBadge = document.getElementById('calledCountBadge');
  const calledHistoryList = document.getElementById('calledHistoryList');

  const winnerTitle = document.getElementById('winnerTitle');
  const winnerSubtitle = document.getElementById('winnerSubtitle');
  const finalBoardsReveal = document.getElementById('finalBoardsReveal');
  const rematchBtn = document.getElementById('rematchBtn');
  const backHomeModalBtn = document.getElementById('backHomeModalBtn');
  const toastEl = document.getElementById('toast');

  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx();
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = 'sine', delay = 0) {
    if (!soundEnabled) return;
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const start = ctx.currentTime + delay;
    gain.gain.setValueAtTime(0.14, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration);
  }

  function playSfx(kind) {
    if (!soundEnabled) return;
    if (kind === 'strike') {
      playTone(520, 0.09, 'triangle', 0);
    } else if (kind === 'line') {
      playTone(587, 0.12, 'triangle', 0);
      playTone(880, 0.18, 'triangle', 0.09);
    } else if (kind === 'bingo') {
      [523, 659, 784, 1046].forEach((f, i) => playTone(f, 0.22, 'triangle', i * 0.1));
    } else if (kind === 'error') {
      playTone(220, 0.15, 'sawtooth', 0);
    }
  }

  function speakNumber(num) {
    if (!soundEnabled || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(`${num}`);
      utter.rate = 1.1;
      utter.pitch = 1.05;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech errors
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2500);
  }

  function showScreen(name) {
    homeScreen.classList.remove('active');
    lobbyScreen.classList.remove('active');
    gameScreen.classList.remove('active');
    if (name === 'home') {
      homeScreen.classList.add('active');
      leaveBtn.classList.add('hidden');
    } else if (name === 'lobby') {
      lobbyScreen.classList.add('active');
      leaveBtn.classList.remove('hidden');
    } else if (name === 'game') {
      gameScreen.classList.add('active');
      leaveBtn.classList.remove('hidden');
    }
  }

  // Segmented controls
  document.getElementById('playerCountGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    document.querySelectorAll('#playerCountGroup .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedCount = Number(btn.dataset.count);
  });

  document.getElementById('strikeModeGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    document.querySelectorAll('#strikeModeGroup .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    autoStrike = btn.dataset.auto === 'true';
  });

  soundToggleBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundToggleBtn.textContent = soundEnabled ? '🔊 Voice & SFX' : '🔇 Muted';
  });

  // Board Edit Mode toggle
  document.getElementById('boardEditModeGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    document.querySelectorAll('#boardEditModeGroup .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    boardEditMode = btn.dataset.editmode;
    boardHintText.textContent =
      boardEditMode === 'tap'
        ? 'Click empty cells to place the next number (1→25) in your order; click a filled cell to clear it.'
        : 'Type numbers 1–25 in any cell in your preferred order.';
    renderPreviewBoard();
  });

  function analyzePreviewBoard() {
    const counts = new Map();
    const outOfRange = [];
    let filled = 0;

    previewBoard.forEach((val, idx) => {
      if (val === null || val === '') return;
      filled++;
      if (!Number.isInteger(val) || val < 1 || val > 25) {
        outOfRange.push(idx);
      } else {
        counts.set(val, (counts.get(val) || 0) + 1);
      }
    });

    const duplicates = new Set();
    for (const [num, count] of counts.entries()) {
      if (count > 1) duplicates.add(num);
    }

    const missing = [];
    for (let n = 1; n <= 25; n++) {
      if (!counts.has(n)) missing.push(n);
    }

    const isValid = filled === 25 && duplicates.size === 0 && outOfRange.length === 0;
    return { isValid, filled, duplicates, outOfRange, missing };
  }

  function updateBoardStatusUI(analysis) {
    if (analysis.outOfRange.length > 0) {
      boardStatusMsg.className = 'board-status err';
      boardStatusMsg.textContent = '❌ Only numbers 1–25 are allowed.';
    } else if (analysis.duplicates.size > 0) {
      boardStatusMsg.className = 'board-status err';
      boardStatusMsg.textContent = `❌ Duplicate number(s): ${Array.from(analysis.duplicates).join(', ')}`;
    } else if (analysis.missing.length > 0) {
      boardStatusMsg.className = 'board-status warn';
      const previewList = analysis.missing.slice(0, 6).join(', ');
      const suffix = analysis.missing.length > 6 ? `… (+${analysis.missing.length - 6} more)` : '';
      boardStatusMsg.textContent = `📝 Filled ${analysis.filled}/25 — Missing: ${previewList}${suffix}`;
    } else {
      boardStatusMsg.className = 'board-status ok';
      boardStatusMsg.textContent = '✅ Board Ready (25/25)';
    }
  }

  function renderPreviewBoard() {
    previewBoardEl.innerHTML = '';
    const analysis = analyzePreviewBoard();
    updateBoardStatusUI(analysis);

    previewBoard.forEach((num, idx) => {
      const input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'numeric';
      input.maxLength = 2;
      input.value = num !== null ? String(num) : '';
      input.placeholder = '·';

      const isDup = num !== null && analysis.duplicates.has(num);
      const isBad = analysis.outOfRange.includes(idx);
      input.className =
        'cell-input' +
        (isDup ? ' duplicate' : '') +
        (isBad ? ' invalid' : '') +
        (boardEditMode === 'tap' ? ' tap-mode' : '');

      if (boardEditMode === 'tap') {
        input.readOnly = true;
        input.addEventListener('click', () => {
          if (previewBoard[idx] !== null) {
            previewBoard[idx] = null;
          } else {
            const { missing } = analyzePreviewBoard();
            if (missing.length > 0) {
              previewBoard[idx] = missing[0];
            }
          }
          renderPreviewBoard();
        });
      } else {
        input.addEventListener('focus', () => input.select());
        input.addEventListener('input', (e) => {
          const raw = e.target.value.replace(/[^0-9]/g, '');
          e.target.value = raw;
          previewBoard[idx] = raw === '' ? null : Number(raw);
          const nextAnalysis = analyzePreviewBoard();
          updateBoardStatusUI(nextAnalysis);

          // Update error highlights without losing focus
          const inputs = previewBoardEl.querySelectorAll('.cell-input');
          inputs.forEach((el, i) => {
            const v = previewBoard[i];
            el.classList.toggle('duplicate', v !== null && nextAnalysis.duplicates.has(v));
            el.classList.toggle('invalid', nextAnalysis.outOfRange.includes(i));
          });

          // Smooth auto-advance when number cannot be a prefix of another 1..25 number (3..9 or 2 digits)
          if (raw.length === 2 || (raw.length === 1 && Number(raw) >= 3)) {
            const nextInput = inputs[idx + 1];
            if (nextInput) nextInput.focus();
          }
        });
        input.addEventListener('keydown', (e) => {
          const inputs = previewBoardEl.querySelectorAll('.cell-input');
          if (e.key === 'ArrowRight' && idx < 24) inputs[idx + 1].focus();
          else if (e.key === 'ArrowLeft' && idx > 0) inputs[idx - 1].focus();
          else if (e.key === 'ArrowDown' && idx + 5 < 25) inputs[idx + 5].focus();
          else if (e.key === 'ArrowUp' && idx - 5 >= 0) inputs[idx - 5].focus();
          else if (e.key === 'Enter' && idx < 24) inputs[idx + 1].focus();
        });
      }

      previewBoardEl.appendChild(input);
    });
  }

  clearPreviewBtn.addEventListener('click', () => {
    previewBoard = Array(25).fill(null);
    renderPreviewBoard();
  });

  fillRestBtn.addEventListener('click', () => {
    const { missing } = analyzePreviewBoard();
    // Shuffle missing numbers
    for (let i = missing.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [missing[i], missing[j]] = [missing[j], missing[i]];
    }
    let mIdx = 0;
    for (let i = 0; i < 25; i++) {
      if (previewBoard[i] === null && mIdx < missing.length) {
        previewBoard[i] = missing[mIdx++];
      }
    }
    renderPreviewBoard();
  });

  shufflePreviewBtn.addEventListener('click', () => {
    previewBoard = engine.generateBoard();
    renderPreviewBoard();
  });

  function ensureValidCustomBoard() {
    const analysis = analyzePreviewBoard();
    if (!analysis.isValid) {
      playSfx('error');
      showToast('Please complete your 5×5 board with unique numbers 1–25 first!');
      return false;
    }
    return true;
  }

  // Reset & cleanup
  function cleanupGame() {
    botTimers.forEach((t) => clearTimeout(t));
    botTimers = [];
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    localState = null;
    onlineState = null;
    onlineRoomCode = null;
    onlinePlayerId = null;
    mode = null;
    prevCalledCount = 0;
    prevStruckLetters = 0;
    winnerModal.classList.add('hidden');
  }

  leaveBtn.addEventListener('click', () => {
    cleanupGame();
    showScreen('home');
  });

  backHomeModalBtn.addEventListener('click', () => {
    cleanupGame();
    showScreen('home');
  });

  // ================= LOCAL VS BOTS MODE =================
  function startLocalBotsGame() {
    if (!ensureValidCustomBoard()) return;
    cleanupGame();
    mode = 'local';
    const humanName = playerNameInput.value.trim() || 'You';
    const botNames = ['Nova Bot', 'Atlas Bot', 'Echo Bot'];

    const players = [
      {
        id: 'human',
        name: humanName,
        isBot: false,
        board: [...previewBoard],
        struckNumbers: new Set(),
        bingoScheduled: false,
      },
    ];
    for (let i = 1; i < selectedCount; i++) {
      players.push({
        id: `bot-${i}`,
        name: botNames[i - 1],
        isBot: true,
        board: engine.generateBoard(),
        struckNumbers: new Set(),
        bingoScheduled: false,
      });
    }

    localState = {
      status: 'playing',
      autoStrike,
      players,
      turnIndex: 0,
      calledNumbers: [],
      winnerId: null,
      winnerName: null,
    };

    showScreen('game');
    renderGameFromView(buildLocalView());
  }

  function buildLocalView() {
    const turnPlayer = localState.players[localState.turnIndex];
    const isFinished = localState.status === 'finished';
    return {
      status: localState.status,
      autoStrike: localState.autoStrike,
      calledNumbers: localState.calledNumbers,
      lastCalled:
        localState.calledNumbers.length > 0
          ? localState.calledNumbers[localState.calledNumbers.length - 1]
          : null,
      turnPlayerId: turnPlayer ? turnPlayer.id : null,
      winnerId: localState.winnerId,
      winnerName: localState.winnerName,
      players: localState.players.map((p) => {
        const evalRes = engine.evaluateBoard(p.board, p.struckNumbers);
        const isSelf = p.id === 'human';
        return {
          id: p.id,
          name: p.name,
          isBot: p.isBot,
          struckLetters: evalRes.struckLetters,
          canClaimBingo: evalRes.canClaimBingo,
          board: isSelf || isFinished ? p.board : null,
          struckNumbers: isSelf || isFinished ? Array.from(p.struckNumbers) : null,
          completedLines: isSelf || isFinished ? evalRes.completedLines : null,
        };
      }),
    };
  }

  function localCallNumber(num) {
    if (!localState || localState.status !== 'playing') return;
    const active = localState.players[localState.turnIndex];
    if (active.id !== 'human') return;
    if (localState.calledNumbers.includes(num)) return;

    applyLocalCalledNumber(num, 'human');
    advanceLocalTurn();
    renderGameFromView(buildLocalView());
  }

  function localStrikeNumber(num) {
    if (!localState || localState.status !== 'playing') return;
    if (!localState.calledNumbers.includes(num)) return;
    const human = localState.players[0];
    human.struckNumbers.add(num);
    playSfx('strike');
    renderGameFromView(buildLocalView());
  }

  function applyLocalCalledNumber(num, callerId) {
    localState.calledNumbers.push(num);
    for (const p of localState.players) {
      if (localState.autoStrike || p.isBot || p.id === callerId) {
        p.struckNumbers.add(num);
      }
    }
    // Check if any bot hit 5/5 lines
    for (const p of localState.players) {
      if (!p.isBot) continue;
      const evalRes = engine.evaluateBoard(p.board, p.struckNumbers);
      if (evalRes.canClaimBingo && !p.bingoScheduled) {
        p.bingoScheduled = true;
        const delay = 1400 + Math.floor(Math.random() * 900);
        const timer = setTimeout(() => {
          if (!localState || localState.status !== 'playing') return;
          localState.status = 'finished';
          localState.winnerId = p.id;
          localState.winnerName = p.name;
          renderGameFromView(buildLocalView());
        }, delay);
        botTimers.push(timer);
      }
    }
  }

  function advanceLocalTurn() {
    if (!localState || localState.status !== 'playing') return;
    if (localState.calledNumbers.length >= 25) return;
    localState.turnIndex = (localState.turnIndex + 1) % localState.players.length;
    const next = localState.players[localState.turnIndex];
    if (next.isBot) {
      const t = setTimeout(() => {
        if (!localState || localState.status !== 'playing') return;
        const pick = engine.chooseBotNumber(next.board, localState.calledNumbers);
        if (pick !== null) {
          applyLocalCalledNumber(pick, next.id);
          advanceLocalTurn();
          renderGameFromView(buildLocalView());
        }
      }, 950);
      botTimers.push(t);
    }
  }

  function localClaimBingo() {
    if (!localState || localState.status !== 'playing') return;
    const human = localState.players[0];
    const evalRes = engine.evaluateBoard(human.board, human.struckNumbers);
    if (!evalRes.canClaimBingo) {
      playSfx('error');
      showToast(`Need 5 lines to claim BINGO! (${evalRes.struckLetters}/5)`);
      return;
    }
    localState.status = 'finished';
    localState.winnerId = human.id;
    localState.winnerName = human.name;
    botTimers.forEach((t) => clearTimeout(t));
    botTimers = [];
    renderGameFromView(buildLocalView());
  }

  playBotsBtn.addEventListener('click', startLocalBotsGame);

  // ================= ONLINE ROOM MODE =================
  async function apiPost(url, body) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  function connectSSE(code, playerId) {
    if (eventSource) eventSource.close();
    eventSource = new EventSource(`/api/rooms/${code}/events?playerId=${encodeURIComponent(playerId)}`);
    eventSource.onmessage = (ev) => {
      const state = JSON.parse(ev.data);
      onlineState = state;
      if (state.status === 'lobby') {
        showScreen('lobby');
        renderLobby(state);
      } else {
        showScreen('game');
        renderGameFromView(state, onlinePlayerId);
      }
    };
  }

  createRoomBtn.addEventListener('click', async () => {
    if (!ensureValidCustomBoard()) return;
    try {
      cleanupGame();
      mode = 'online';
      const data = await apiPost('/api/rooms', {
        playerName: playerNameInput.value.trim() || 'Player 1',
        maxPlayers: selectedCount,
        autoStrike,
        board: previewBoard,
      });
      onlineRoomCode = data.state.code;
      onlinePlayerId = data.playerId;
      connectSSE(onlineRoomCode, onlinePlayerId);
      showScreen('lobby');
      renderLobby(data.state);
    } catch (err) {
      showToast(err.message);
    }
  });

  joinRoomBtn.addEventListener('click', async () => {
    if (!ensureValidCustomBoard()) return;
    const code = roomCodeInput.value.trim().toUpperCase();
    if (code.length !== 4) {
      showToast('Enter a 4-letter room code');
      return;
    }
    try {
      cleanupGame();
      mode = 'online';
      const data = await apiPost(`/api/rooms/${code}/join`, {
        playerName: playerNameInput.value.trim() || 'Player',
        board: previewBoard,
      });
      onlineRoomCode = code;
      onlinePlayerId = data.playerId;
      connectSSE(onlineRoomCode, onlinePlayerId);
      showScreen('lobby');
      renderLobby(data.state);
    } catch (err) {
      showToast(err.message);
    }
  });

  copyRoomCodeBtn.addEventListener('click', async () => {
    if (!onlineRoomCode) return;
    try {
      await navigator.clipboard.writeText(onlineRoomCode);
      showToast(`Copied room code ${onlineRoomCode}`);
    } catch {
      showToast(`Room code: ${onlineRoomCode}`);
    }
  });

  function getJoinLink(code) {
    const base = serverLanUrls.length > 0 ? serverLanUrls[0] : window.location.origin;
    return `${base}/?room=${code}`;
  }

  copyJoinLinkBtn.addEventListener('click', async () => {
    if (!onlineRoomCode) return;
    const link = getJoinLink(onlineRoomCode);
    try {
      await navigator.clipboard.writeText(link);
      showToast(`Copied PC join link!`);
    } catch {
      showToast(link);
    }
  });

  lobbyShuffleBtn.addEventListener('click', async () => {
    if (!onlineRoomCode || !onlinePlayerId) return;
    try {
      await apiPost(`/api/rooms/${onlineRoomCode}/board`, {
        playerId: onlinePlayerId,
        board: engine.generateBoard(),
      });
      showToast('Board shuffled!');
    } catch (err) {
      showToast(err.message);
    }
  });

  startRoomGameBtn.addEventListener('click', async () => {
    if (!onlineRoomCode || !onlinePlayerId) return;
    try {
      await apiPost(`/api/rooms/${onlineRoomCode}/start`, { playerId: onlinePlayerId });
    } catch (err) {
      showToast(err.message);
    }
  });

  function renderLobby(state) {
    lobbyRoomCodeEl.textContent = state.code;
    if (serverLanUrls.length > 0) {
      lanShareBox.classList.remove('hidden');
      lanShareUrl.textContent = getJoinLink(state.code);
    } else {
      lanShareBox.classList.add('hidden');
    }
    lobbyPlayersList.innerHTML = '';
    for (let i = 0; i < state.maxPlayers; i++) {
      const p = state.players[i];
      const row = document.createElement('div');
      row.className = 'lobby-player-row';
      if (p) {
        row.innerHTML = `<span>${p.name} ${p.id === onlinePlayerId ? '(You)' : ''}</span><span>${
          p.isHost ? '👑 Host' : '✅ Ready'
        }</span>`;
      } else {
        row.innerHTML = `<span style="color: var(--muted)">Empty Seat (or AI Bot on start)</span><span style="color: var(--muted)">Waiting...</span>`;
      }
      lobbyPlayersList.appendChild(row);
    }
    const isHost = state.hostId === onlinePlayerId;
    startRoomGameBtn.classList.toggle('hidden', !isHost);
    waitingHostMsg.classList.toggle('hidden', isHost);
  }

  // ================= SHARED GAME RENDERER =================
  function renderGameFromView(view, selfId = 'human') {
    const selfPlayer = view.players.find((p) => p.id === selfId);
    if (!selfPlayer) return;

    // Audio / Speech cues on new called number
    if (view.calledNumbers.length > prevCalledCount && view.lastCalled !== null) {
      prevCalledCount = view.calledNumbers.length;
      playSfx('strike');
      speakNumber(view.lastCalled);
    }
    if (selfPlayer.struckLetters > prevStruckLetters && view.status === 'playing') {
      prevStruckLetters = selfPlayer.struckLetters;
      playSfx('line');
    }

    // Players Strip
    playersStrip.innerHTML = '';
    view.players.forEach((p) => {
      const pill = document.createElement('div');
      const isTurn = view.status === 'playing' && view.turnPlayerId === p.id;
      pill.className =
        'player-pill' +
        (isTurn ? ' active-turn' : '') +
        (p.id === selfId ? ' is-self' : '');

      const lettersHtml = engine.BINGO_LETTERS.map(
        (ltr, idx) => `<span class="mini-letter ${idx < p.struckLetters ? 'struck' : ''}">${ltr}</span>`
      ).join('');

      pill.innerHTML = `
        <div class="player-pill-top">
          <span>${p.isBot ? '🤖 ' : ''}${p.name}${p.id === selfId ? ' (You)' : ''}</span>
          <span>${isTurn ? '🎯 Turn' : ''}</span>
        </div>
        <div class="mini-bingo">${lettersHtml}</div>
      `;
      playersStrip.appendChild(pill);
    });

    // Turn Banner & Last Called
    const turnPlayer = view.players.find((p) => p.id === view.turnPlayerId);
    const isMyTurn = view.status === 'playing' && view.turnPlayerId === selfId;
    if (view.status === 'finished') {
      turnBanner.textContent = `🏆 ${view.winnerName} won the game!`;
      turnBanner.classList.remove('waiting');
    } else if (isMyTurn) {
      turnBanner.textContent = '🎯 Your Turn — Click any unstruck number to say & strike!';
      turnBanner.classList.remove('waiting');
    } else {
      turnBanner.textContent = `⏳ Waiting for ${turnPlayer ? turnPlayer.name : 'opponent'} to call a number...`;
      turnBanner.classList.add('waiting');
    }
    lastCalledNum.textContent = view.lastCalled !== null ? view.lastCalled : '—';

    // Vertical B-I-N-G-O
    const letterEls = verticalBingo.querySelectorAll('.bingo-letter');
    letterEls.forEach((el, idx) => {
      el.classList.toggle('struck', idx < selfPlayer.struckLetters);
    });

    // 5x5 Board
    const struckSet = new Set(selfPlayer.struckNumbers || []);
    const calledSet = new Set(view.calledNumbers);
    const lineCellSet = new Set();
    (selfPlayer.completedLines || []).forEach((line) => {
      line.cells.forEach((c) => lineCellSet.add(c));
    });

    gameBoard.innerHTML = '';
    selfPlayer.board.forEach((num, idx) => {
      const cell = document.createElement('button');
      cell.type = 'button';
      const isStruck = struckSet.has(num);
      const isCalled = calledSet.has(num);
      const inLine = lineCellSet.has(idx);

      let cls = 'cell';
      if (isStruck) cls += ' struck';
      if (inLine) cls += ' in-line';
      if (!isStruck && isCalled) cls += ' called-unmarked';
      if (view.status === 'playing' && ((isMyTurn && !isCalled) || (!isStruck && isCalled))) {
        cls += ' clickable';
      }
      cell.className = cls;
      cell.textContent = num;

      cell.addEventListener('click', () => {
        if (view.status !== 'playing') return;
        // Manual strike if already called
        if (!isStruck && isCalled) {
          if (mode === 'local') {
            localStrikeNumber(num);
          } else {
            apiPost(`/api/rooms/${onlineRoomCode}/strike`, {
              playerId: onlinePlayerId,
              number: num,
            }).catch((e) => showToast(e.message));
          }
          return;
        }
        // Call new number on your turn
        if (isMyTurn && !isCalled) {
          if (mode === 'local') {
            localCallNumber(num);
          } else {
            apiPost(`/api/rooms/${onlineRoomCode}/call`, {
              playerId: onlinePlayerId,
              number: num,
            }).catch((e) => showToast(e.message));
          }
        }
      });

      gameBoard.appendChild(cell);
    });

    // BINGO! Button
    bingoProgressText.textContent = selfPlayer.canClaimBingo
      ? 'CLICK NOW TO WIN!'
      : `${selfPlayer.struckLetters} / 5 Lines`;
    bingoClaimBtn.disabled = !(view.status === 'playing' && selfPlayer.canClaimBingo);
    bingoClaimBtn.classList.toggle('ready', view.status === 'playing' && selfPlayer.canClaimBingo);

    // Called History
    calledCountBadge.textContent = `${view.calledNumbers.length} / 25`;
    calledHistoryList.innerHTML = '';
    view.calledNumbers.forEach((n, i) => {
      const chip = document.createElement('span');
      chip.className = 'called-chip' + (i === view.calledNumbers.length - 1 ? ' latest' : '');
      chip.textContent = n;
      calledHistoryList.appendChild(chip);
    });

    // Winner Modal
    if (view.status === 'finished') {
      if (winnerModal.classList.contains('hidden')) {
        playSfx('bingo');
      }
      winnerTitle.textContent = view.winnerId === selfId ? '🎉 YOU WON BINGO!' : `🏆 ${view.winnerName} Wins!`;
      winnerSubtitle.textContent =
        view.winnerId === selfId
          ? 'You completed 5 lines, struck B-I-N-G-O, and clicked BINGO! first!'
          : `${view.winnerName} completed B-I-N-G-O and clicked the button first!`;

      finalBoardsReveal.innerHTML = '';
      view.players.forEach((p) => {
        const box = document.createElement('div');
        box.className = 'final-board-box' + (p.id === view.winnerId ? ' winner' : '');
        const pStruck = new Set(p.struckNumbers || []);
        const pLineCells = new Set();
        (p.completedLines || []).forEach((l) => l.cells.forEach((c) => pLineCells.add(c)));

        const cellsHtml = (p.board || [])
          .map((n, i) => {
            const c = pLineCells.has(i) ? 'in-line' : pStruck.has(n) ? 'struck' : '';
            return `<div class="final-mini-cell ${c}">${n}</div>`;
          })
          .join('');

        box.innerHTML = `
          <h4>${p.name} (${p.struckLetters}/5)</h4>
          <div class="final-mini-grid">${cellsHtml}</div>
        `;
        finalBoardsReveal.appendChild(box);
      });

      const canRematch = mode === 'local' || view.hostId === onlinePlayerId;
      rematchBtn.classList.toggle('hidden', !canRematch);
      winnerModal.classList.remove('hidden');
    } else {
      winnerModal.classList.add('hidden');
    }
  }

  bingoClaimBtn.addEventListener('click', () => {
    if (mode === 'local') {
      localClaimBingo();
    } else if (mode === 'online' && onlineRoomCode) {
      apiPost(`/api/rooms/${onlineRoomCode}/bingo`, { playerId: onlinePlayerId }).catch((e) =>
        showToast(e.message)
      );
    }
  });

  rematchBtn.addEventListener('click', () => {
    winnerModal.classList.add('hidden');
    prevCalledCount = 0;
    prevStruckLetters = 0;
    if (mode === 'local') {
      previewBoard = engine.generateBoard();
      startLocalBotsGame();
    } else if (mode === 'online' && onlineRoomCode) {
      apiPost(`/api/rooms/${onlineRoomCode}/rematch`, { playerId: onlinePlayerId }).catch((e) =>
        showToast(e.message)
      );
    }
  });

  // Initial Render & LAN info + ?room=CODE prefill
  renderPreviewBoard();
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  if (urlRoom) {
    roomCodeInput.value = urlRoom.trim().toUpperCase().slice(0, 4);
  }
  fetch('/api/info')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (info && Array.isArray(info.lanUrls)) {
        serverLanUrls = info.lanUrls;
      }
    })
    .catch(() => {});
})();

