import { describe, expect, it } from "vitest";

import { chooseBotAction } from "@/lib/poker/bot";
import { applyAction, startHand, validActions, type HandState } from "@/lib/poker/engine";
import { cardIndex, handCategory, scoreSeven, seededRandom, winOdds } from "@/lib/poker/odds";

const score = (cards: string) => scoreSeven(cards.split(" ").map(cardIndex));

describe("hand ranking", () => {
  it.each([
    ["As Ks Qs Js Ts 2d 3c", "Straight flush"],
    ["9h 9d 9c 9s Ah 2d 3c", "Four of a kind"],
    ["Kh Kd Kc 4s 4h 2d 3c", "Full house"],
    ["Ah 9h 7h 4h 2h Kd Qc", "Flush"],
    ["Ah 2d 3c 4s 5h Kd Qc", "Straight"],
    ["7h 7d 7c As Kh 2d 3c", "Three of a kind"],
    ["Jh Jd 4c 4s Ah 2d 8c", "Two pair"],
    ["Th Td 4c 6s Ah 2d 8c", "Pair"],
    ["Ah Jd 4c 6s 9h 2d 8c", "High card"],
  ])("%s is %s", (cards, category) => {
    expect(handCategory(cards.split(" "))).toBe(category);
  });

  it("orders hands inside a category by their kickers", () => {
    expect(score("Ah Ad Kc 7s 4h 3d 2c")).toBeGreaterThan(score("Ah Ad Qc 7s 4h 3d 2c"));
    expect(score("Kh Kd Kc 4s 4h Ad Ac")).toBeGreaterThan(score("Qh Qd Qc As Ah 2d 3c"));
    expect(score("6h 2d 3c 4s 5h Kd Qc")).toBeGreaterThan(score("Ah 2d 3c 4s 5h Kd Qc"));
  });

  it("treats the same five cards as a tie whatever the unused cards are", () => {
    expect(score("As Ks Qs Js Ts 2d 3c")).toBe(score("As Ks Qs Js Ts 9h 8h"));
  });

  it("picks the straight flush over a higher plain flush", () => {
    expect(handCategory("5s 6s 7s 8s 9s As Ks".split(" "))).toBe("Straight flush");
  });
});

describe("win odds", () => {
  it("is exact on the turn: a set against a flush draw", () => {
    const [set, draw] = winOdds({
      hands: [["7c", "7d"], ["Ah", "Kh"]],
      board: ["7h", "2h", "9s", "Jc"],
    });
    // 44 rivers, 9 hearts left. 9h and Jh pair the board and fill up the set,
    // so the draw wins with the other 7.
    expect(draw).toBeCloseTo(7 / 44, 6);
    expect(set + draw).toBeCloseTo(1, 6);
  });

  it("splits a board that plays for everyone", () => {
    const odds = winOdds({
      hands: [["2c", "3d"], ["4c", "5d"]],
      board: ["As", "Ks", "Qs", "Js", "Ts"],
    });
    expect(odds).toEqual([0.5, 0.5]);
  });

  it("keeps folded cards out of the runout", () => {
    const live = winOdds({ hands: [["Ac", "Ad"], ["Kc", "Kd"]], board: ["2s", "7h", "9c"] });
    const withDead = winOdds({
      hands: [["Ac", "Ad"], ["Kc", "Kd"]],
      board: ["2s", "7h", "9c"],
      dead: ["Kh", "Ks"],
    });
    expect(withDead[1]).toBeLessThan(live[1]);
  });

  it("samples preflop close to the known 82% for aces against kings", () => {
    const [aces] = winOdds({
      hands: [["As", "Ah"], ["Kc", "Kd"]],
      board: [],
      samples: 4000,
      random: seededRandom(7),
    });
    expect(aces).toBeGreaterThan(0.78);
    expect(aces).toBeLessThan(0.86);
  });

  it("rejects a card that appears twice", () => {
    expect(() => winOdds({ hands: [["As", "Ah"], ["As", "Kd"]], board: [] })).toThrow();
  });
});

describe("bots", () => {
  function deckWith(first: string[]): string[] {
    const rest = [..."23456789TJQKA"]
      .flatMap((rank) => [..."cdhs"].map((suit) => `${rank}${suit}`))
      .filter((card) => !first.includes(card));
    return [...first, ...rest];
  }

  it("never picks an illegal action over a full random hand", () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      const random = seededRandom(seed);
      let hand: HandState = startHand(1000, { dealerSeat: seed % 6, id: `hand-${seed}` });
      let guard = 0;
      while (!hand.completed && guard < 200) {
        const decision = chooseBotAction(hand, random);
        expect(validActions(hand).has(decision.action)).toBe(true);
        hand = applyAction(hand, decision.action, decision.amount);
        guard += 1;
      }
      expect(hand.completed).toBe(true);
    }
  });

  it("does not fold aces preflop", () => {
    // Dealer 0: seat 3 acts first. Two cards per seat are dealt in two passes.
    const holes = ["2c", "3d", "4h", "As", "8c", "9d", "7c", "8d", "Th", "Ah", "Jc", "Qd"];
    const hand = startHand(1000, { deck: deckWith(holes), dealerSeat: 0, id: "aces" });
    expect(hand.players[3].holeCards).toEqual(["As", "Ah"]);
    const decision = chooseBotAction(hand, seededRandom(3));
    expect(decision.action).not.toBe("fold");
    expect(decision.odds).toBeGreaterThan(0.3);
  });

  it("folds seven-deuce to an all-in", () => {
    // Seat i gets cards i and i + 6. Seat 3 shoves, seat 4 holds 7-2 offsuit.
    const holes = ["2c", "3d", "4h", "As", "7d", "9d", "5c", "6d", "8h", "Ah", "2s", "Qd"];
    let hand = startHand(1000, { deck: deckWith(holes), dealerSeat: 0, id: "junk" });
    hand = applyAction(hand, "allin");
    expect(hand.currentPlayerSeat).toBe(4);
    expect(hand.players[4].holeCards).toEqual(["7d", "2s"]);
    expect(chooseBotAction(hand, seededRandom(5)).action).toBe("fold");
  });
});
