<div align="center">

# Riverline

**Six-player no-limit Hold'em: play every seat yourself or sit against five bots, watch live win odds, and let the server settle every hand**

English · [Русский](README.ru.md) · [Қазақша](README.kk.md)

![Version](https://img.shields.io/badge/version-0.2.0-d2a14d)
![Next.js](https://img.shields.io/badge/Next.js-16-111111?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-20232a?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.116-009688?logo=fastapi&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776ab?logo=python&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white)
![PokerKit](https://img.shields.io/badge/PokerKit-0.7.4-1d4636)
![Tests](https://img.shields.io/badge/tests-37%20backend%20%C2%B7%2049%20frontend%20%C2%B7%204%20e2e-4cc38a)

![Riverline on the flop, win odds on every seat](docs/screenshots/table.png)

</div>

Riverline deals six-max no-limit Texas Hold'em with blinds 20/40. You can act for every seat, or take the bottom seat and play against five bots. Each seat shows its chance to win the pot as the hand goes. When a hand ends, the browser sends it to the API. The server replays every action, settles the pots with PokerKit and keeps only the result it computed itself. Hand history, replay and per-seat stats are all read back from that stored result.

## What's new

<details open>
<summary><b>v0.2</b>: bots, live odds, table stats</summary>

<br>

- **Against bots.** A second mode puts you in the bottom seat and five bots in the others. Their cards stay face down until showdown. A bot sees only its own cards and the board, estimates how often it wins against the players still in, compares that with the price of a call and sizes bets from the pot
- **Live win odds.** Each seat has a bar with its share of the pot. On the flop and turn every remaining runout is dealt, so the number is exact. Preflop it is sampled 1,500 times. Folded cards are taken out of the deck. Against bots you see only your own odds, counted against unknown hands
- **Table stats.** A new `GET /api/stats` endpoint adds up the saved hands: result per seat, hands won, how often each seat played preflop, the biggest pot. The history panel has a Stats tab with a ranked list
- **Hand evaluator in TypeScript.** Ranks the best five of seven cards for the odds and the bots. Payouts still come only from the server
- **Tests.** 37 backend (was 34), 49 frontend (was 29), 4 end-to-end (was 3)

</details>

<details>
<summary><b>v0.1</b>: table, server settlement, history and replay</summary>

<br>

- Pots split at the commitment levels of players still in. Chips from folded players count as dead money, so a folded blind is never its own side pot
- Showdown results keep cards as `As`, `Td`, like the rest of the snapshot
- A bet or raise can be any whole amount between the minimum and the stack
- Hand ids work over plain HTTP on a LAN address
- A save retried after a lost response counts as saved
- 404, 409 and 503 use the same `{"error": {"code", "message"}}` shape
- Graphite chrome around a felt table, printed cards, chips per seat, a settlement slip, keyboard replay and a phone layout

</details>

## Screens

<table>
<tr>
<td width="50%"><img src="docs/screenshots/bots.png" alt="Against bots: your turn on the flop, bot cards face down, your odds 24%"></td>
<td width="50%"><img src="docs/screenshots/stats.png" alt="Stats tab: result per seat over 11 saved hands"></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/showdown.png" alt="Showdown settled by the server"></td>
<td width="50%"><img src="docs/screenshots/replay.png" alt="Replay of a saved hand, step by step"></td>
</tr>
</table>

<p align="center"><img src="docs/screenshots/mobile.png" alt="Phone layout with the mode switch and odds on every seat" width="220"></p>

## What you see on screen

| Area | What it does |
|---|---|
| Mode switch | Every seat: you act for all six. Against bots: you sit at the bottom, bots act after a short pause |
| Table | Felt with six seats, the dealer button, chips in front of each seat for the current street, the pot and the board |
| Win odds | A bar and a percentage on each live seat. The leader is marked in brass |
| Action bar | Fold, check, call, bet, raise and all-in for the seat to act. Illegal moves are disabled, the call and all-in buttons show the exact amount |
| Play log | Every blind and action with its amount, grouped by street with the dealt cards |
| Settlement | After showdown: each pot with its amount, winner and winning hand, plus the best five cards of every player still in |
| Hand history | Saved hands with winner, board, short action string and net result per seat |
| Stats | Result per seat over saved hands, hands won, preflop participation, biggest pot |
| Replay | Steps through blinds, actions and streets of a saved hand. Arrow keys move, Esc closes |

## How a hand travels

```mermaid
flowchart LR
    U[You or a bot acts] --> E[TypeScript engine<br/>turn order, betting, dealing]
    E --> O[Odds and bots<br/>7-card evaluator]
    E -->|hand completed| P["POST /api/hands"]
    P --> V[Replay validation<br/>blinds, turns, amounts, streets]
    V --> S[PokerKit<br/>hand ranks, main and side pots]
    S --> R[(PostgreSQL<br/>hands, JSONB snapshot)]
    R --> H["GET /api/hands"]
    R --> T["GET /api/stats"]
    H --> L[History and replay]
    T --> K[Stats per seat]
```

The frontend runs the interactive state machine: turn order, legal actions, dealing and the play log. The odds and the bots sit on top of it and never change the rules. The server decides what actually happened. It rebuilds the hand from the action list, checks every turn, amount and street transition, the cards, the chip totals and the short action string, and only then settles. A hand a bot played goes through exactly the same checks as one you played.

## Run it

```bash
docker compose up -d
```

| Service | Address |
|---|---|
| App | http://localhost:3000 |
| API | http://localhost:8000 |
| Swagger | http://localhost:8000/docs |

The backend creates its table on startup. There is no environment file, migration step or manual database setup.

## API

| Method | Path | Returns |
|---|---|---|
| `GET` | `/api/hands` | The 30 most recent hands |
| `GET` | `/api/hands/{id}` | One hand, or 404 |
| `POST` | `/api/hands` | 201 with the settled hand, 409 if the id exists, 422 with the reason if the hand is invalid |
| `GET` | `/api/stats?limit=500` | Totals per seat over the most recent saved hands |
| `GET` | `/health` | `{"status": "ok"}` |

## Tests

```bash
# backend: 37 tests and ruff
cd backend
poetry install
poetry run pytest
poetry run ruff check .

# frontend: 49 tests, eslint, tsc and a production build
cd frontend
npm ci
npm run test
npm run lint
npm run typecheck
npm run build

# end to end, with docker compose running
npx playwright install chromium
npm run test:e2e
```

The odds tests check cases you can count by hand: on the turn a set beats a flush draw on 37 of 44 rivers, and aces against kings preflop land near 82%. The bot tests play twelve seeded hands to the end and check that every move was legal. GitHub Actions runs the backend and frontend checks on every push.

## Technical decisions

| Decision | Why |
|---|---|
| Pure TypeScript engine | Poker transitions are tested without rendering React |
| Server replays the action list | The browser is trusted with interaction only, and a tampered snapshot fails at its first illegal step |
| PokerKit 0.7.4 for payouts | Settlement uses a maintained library. The browser evaluator only estimates odds and drives bots |
| Exact odds after the flop | At most 990 runouts per street, few enough to count all of them on every action |
| Seeded randomness for odds and bots | The same hand state always shows the same odds, and bot hands can be replayed in tests |
| One `hands` table with JSONB | A finished hand never changes and is always read whole. Stats are computed from it, so they always match history |
| Raw SQL in `HandRepository` | Routes hold no SQL, and the repository holds no poker rules |

The state machine, side pots and validation are described in more detail in [INTERVIEW_NOTES.md](INTERVIEW_NOTES.md).

## Author

[Koncha Artyom](https://github.com/artyom129)

Use of the code is governed by [LICENSE](LICENSE).
