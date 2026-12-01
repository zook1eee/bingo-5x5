(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BingoEngine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BINGO_LETTERS = ['B', 'I', 'N', 'G', 'O'];
  const GRID_SIZE = 5;
  const TOTAL_CELLS = 25;

  // All 12 possible 5-cell lines on a 5x5 grid (5 rows, 5 cols, 2 diagonals)
  const ALL_LINES = (() => {
    const lines = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      lines.push({
        id: `row-${r}`,
        type: 'row',
        index: r,
        cells: [r * 5, r * 5 + 1, r * 5 + 2, r * 5 + 3, r * 5 + 4],
      });
    }
    for (let c = 0; c < GRID_SIZE; c++) {
      lines.push({
        id: `col-${c}`,
        type: 'col',
        index: c,
        cells: [c, c + 5, c + 10, c + 15, c + 20],
      });
    }
    lines.push({
      id: 'diag-main',
      type: 'diag',
      index: 0,
      cells: [0, 6, 12, 18, 24],
    });
    lines.push({
      id: 'diag-anti',
      type: 'diag',
      index: 1,
      cells: [4, 8, 12, 16, 20],
    });
    return lines;
  })();

  /**
   * Generate a shuffled 5x5 board containing numbers 1..25.
   * @returns {number[]}
   */
  function generateBoard() {
    const nums = Array.from({ length: TOTAL_CELLS }, (_, i) => i + 1);
    for (let i = nums.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [nums[i], nums[j]] = [nums[j], nums[i]];
    }
    return nums;
  }

  /**
   * Validate that a board is a 25-element permutation of 1..25.
   * @param {number[]} board
   * @returns {boolean}
   */
  function validateBoard(board) {
    if (!Array.isArray(board) || board.length !== TOTAL_CELLS) return false;
    const seen = new Set();
    for (const n of board) {
      if (!Number.isInteger(n) || n < 1 || n > TOTAL_CELLS || seen.has(n)) {
        return false;
      }
      seen.add(n);
    }
    return seen.size === TOTAL_CELLS;
  }

  /**
   * Compute all completed 5-number lines for a board given a Set or Array of struck numbers.
   * @param {number[]} board
   * @param {Set<number>|number[]} struckNumbers
   * @returns {{ completedLines: Array<{id: string, type: string, index: number, cells: number[]}>, struckLetters: number, canClaimBingo: boolean }}
   */
  function evaluateBoard(board, struckNumbers) {
    const struck = struckNumbers instanceof Set ? struckNumbers : new Set(struckNumbers);
    const completedLines = [];

    for (const line of ALL_LINES) {
      let complete = true;
      for (const cellIdx of line.cells) {
        if (!struck.has(board[cellIdx])) {
          complete = false;
          break;
        }
      }
      if (complete) {
        completedLines.push(line);
      }
    }

    const struckLetters = Math.min(BINGO_LETTERS.length, completedLines.length);
    return {
      completedLines,
      struckLetters,
      canClaimBingo: struckLetters >= BINGO_LETTERS.length,
    };
  }

  /**
   * Choose the best uncalled number for an AI bot to call next.
   * Scores each uncalled cell by how close its containing lines are to completion.
   * @param {number[]} board
   * @param {Set<number>|number[]} calledNumbers
   * @returns {number|null}
   */
  function chooseBotNumber(board, calledNumbers) {
    const called = calledNumbers instanceof Set ? calledNumbers : new Set(calledNumbers);
    let bestNum = null;
    let bestScore = -1;

    for (let idx = 0; idx < TOTAL_CELLS; idx++) {
      const num = board[idx];
      if (called.has(num)) continue;

      let score = 0;
      for (const line of ALL_LINES) {
        if (!line.cells.includes(idx)) continue;
        let struckInLine = 0;
        for (const c of line.cells) {
          if (called.has(board[c])) struckInLine++;
        }
        // Exponentially prefer lines closer to completion (4/5 > 3/5 > 2/5 > 1/5 > 0/5)
        if (struckInLine === 4) score += 1000;
        else if (struckInLine === 3) score += 80;
        else if (struckInLine === 2) score += 15;
        else if (struckInLine === 1) score += 3;
        else score += 1;
      }

      // Slight random tie-breaker so bots feel natural
      score += Math.random() * 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestNum = num;
      }
    }

    return bestNum;
  }

  return {
    BINGO_LETTERS,
    GRID_SIZE,
    TOTAL_CELLS,
    ALL_LINES,
    generateBoard,
    validateBoard,
    evaluateBoard,
    chooseBotNumber,
  };
}));

