/*
  Table bots. A bot sees only its own cards and the board. It estimates how often
  it wins against the players still in the hand, compares that with the price of
  calling, and sizes bets from the pot. Decisions are plain rules on purpose, so a
  hand can be followed in the play log and reproduced with a seed.
*/

import { amountBounds, BIG_BLIND, type HandState, type PlayerAction, validActions } from "./engine";
import { type Random, winOdds } from "./odds";

export interface BotDecision {
  action: PlayerAction;
  amount?: number;
  /** Estimated share of the pot the bot wins, used for the play log and tests. */
  odds: number;
}

const SAMPLES = 400;

export function chooseBotAction(state: HandState, random: Random = Math.random): BotDecision {
  const seat = state.currentPlayerSeat;
  if (seat === null) throw new Error("No player is waiting to act");
  const player = state.players[seat];
  const available = validActions(state);
  if (!available.size) throw new Error("The current player has no legal action");

  const opponents = state.players.filter((other) => other.seat !== seat && !other.folded).length;
  const [odds] = winOdds({
    hands: [player.holeCards],
    board: state.board,
    unknownOpponents: opponents,
    samples: SAMPLES,
    random,
  });

  // 1.0 means an average hand for this many players, 2.0 twice the fair share.
  const strength = odds * (opponents + 1);
  const toCall = Math.max(0, state.currentBet - player.committedThisStreet);
  const bounds = amountBounds(state);
  const sized = (fraction: number) => {
    const raw = state.currentBet + Math.max(state.minimumRaise, (state.pot + toCall) * fraction);
    const rounded = Math.round(raw / 10) * 10;
    return Math.min(bounds.maximum, Math.max(bounds.minimum, rounded));
  };
  const aggressive: PlayerAction | null = available.has("raise")
    ? "raise"
    : available.has("bet")
      ? "bet"
      : null;
  const roll = random();

  if (toCall === 0) {
    if (aggressive && (strength > 1.6 || (strength > 1.1 && roll < 0.25) || roll < 0.06)) {
      return { action: aggressive, amount: sized(strength > 2.2 ? 0.75 : 0.5), odds };
    }
    return { action: "check", odds };
  }

  const price = toCall / (state.pot + toCall);
  const callsAllIn = toCall >= player.stack;
  if (aggressive && strength > 2.2 && roll < 0.7) {
    const amount = sized(0.75);
    if (amount >= bounds.maximum) return { action: "allin", odds };
    return { action: aggressive, amount, odds };
  }
  // Calling a whole stack asks for a real edge, not just the right price.
  const needed = callsAllIn ? Math.max(price, 1.15 / (opponents + 1)) : price * 0.95;
  if (odds >= needed || (toCall <= BIG_BLIND / 2 && strength > 0.7)) {
    return { action: callsAllIn && available.has("allin") ? "allin" : "call", odds };
  }
  return { action: "fold", odds };
}
