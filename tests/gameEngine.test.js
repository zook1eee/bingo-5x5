const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../src/gameEngine.js');

test('generateBoard creates valid permutation of 1..25', () => {
  const board = engine.generateBoard();
  assert.equal(board.length, 25);
  assert.equal(engine.validateBoard(board), true);
});

test('validateBoard rejects invalid boards', () => {
  assert.equal(engine.validateBoard([]), false);
  assert.equal(engine.validateBoard(Array(25).fill(1)), false);
  const bad = Array.from({ length: 25 }, (_, i) => i + 1);
  bad[0] = 99;
  assert.equal(engine.validateBoard(bad), false);
});

test('evaluateBoard detects rows, columns, and diagonals accurately', () => {
  const board = Array.from({ length: 25 }, (_, i) => i + 1);
  // 1st row: 1,2,3,4,5
  let res = engine.evaluateBoard(board, [1, 2, 3, 4, 5]);
  assert.equal(res.completedLines.length, 1);
  assert.equal(res.struckLetters, 1);
  assert.equal(res.canClaimBingo, false);

  // Add 1st col: 1,6,11,16,21 -> now 2 lines
  res = engine.evaluateBoard(board, [1, 2, 3, 4, 5, 6, 11, 16, 21]);
  assert.equal(res.completedLines.length, 2);
  assert.equal(res.struckLetters, 2);

  // Add main diagonal: 1,7,13,19,25 -> 3 lines
  // Add 2nd row: 6,7,8,9,10 -> 4 lines
  // Add 3rd row: 11,12,13,14,15 -> 5 lines -> BINGO ready!
  const fiveLines = [
    1, 2, 3, 4, 5,
    6, 11, 16, 21,
    7, 13, 19, 25,
    8, 9, 10,
    12, 14, 15,
  ];
  res = engine.evaluateBoard(board, fiveLines);
  assert.ok(res.completedLines.length >= 5);
  assert.equal(res.struckLetters, 5);
  assert.equal(res.canClaimBingo, true);
});

test('chooseBotNumber picks winning 5th cell when 4/5 in a line are called', () => {
  const board = Array.from({ length: 25 }, (_, i) => i + 1);
  // Row 0 has 1,2,3,4 called -> 5 should be chosen
  const called = [1, 2, 3, 4];
  const pick = engine.chooseBotNumber(board, called);
  assert.equal(pick, 5);
});

