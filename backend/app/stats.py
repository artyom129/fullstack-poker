"""Table statistics over saved hands.

Everything is computed from the stored, server-settled hands, so the numbers
match the hand history exactly.
"""

from collections.abc import Iterable
from typing import Any

from app.domain import Hand

VOLUNTARY_ACTIONS = {"call", "bet", "raise", "allin"}


def summarize(hands: Iterable[Hand]) -> dict[str, Any]:
    hands = list(hands)
    seats: list[dict[str, Any]] = [
        {
            "seat": seat,
            "handsWon": 0,
            "showdownsWon": 0,
            "net": 0,
            "voluntarilyPlayed": 0,
            "biggestWin": 0,
        }
        for seat in range(6)
    ]
    showdowns = 0
    biggest_pot = 0
    biggest_pot_id: str | None = None

    for hand in hands:
        showdown = hand.result.get("reason") == "showdown"
        showdowns += showdown
        pot = sum(int(player["committedTotal"]) for player in hand.players)
        if pot > biggest_pot:
            biggest_pot, biggest_pot_id = pot, str(hand.id)

        for seat in hand.result.get("winnerSeats", []):
            seats[seat]["handsWon"] += 1
            seats[seat]["showdownsWon"] += showdown
        for key, value in hand.winnings.items():
            row = seats[int(key)]
            row["net"] += value
            row["biggestWin"] = max(row["biggestWin"], value)
        for seat in _voluntary_preflop_seats(hand.actions):
            seats[seat]["voluntarilyPlayed"] += 1

    count = len(hands)
    for row in seats:
        row["vpip"] = round(row["voluntarilyPlayed"] / count, 4) if count else 0.0

    return {
        "hands": count,
        "showdowns": showdowns,
        "foldWins": count - showdowns,
        "biggestPot": biggest_pot,
        "biggestPotHandId": biggest_pot_id,
        "seats": seats,
    }


def _voluntary_preflop_seats(actions: list[dict[str, Any]]) -> set[int]:
    """Seats that put chips in before the flop by choice, blinds excluded."""
    seats: set[int] = set()
    for action in actions:
        if action.get("type") == "flop":
            break
        if action.get("type") in VOLUNTARY_ACTIONS and action.get("seat") is not None:
            seats.add(int(action["seat"]))
    return seats
