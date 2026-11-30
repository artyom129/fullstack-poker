/*
  Hand strength and win odds for the table.

  `scoreSeven` ranks the best five of seven cards as one comparable number.
  `winOdds` turns that into each player's share of the pot: exact on the flop
  and turn (every remaining runout is dealt), sampled before the flop.
*/

const RANKS = "23456789TJQKA";
const SUITS = "cdhs";
const FULL_DECK = Array.from({ length: 52 }, (_, index) => index);

export const CATEGORY_NAMES = [
  "High card",
  "Pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
] as const;

export type Random = () => number;

/** Small deterministic generator, so odds and bot decisions can be replayed in tests. */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFrom(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  }
  return hash >>> 0;
}

export function cardIndex(card: string): number {
  const rank = RANKS.indexOf(card[0]);
  const suit = SUITS.indexOf(card[1]);
  if (card.length !== 2 || rank < 0 || suit < 0) {
    throw new Error(`Unknown card ${card}`);
  }
  return rank * 4 + suit;
}

/**
 * Score of the best five-card hand among the given cards (5 to 7).
 * Higher wins, equal scores split. The category is `Math.floor(score / 16 ** 5)`.
 */
export function scoreSeven(cards: number[]): number {
  const rankCount = new Array<number>(13).fill(0);
  const suitCount = [0, 0, 0, 0];
  for (const card of cards) {
    rankCount[card >> 2] += 1;
    suitCount[card & 3] += 1;
  }

  const flushSuit = suitCount.findIndex((count) => count >= 5);
  if (flushSuit >= 0) {
    const flushRanks = new Array<number>(13).fill(0);
    for (const card of cards) {
      if ((card & 3) === flushSuit) flushRanks[card >> 2] = 1;
    }
    const straightTop = topOfStraight(flushRanks);
    if (straightTop >= 0) return encode(8, [straightTop]);
  }

  const quads: number[] = [];
  const trips: number[] = [];
  const pairs: number[] = [];
  const singles: number[] = [];
  for (let rank = 12; rank >= 0; rank -= 1) {
    const count = rankCount[rank];
    if (count === 4) quads.push(rank);
    else if (count === 3) trips.push(rank);
    else if (count === 2) pairs.push(rank);
    else if (count === 1) singles.push(rank);
  }

  if (quads.length) {
    const kicker = highest([...trips, ...pairs, ...singles]);
    return encode(7, [quads[0], kicker]);
  }
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const pairRank = Math.max(trips[1] ?? -1, pairs[0] ?? -1);
    return encode(6, [trips[0], pairRank]);
  }
  if (flushSuit >= 0) {
    const flushCards: number[] = [];
    for (let rank = 12; rank >= 0 && flushCards.length < 5; rank -= 1) {
      if (cards.some((card) => card >> 2 === rank && (card & 3) === flushSuit)) flushCards.push(rank);
    }
    return encode(5, flushCards);
  }
  const straightTop = topOfStraight(rankCount.map((count) => (count > 0 ? 1 : 0)));
  if (straightTop >= 0) return encode(4, [straightTop]);
  if (trips.length) {
    return encode(3, [trips[0], ...[...pairs, ...singles].sort((a, b) => b - a).slice(0, 2)]);
  }
  if (pairs.length >= 2) {
    const kicker = highest([...pairs.slice(2), ...singles]);
    return encode(2, [pairs[0], pairs[1], kicker]);
  }
  if (pairs.length === 1) return encode(1, [pairs[0], ...singles.slice(0, 3)]);
  return encode(0, singles.slice(0, 5));
}

export function categoryOf(score: number): string {
  return CATEGORY_NAMES[Math.floor(score / 16 ** 5)];
}

export function handCategory(cards: string[]): string {
  return categoryOf(scoreSeven(cards.map(cardIndex)));
}

export interface OddsInput {
  /** Hole cards of every player still in the hand, in seat order. */
  hands: string[][];
  board: string[];
  /** Cards known to be out of the deck, such as folded players' hole cards. */
  dead?: string[];
  /** Opponents whose cards are unknown, each dealt two random cards per sample. */
  unknownOpponents?: number;
  samples?: number;
  random?: Random;
}

/**
 * Share of the pot each listed hand wins on average, from 0 to 1. Ties count as
 * a split. When every hand is known and at most two board cards are missing,
 * all runouts are dealt and the answer is exact.
 */
export function winOdds({
  hands,
  board,
  dead = [],
  unknownOpponents = 0,
  samples = 1500,
  random = Math.random,
}: OddsInput): number[] {
  if (!hands.length) return [];
  if (board.length > 5) throw new Error("A board has at most five cards");

  const known = [...hands.flat(), ...board, ...dead].map(cardIndex);
  if (new Set(known).size !== known.length) throw new Error("The same card appears twice");
  const taken = new Set(known);
  const deck = FULL_DECK.filter((card) => !taken.has(card));
  const holes = hands.map((hand) => hand.map(cardIndex));
  const boardCards = board.map(cardIndex);
  const missing = 5 - boardCards.length;
  const shares = new Array<number>(hands.length).fill(0);

  const settle = (runout: number[], opponents: number[][]) => {
    const fullBoard = [...boardCards, ...runout];
    const scores = holes.map((hole) => scoreSeven([...hole, ...fullBoard]));
    const rival = opponents.length
      ? Math.max(...opponents.map((hole) => scoreSeven([...hole, ...fullBoard])))
      : -1;
    const best = Math.max(rival, ...scores);
    const winners = scores.filter((score) => score === best).length + (rival === best ? 1 : 0);
    scores.forEach((score, index) => {
      if (score === best) shares[index] += 1 / winners;
    });
  };

  if (unknownOpponents === 0 && missing <= 2) {
    let runouts = 0;
    if (missing === 0) {
      settle([], []);
      runouts = 1;
    } else if (missing === 1) {
      for (const card of deck) {
        settle([card], []);
        runouts += 1;
      }
    } else {
      for (let first = 0; first < deck.length; first += 1) {
        for (let second = first + 1; second < deck.length; second += 1) {
          settle([deck[first], deck[second]], []);
          runouts += 1;
        }
      }
    }
    return shares.map((share) => share / runouts);
  }

  const needed = missing + unknownOpponents * 2;
  if (needed > deck.length) throw new Error("Not enough cards left to deal");
  const pool = [...deck];
  for (let sample = 0; sample < samples; sample += 1) {
    // Partial Fisher-Yates: only the first `needed` positions are shuffled.
    for (let index = 0; index < needed; index += 1) {
      const swap = index + Math.floor(random() * (pool.length - index));
      [pool[index], pool[swap]] = [pool[swap], pool[index]];
    }
    const opponents = Array.from({ length: unknownOpponents }, (_, index) => [
      pool[missing + index * 2],
      pool[missing + index * 2 + 1],
    ]);
    settle(pool.slice(0, missing), opponents);
  }
  return shares.map((share) => share / samples);
}

function topOfStraight(present: number[]): number {
  let run = present[12] ? 1 : 0; // the ace also plays low in A-2-3-4-5
  let top = -1;
  for (let rank = 0; rank < 13; rank += 1) {
    run = present[rank] ? run + 1 : 0;
    if (run >= 5) top = rank;
  }
  return top;
}

function highest(ranks: number[]): number {
  return ranks.length ? Math.max(...ranks) : 0;
}

function encode(category: number, ranks: number[]): number {
  let score = category;
  for (let index = 0; index < 5; index += 1) {
    score = score * 16 + (ranks[index] ?? 0);
  }
  return score;
}
