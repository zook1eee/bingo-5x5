const test = require('node:test');
const assert = require('node:assert/strict');
const { server } = require('../server.js');

test('Online 3-player (Trio) room lifecycle & BINGO win validation', async (t) => {
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  t.after(() => new Promise((resolve) => server.close(resolve)));

  const infoRes = await fetch(`${base}/api/info`);
  assert.equal(infoRes.status, 200);
  const infoData = await infoRes.json();
  assert.equal(infoData.port, port);
  assert.ok(Array.isArray(infoData.lanUrls));

  // Deterministic board 1..25 for player 1
  const orderedBoard = Array.from({ length: 25 }, (_, i) => i + 1);

  const createRes = await fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Alice', maxPlayers: 3, board: orderedBoard }),
  });
  assert.equal(createRes.status, 201);
  const { playerId: p1Id, state: roomState } = await createRes.json();
  const code = roomState.code;

  const join2 = await fetch(`${base}/api/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Bob' }),
  });
  assert.equal(join2.status, 200);
  const { playerId: p2Id } = await join2.json();

  const join3 = await fetch(`${base}/api/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerName: 'Charlie' }),
  });
  assert.equal(join3.status, 200);
  const { playerId: p3Id } = await join3.json();

  // Start game
  const startRes = await fetch(`${base}/api/rooms/${code}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: p1Id }),
  });
  assert.equal(startRes.status, 200);

  // Premature BINGO claim should fail
  const badBingo = await fetch(`${base}/api/rooms/${code}/bingo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: p1Id }),
  });
  assert.equal(badBingo.status, 400);

  // Play numbers until Alice (orderedBoard) reaches 5 lines
  const playerOrder = [p1Id, p2Id, p3Id];
  let turn = 0;
  let aliceCanBingo = false;
  for (let num = 1; num <= 25; num++) {
    const res = await fetch(`${base}/api/rooms/${code}/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: playerOrder[turn % 3], number: num }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    const alice = data.state.players.find((p) => p.id === p1Id);
    if (alice.canClaimBingo) {
      aliceCanBingo = true;
      break;
    }
    turn++;
  }
  assert.equal(aliceCanBingo, true);

  // Alice clicks BINGO! and wins
  const winRes = await fetch(`${base}/api/rooms/${code}/bingo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playerId: p1Id }),
  });
  assert.equal(winRes.status, 200);
  const winData = await winRes.json();
  assert.equal(winData.state.status, 'finished');
  assert.equal(winData.state.winnerId, p1Id);
  assert.equal(winData.state.winnerName, 'Alice');
});

