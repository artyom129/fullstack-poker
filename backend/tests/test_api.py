from uuid import UUID

import httpx
import pytest

from app.main import app


class FakeRepository:
    def __init__(self) -> None:
        self.hands = {}

    async def create(self, hand):
        self.hands[hand.id] = hand
        return hand

    async def get(self, hand_id: UUID):
        return self.hands.get(hand_id)

    async def list_recent(self, limit: int = 30):
        return list(reversed(self.hands.values()))[:limit]


@pytest.fixture
async def client():
    app.state.repository = FakeRepository()
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://test"
    ) as test_client:
        yield test_client


async def test_post_and_get_hands(
    client: httpx.AsyncClient, fold_payload: dict
) -> None:
    response = await client.post("/api/hands", json=fold_payload)
    assert response.status_code == 201
    assert response.json()["id"] == fold_payload["id"]

    response = await client.get("/api/hands")
    assert response.status_code == 200
    assert len(response.json()) == 1
    assert response.json()[0]["shortActionSequence"] == "f f f f f"


async def test_get_hand_resource(client: httpx.AsyncClient, fold_payload: dict) -> None:
    await client.post("/api/hands", json=fold_payload)
    response = await client.get(f"/api/hands/{fold_payload['id']}")
    assert response.status_code == 200
    assert response.json()["winnings"]["2"] == 20


async def test_unknown_hand_returns_404(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/hands/00000000-0000-4000-8000-000000000099")
    assert response.status_code == 404


async def test_invalid_hand_returns_structured_422(
    client: httpx.AsyncClient,
    fold_payload: dict,
) -> None:
    fold_payload["actions"][1]["amount"] = 20
    response = await client.post("/api/hands", json=fold_payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_hand"


async def test_http_errors_use_the_documented_error_shape(
    client: httpx.AsyncClient,
) -> None:
    response = await client.get("/api/hands/00000000-0000-4000-8000-000000000099")
    assert response.json() == {
        "error": {"code": "not_found", "message": "hand not found"}
    }


async def test_duplicate_hand_returns_409_error(
    client: httpx.AsyncClient,
    fold_payload: dict,
) -> None:
    import asyncpg

    async def duplicate(hand):
        raise asyncpg.UniqueViolationError("duplicate key")

    app.state.repository.create = duplicate
    response = await client.post("/api/hands", json=fold_payload)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "hand_exists"


async def test_stats_sum_saved_hands_per_seat(
    client: httpx.AsyncClient,
    fold_payload: dict,
    showdown_payload: dict,
) -> None:
    assert (await client.post("/api/hands", json=fold_payload)).status_code == 201
    assert (await client.post("/api/hands", json=showdown_payload)).status_code == 201

    response = await client.get("/api/stats")
    assert response.status_code == 200
    stats = response.json()
    assert stats["hands"] == 2
    assert stats["showdowns"] == 1
    assert stats["foldWins"] == 1
    assert stats["biggestPot"] == 1_800
    assert stats["biggestPotHandId"] == showdown_payload["id"]

    seats = {row["seat"]: row for row in stats["seats"]}
    # Chips only move between seats, so the table nets out to zero.
    assert sum(row["net"] for row in seats.values()) == 0
    # Fold hand: the big blind takes the small blind's 20. Showdown: As5s makes
    # the wheel on 2c 3d 4h 8s 9c and takes all six 300-chip stacks.
    assert seats[0] == {
        "seat": 0,
        "handsWon": 1,
        "showdownsWon": 1,
        "net": 1_500,
        "voluntarilyPlayed": 1,
        "vpip": 0.5,
        "biggestWin": 1_500,
    }
    assert seats[1]["net"] == -320
    assert seats[2]["net"] == -280
    assert seats[2]["handsWon"] == 1
    assert seats[2]["showdownsWon"] == 0
    # Every seat shoved preflop in the second hand, so each played one of two.
    assert all(row["voluntarilyPlayed"] == 1 for row in seats.values())
    assert seats[0]["vpip"] == 0.5


async def test_stats_on_empty_history(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/stats")
    assert response.status_code == 200
    body = response.json()
    assert body["hands"] == 0
    assert body["biggestPotHandId"] is None
    assert [row["vpip"] for row in body["seats"]] == [0.0] * 6


async def test_stats_limit_is_bounded(client: httpx.AsyncClient) -> None:
    response = await client.get("/api/stats?limit=0")
    assert response.status_code == 422
