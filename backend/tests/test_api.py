# ENNOVA (Alaala) – Team members: Roldan Jr. Bazares – Front End; Ranzel Jay Gobris – Lead Developer; Bart Jayson Lola – Q/A; Jallil Sultan – UI/UX Designer; Jezelle Gabion – Documentator
# Paradigm: Scripting HTTP API tests over in-memory services
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app import create_app
from app.ai.client import FakeModelClient, ModelResponse, ToolCall
from app.ai.prompts import NEUTRAL_REPLY
from app.ai.summaries import FakeSummarizer
from app.errors import AIServiceUnavailable, LETTER_OF_WISHES_DISCLAIMER
from app.extensions import db
from app.infrastructure.sql_persistence import SQLAlchemyEntryRepository
from app.infrastructure.sql_user_repository import SQLAlchemyUserRepository
from app.models.application_persistence import DiaryEntryRecord
from sqlalchemy import update


class Clock:
    def __init__(self) -> None:
        self.value = datetime(2040, 4, 30, 0, tzinfo=timezone.utc)

    def __call__(self) -> datetime:
        return self.value

    def advance(self, **kwargs) -> None:
        self.value += timedelta(**kwargs)


def build_app(
    model_client=None,
    summarizer=None,
    clock=None,
    swipl_executable=None,
):
    actual_clock = clock or Clock()
    config_overrides = {
        "TESTING": True,
        "JWT_SECRET_KEY": "j" * 32,
        "RATELIMIT_ENABLED": True,
        "APP_TIMEZONE": "Asia/Manila",
        "SQLALCHEMY_DATABASE_URI": "sqlite://",
    }
    if swipl_executable is not None:
        config_overrides["SWIPL_EXECUTABLE"] = swipl_executable
    app = create_app(
        clock=actual_clock,
        model_client=model_client,
        summarizer=summarizer or FakeSummarizer(),
        config_overrides=config_overrides,
        user_repository=SQLAlchemyUserRepository(),
        entry_repository=SQLAlchemyEntryRepository(),
    )
    # Each API test application gets its own disposable in-memory SQLite database.
    with app.app_context():
        db.create_all()
    return app, actual_clock


def register_owner(client):
    response = client.post(
        "/auth/register-owner",
        json={"username": "lola", "email": "lola@example.com", "password": "owner-password-123"},
    )
    assert response.status_code == 201
    login = client.post(
        "/auth/login",
        json={"username": "lola", "password": "owner-password-123"},
    )
    return login.get_json()["access_token"]


def test_username_availability_is_minimal_normalized_and_rate_limited():
    app, _ = build_app()
    client = app.test_client()
    assert client.get("/auth/username-availability?username=New_User").get_json() == {"available": True}
    client.post("/auth/register-owner", json={"username": " Taken ", "email": "taken@example.com", "password": "long-password-123"})
    response = client.get("/auth/username-availability?username=%20TAKEN%20")
    assert response.status_code == 200
    assert response.get_json() == {"available": False}
    assert set(response.get_json()) == {"available"}
    assert client.get("/auth/username-availability?username=ab").status_code == 400
    for _ in range(17):
        last = client.get("/auth/username-availability?username=another_name")
    assert last.status_code == 200
    assert client.get("/auth/username-availability?username=another_name").status_code == 429


def test_username_availability_rejects_invalid_characters():
    app, _ = build_app()
    response = app.test_client().get("/auth/username-availability?username=bad%20name")
    assert response.status_code == 400


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def register_another_owner(client, username):
    client.post("/auth/register-owner", json={"username": username, "email": f"{username}@example.com", "password": "owner-password-456"})
    return client.post("/auth/login", json={"username": username, "password": "owner-password-456"}).get_json()["access_token"]


def register_verified_recipient(client, owner_token, person_id, username):
    invitation = client.post(
        "/invitations",
        headers=auth(owner_token),
        json={"person_id": person_id, "expires_at": "2040-05-02T00:00:00+00:00"},
    )
    assert invitation.status_code == 201
    registered = client.post("/auth/register-beneficiary", json={
        "invitation_code": invitation.get_json()["invitation_code"],
        "username": username,
        "email": f"{username}@example.com",
        "password": "beneficiary-password-123",
    })
    assert registered.status_code == 201
    return person_id


def test_authenticated_account_search_is_minimal_bounded_and_excludes_requester():
    app, _ = build_app()
    client = app.test_client()
    owner = register_owner(client)
    register_another_owner(client, "lola_sister")
    register_another_owner(client, "lola_sibling")
    response = client.get("/accounts/search?q=lola_s", headers=auth(owner))
    assert response.status_code == 200
    assert [item["username"] for item in response.get_json()["results"]] == ["lola_sibling", "lola_sister"]
    assert all(set(item) == {"account_id", "username", "display_name"} for item in response.get_json()["results"])
    assert client.get("/accounts/search?q=lo").status_code == 401
    assert client.get("/accounts/search?q=x", headers=auth(owner)).status_code == 400


def test_letter_recipients_are_verified_owner_scoped_and_finalization_requires_confirmation():
    app, _ = build_app()
    client = app.test_client()
    owner_token = register_owner(client)
    other_owner_token = register_another_owner(client, "letter_other_owner")
    register_verified_recipient(client, owner_token, "maria", "maria_letter_recipient")
    beneficiary_token = client.post("/auth/login", json={
        "username": "maria_letter_recipient", "password": "beneficiary-password-123",
    }).get_json()["access_token"]
    beneficiary_account_id = client.get("/auth/me", headers=auth(beneficiary_token)).get_json()["account_id"]

    recipients = client.get("/auth/beneficiaries", headers=auth(owner_token))
    assert recipients.status_code == 200
    assert recipients.get_json()["results"] == [{
        "recipient_id": "maria",
        "account_id": beneficiary_account_id,
        "username": "maria_letter_recipient",
        "relationship": "beneficiary",
        "access_scope": "MENTIONED_ONLY",
    }]
    assert client.get("/auth/beneficiaries", headers=auth(other_owner_token)).get_json()["results"] == []

    base = {
        "entry_id": "letter-private",
        "kind": "letter",
        "content": "A private letter.",
        "title": "For Maria",
        "recipient_id": "maria",
        "scheduled_release_date": "2040-05-01",
    }
    assert client.post("/entries", headers=auth(owner_token), json=base).status_code == 400
    assert client.get("/entries/letter-private", headers=auth(owner_token)).status_code == 404
    unverified = {**base, "confirmed": True, "entry_id": "letter-unverified", "recipient_id": "not_a_beneficiary"}
    assert client.post("/entries", headers=auth(owner_token), json=unverified).status_code == 400

    saved = client.post("/entries", headers=auth(owner_token), json={**base, "confirmed": True})
    assert saved.status_code == 201
    assert saved.get_json()["letter_status"] == "private"
    assert saved.get_json()["recipient_id"] == "maria"
    assert saved.get_json()["scheduled_release_date"] == "2040-05-01"
    assert client.get("/entries/letter-private", headers=auth(beneficiary_token)).status_code == 403
    with app.app_context():
        owner_id = app.extensions["auth_service"].account_from_token(owner_token).owner_id
        stored = app.extensions["diary_service"].get_entry(owner_id, "letter-private")
        assert stored.entry.status == "private"


def test_account_search_caps_results_at_ten_and_supports_exact_names():
    app, _ = build_app()
    client = app.test_client()
    owner = register_owner(client)
    service = app.extensions["auth_service"]
    with app.app_context():
        for index in range(12):
            service.register_owner(f"match_{index:02d}", f"match_{index:02d}@example.com", "a-long-search-password")
    response = client.get("/accounts/search?q=match_", headers=auth(owner))
    assert response.status_code == 200 and len(response.get_json()["results"]) == 10
    exact = client.get("/accounts/search?q=match_00", headers=auth(owner))
    assert [item["username"] for item in exact.get_json()["results"]] == ["match_00"]


def test_existing_account_invitation_acceptance_links_account_without_creating_one_or_granting_access():
    app, _ = build_app()
    client = app.test_client()
    owner_token = register_owner(client)
    recipient_token = register_another_owner(client, "existing_person")
    recipient = client.get("/auth/me", headers=auth(recipient_token)).get_json()
    with app.app_context():
        before = app.extensions["auth_service"]._repository.get_by_username("existing_person")
    found = client.get("/accounts/search?q=EXISTING", headers=auth(owner_token)).get_json()["results"]
    assert len(found) == 1 and found[0]["account_id"] == recipient["account_id"]
    sent = client.post("/invitations/existing", headers=auth(owner_token), json={"account_id": recipient["account_id"], "relationship": "daughter"})
    assert sent.status_code == 201
    invitation = sent.get_json()
    assert client.post("/invitations/existing", headers=auth(owner_token), json={"account_id": recipient["account_id"], "relationship": "daughter"}).status_code == 400
    pending = client.get("/invitations/incoming", headers=auth(recipient_token)).get_json()["results"]
    assert pending[0]["status"] == "pending"
    accepted = client.post(f"/invitations/{invitation['invitation_id']}/accept", headers=auth(recipient_token), json={})
    assert accepted.get_json()["status"] == "accepted"
    with app.app_context():
        assert app.extensions["auth_service"]._repository.get_by_username("existing_person") == before
        linked = app.extensions["auth_service"]._repository.list_relationships_for_account(recipient["account_id"])
    assert len(linked) == 1 and linked[0].relationship == "daughter"
    denied = client.post("/ask", headers=auth(recipient_token), json={"question": "What is in the diary?", "owner_id": linked[0].owner_id})
    assert denied.status_code == 200 and denied.get_json()["answer"] == NEUTRAL_REPLY
    assert client.post(f"/invitations/{invitation['invitation_id']}/accept", headers=auth(recipient_token), json={}).status_code == 400


def test_existing_account_invitation_decline_and_wrong_recipient_are_rejected():
    app, _ = build_app()
    client = app.test_client()
    owner_token = register_owner(client)
    recipient_token = register_another_owner(client, "invite_target")
    stranger_token = register_another_owner(client, "invite_stranger")
    target = client.get("/auth/me", headers=auth(recipient_token)).get_json()
    invitation = client.post("/invitations/existing", headers=auth(owner_token), json={"account_id": target["account_id"], "relationship": "sister"}).get_json()
    path = f"/invitations/{invitation['invitation_id']}/decline"
    assert client.post(path, headers=auth(stranger_token), json={}).status_code == 400
    assert client.post(path, headers=auth(recipient_token), json={}).get_json()["status"] == "declined"
    with app.app_context():
        assert app.extensions["auth_service"]._repository.list_relationships_for_account(target["account_id"]) == ()


def test_factory_starts_without_provider_and_ask_is_neutral():
    app, _ = build_app()
    client = app.test_client()
    token = register_owner(client)

    assert client.post(
        "/ask", headers=auth(token), json={"question": "Anything?"}
    ).get_json()["answer"] == NEUTRAL_REPLY


def test_owner_entry_is_saved_and_summary_failure_does_not_change_response():
    class FailingSummarizer:
        def summarize(self, record):
            raise AIServiceUnavailable({"reason": "summary_failed"})

    app, _ = build_app(summarizer=FailingSummarizer())
    client = app.test_client()
    token = register_owner(client)
    response = client.post(
        "/entries",
        headers=auth(token),
        json={
            "entry_id": "family-1",
            "kind": "diary",
            "content": "Family dinner #family",
        },
    )

    assert response.status_code == 201
    assert client.get("/entries", headers=auth(token)).get_json()["entries"]
    assert "summary" not in response.get_json()


def test_entry_writing_modes_return_separate_results_and_keep_original_unchanged():
    model = FakeModelClient((
        ModelResponse('{"content":"  A line\\nwith exact spacing  ","suggestions":[]}'),
        ModelResponse('{"content":"word word","suggestions":["Consider avoiding the repeated word."]}'),
    ))
    app, _ = build_app(model_client=model)
    client = app.test_client()
    token = register_owner(client)
    original = "  A line\r\nwith exact spacing  "
    verbatim = client.post("/entries", headers=auth(token), json={
        "entry_id": "mode-verbatim", "kind": "diary", "content": original,
        "writing_mode": "verbatim",
    })
    assert verbatim.status_code == 201
    assert verbatim.get_json()["processed_content"] == original
    light_fix = client.post("/entries", headers=auth(token), json={
        "entry_id": "mode-light", "kind": "diary", "content": original,
        "writing_mode": "light_fix",
    })
    assert light_fix.status_code == 201
    assert light_fix.get_json()["processed_content"] == "  A line\nwith exact spacing  "
    review = client.post("/entries", headers=auth(token), json={
        "entry_id": "mode-review", "kind": "diary", "content": "word word",
        "writing_mode": "review",
    })
    assert review.status_code == 201
    assert review.get_json()["processed_content"] == "word word"
    assert review.get_json()["suggestions"]
    assert client.get("/entries/mode-light", headers=auth(token)).get_json()["content"] == original


def test_light_fix_preview_does_not_save_and_confirmation_persists_original_and_derived_text():
    model = FakeModelClient((ModelResponse('{"content":"A corrected note.","suggestions":[]}'),))
    app, _ = build_app(model_client=model)
    client = app.test_client()
    token = register_owner(client)
    original = "  teh original note  "

    preview = client.post("/writing-mode-preview", headers=auth(token), json={"content": original})
    assert preview.status_code == 200
    assert preview.get_json() == {"writing_mode": "light_fix", "processed_content": "A corrected note."}
    assert client.get("/entries", headers=auth(token)).get_json()["entries"] == []

    saved = client.post("/entries", headers=auth(token), json={
        "entry_id": "confirmed-light-fix", "kind": "diary", "content": original,
        "writing_mode": "light_fix", "processed_content": preview.get_json()["processed_content"],
    })
    assert saved.status_code == 201
    assert saved.get_json()["processed_content"] == "A corrected note."

    detail = client.get("/entries/confirmed-light-fix", headers=auth(token)).get_json()
    assert detail["content"] == original
    assert detail["writing_mode"] == "light_fix"
    assert detail["processed_content"] == "A corrected note."


def test_light_fix_preview_failure_does_not_create_an_entry():
    app, _ = build_app(model_client=FakeModelClient(()))
    client = app.test_client()
    token = register_owner(client)
    failed = client.post("/writing-mode-preview", headers=auth(token), json={"content": "Original text."})
    assert failed.status_code == 503
    assert client.get("/entries", headers=auth(token)).get_json()["entries"] == []


def test_review_api_persists_and_enforces_one_way_owner_scoped_resolution():
    model = FakeModelClient((ModelResponse('{"content":"Proposed text.","suggestions":["Fix punctuation."]}'),))
    app, _ = build_app(model_client=model)
    client = app.test_client()
    owner_token = register_owner(client)
    other_token = register_another_owner(client, "review_other")
    created = client.post("/entries", headers=auth(owner_token), json={
        "entry_id": "review-api", "kind": "diary", "content": "Original text.", "writing_mode": "review",
    })
    assert created.status_code == 201
    body = created.get_json()
    review_id = body["review_id"]
    assert body["pending"] is True and body["processed_content"] == "Proposed text."
    assert model.prompts
    with app.app_context():
        db.session.remove()
    retrieved = client.get(f"/writing-reviews/{review_id}", headers=auth(owner_token))
    assert retrieved.status_code == 200
    assert retrieved.get_json()["status"] == "pending"
    assert retrieved.get_json()["entry_id"] == "review-api"
    assert client.get(f"/writing-reviews/{review_id}", headers=auth(other_token)).status_code == 404
    assert client.post(f"/writing-reviews/{review_id}/accept", headers=auth(other_token), json={"owner_id": "owner"}).status_code == 404
    assert client.post(f"/writing-reviews/{review_id}/reject", headers=auth(other_token)).status_code == 404

    with app.app_context():
        source_before = app.extensions["diary_service"].get_entry(
            app.extensions["auth_service"].account_from_token(owner_token).owner_id, "review-api")
    accepted = client.post(f"/writing-reviews/{review_id}/accept", headers=auth(owner_token), json={"content": "Attacker supplied"})
    assert accepted.status_code == 200
    accepted_body = accepted.get_json()
    assert accepted_body["content"] == "Proposed text."
    assert accepted_body["derived_version_id"]
    versions = client.get("/entries/review-api/derived-versions", headers=auth(owner_token)).get_json()["versions"]
    assert len(versions) == 1 and versions[0]["content"] == "Proposed text."
    assert client.post(f"/writing-reviews/{review_id}/accept", headers=auth(owner_token)).status_code == 400
    assert client.post(f"/writing-reviews/{review_id}/reject", headers=auth(owner_token)).status_code == 400
    with app.app_context():
        owner_id = app.extensions["auth_service"].account_from_token(owner_token).owner_id
        source_after = app.extensions["diary_service"].get_entry(owner_id, "review-api")
    assert source_after.entry.original_content == source_before.entry.original_content
    assert source_after.chain_entry.digest == source_before.chain_entry.digest


def test_review_rejection_and_stale_digest_and_provider_failure():
    response = ModelResponse('{"content":"Proposal","suggestions":[]}')
    app, _ = build_app(model_client=FakeModelClient((response, response)))
    client = app.test_client()
    token = register_owner(client)
    for entry_id in ("rejected-review", "stale-review"):
        created = client.post("/entries", headers=auth(token), json={
            "entry_id": entry_id, "kind": "diary", "content": "Original", "writing_mode": "review",
        })
        assert created.status_code == 201
        review_id = created.get_json()["review_id"]
        if entry_id == "rejected-review":
            assert client.post(f"/writing-reviews/{review_id}/reject", headers=auth(token)).status_code == 200
            assert client.post(f"/writing-reviews/{review_id}/reject", headers=auth(token)).status_code == 400
            assert client.post(f"/writing-reviews/{review_id}/accept", headers=auth(token)).status_code == 400
        else:
            with app.app_context():
                owner_id = app.extensions["auth_service"].account_from_token(token).owner_id
                db.session.execute(update(DiaryEntryRecord).where(
                    DiaryEntryRecord.owner_id == owner_id,
                    DiaryEntryRecord.entry_id == entry_id).values(digest="stale"))
                db.session.commit()
            assert client.post(f"/writing-reviews/{review_id}/accept", headers=auth(token)).status_code == 400

    failing_app, _ = build_app(model_client=FakeModelClient(()))
    failing_client = failing_app.test_client()
    failing_token = register_owner(failing_client)
    failure = failing_client.post("/entries", headers=auth(failing_token), json={
        "entry_id": "provider-fails", "kind": "diary", "content": "Still saved", "writing_mode": "review",
    })
    assert failure.status_code == 503
    assert failing_client.get("/entries/provider-fails", headers=auth(failing_token)).get_json()["content"] == "Still saved"


def test_retry_writing_mode_processes_saved_entry_idempotently_and_is_owner_scoped():
    app, _ = build_app(model_client=FakeModelClient((
        ModelResponse('{"content":"Fixed once.","suggestions":[]}'),
        ModelResponse('{"content":"Review proposal.","suggestions":["Check wording."]}'),
    )))
    client = app.test_client()
    token = register_owner(client)
    other = register_another_owner(client, "retry_other")
    created = client.post("/entries", headers=auth(token), json={
        "entry_id": "retry-entry", "kind": "diary", "content": "Original text.",
        "writing_mode": "verbatim",
    })
    assert created.status_code == 201
    original = client.get("/entries/retry-entry", headers=auth(token)).get_json()
    fixed = client.post("/entries/retry-entry/writing-mode", headers=auth(token), json={"writing_mode": "light_fix"})
    assert fixed.status_code == 200 and fixed.get_json()["derived_version_id"]
    repeated = client.post("/entries/retry-entry/writing-mode", headers=auth(token), json={"writing_mode": "light_fix"})
    assert repeated.get_json()["derived_version_id"] == fixed.get_json()["derived_version_id"]
    assert len(client.get("/entries/retry-entry/derived-versions", headers=auth(token)).get_json()["versions"]) == 1
    review = client.post("/entries/retry-entry/writing-mode", headers=auth(token), json={"writing_mode": "review"})
    assert review.status_code == 200 and review.get_json()["pending"]
    repeated_review = client.post("/entries/retry-entry/writing-mode", headers=auth(token), json={"writing_mode": "review"})
    assert repeated_review.get_json()["review_id"] == review.get_json()["review_id"]
    assert client.post("/entries/retry-entry/writing-mode", headers=auth(other), json={"writing_mode": "review"}).status_code == 404
    assert client.post("/entries/missing/writing-mode", headers=auth(token), json={"writing_mode": "review"}).status_code == 404
    assert client.post("/entries/retry-entry/writing-mode", headers=auth(token), json={"writing_mode": "verbatim"}).status_code == 400
    current = client.get("/entries/retry-entry", headers=auth(token)).get_json()
    assert current["content"] == original["content"]
    with app.app_context():
        owner_id = app.extensions["auth_service"].account_from_token(token).owner_id
        assert app.extensions["diary_service"].get_entry(owner_id, "retry-entry").chain_entry.digest == original["digest"]


def test_failed_writing_processing_can_retry_without_recreating_original():
    app, _ = build_app(model_client=FakeModelClient((ModelResponse("not json"),
        ModelResponse('{"content":"Recovered.","suggestions":[]}'))))
    client = app.test_client()
    token = register_owner(client)
    failed = client.post("/entries", headers=auth(token), json={
        "entry_id": "retry-after-failure", "kind": "diary", "content": "Never changed.",
        "writing_mode": "light_fix",
    })
    assert failed.status_code == 503
    detail = client.get("/entries/retry-after-failure", headers=auth(token)).get_json()
    retry = client.post("/entries/retry-after-failure/writing-mode", headers=auth(token), json={"writing_mode": "light_fix"})
    assert retry.status_code == 200 and retry.get_json()["processed_content"] == "Recovered."
    assert client.get("/entries/retry-after-failure", headers=auth(token)).get_json()["content"] == detail["content"]


def test_entry_mentions_are_existing_account_ids_hash_bound_and_do_not_create_relationships():
    app, _ = build_app()
    client = app.test_client()
    owner_token = register_owner(client)
    unrelated_token = register_another_owner(client, "mentioned_account")
    owner = client.get("/auth/me", headers=auth(owner_token)).get_json()
    register_verified_recipient(client, owner_token, "maria", "linked_mentioned_account")
    target = client.get("/auth/beneficiaries", headers=auth(owner_token)).get_json()["results"][0]
    response = client.post("/entries", headers=auth(owner_token), json={
        "entry_id": "mentioned-entry", "kind": "diary", "content": "A private note.",
        "mentioned_account_ids": [target["account_id"]],
    })
    assert response.status_code == 201
    assert response.get_json()["mentioned_account_ids"] == [target["account_id"]]
    detail = client.get("/entries/mentioned-entry", headers=auth(owner_token))
    assert detail.status_code == 200
    assert detail.get_json()["mentioned_account_ids"] == [target["account_id"]]
    with app.app_context():
        record = app.extensions["diary_service"].get_entry(owner["account_id"], "mentioned-entry")
    assert record.mentioned_account_ids == (target["account_id"],)
    assert ("mentioned_account_id", target["account_id"]) in record.chain_entry.entry.metadata
    with app.app_context():
        links = app.extensions["auth_service"]._repository.list_relationships_for_owner(owner["account_id"])
        assert tuple(link.account_id for link in links) == (target["account_id"],)
    denied = client.post("/ask", headers=auth(unrelated_token), json={
        "owner_id": owner["account_id"], "question": "What does the note say?",
    })
    assert denied.status_code == 403
    unrelated = client.get("/auth/me", headers=auth(unrelated_token)).get_json()
    for invalid in (["unknown-account"], [target["account_id"], target["account_id"]], [owner["account_id"]], [unrelated["account_id"]]):
        rejected = client.post("/entries", headers=auth(owner_token), json={
            "entry_id": "invalid-mention", "kind": "diary", "content": "A private note.",
            "mentioned_account_ids": invalid,
        })
        assert rejected.status_code == 400


def test_owner_entry_detail_returns_original_content_and_supported_letter_metadata():
    app, _ = build_app()
    client = app.test_client()
    token = register_owner(client)
    register_verified_recipient(client, token, "maria", "maria_for_detail")
    diary_content = "My exact original diary text, with punctuation! #family"
    client.post("/entries", headers=auth(token), json={
        "entry_id": "original-diary", "kind": "diary", "content": diary_content,
        "title": "A real diary title",
    })
    client.post("/entries", headers=auth(token), json={
        "entry_id": "original-letter", "kind": "letter", "content": "Original letter words.",
        "title": "Letter title", "recipient_id": "maria", "scheduled_release_date": "2040-05-01", "confirmed": True,
    })

    listing = client.get("/entries", headers=auth(token)).get_json()["entries"]
    assert all("content" not in item for item in listing)
    diary_listing = next(item for item in listing if item["entry_id"] == "original-diary")
    assert diary_listing["title"] == "A real diary title"
    assert diary_listing["preview"] == diary_content
    diary = client.get("/entries/original-diary", headers=auth(token))
    assert diary.status_code == 200
    assert diary.get_json()["content"] == diary_content
    assert diary.get_json()["title"] == "A real diary title"
    assert diary.get_json()["topics"] == ["family"]
    letter = client.get("/entries/original-letter", headers=auth(token))
    assert letter.status_code == 200
    assert letter.get_json()["content"] == "Original letter words."
    assert letter.get_json()["title"] == "Letter title"
    assert letter.get_json()["recipient"] == "maria"
    assert letter.get_json()["recipient_id"] == "maria"
    assert letter.get_json()["release_date"] == "2040-05-01"
    assert letter.get_json()["scheduled_release_date"] == "2040-05-01"
    assert letter.get_json()["letter_status"] == "private"


def test_owner_entry_detail_requires_auth_and_hides_missing_or_other_owner_entries():
    app, _ = build_app()
    client = app.test_client()
    first_owner = register_owner(client)
    client.post("/entries", headers=auth(first_owner), json={
        "entry_id": "private-entry", "kind": "diary", "content": "Secret original text.",
    })
    second_owner = register_another_owner(client, "other_owner")

    assert client.get("/entries/private-entry").status_code == 401
    assert client.get("/entries/private-entry", headers=auth(second_owner)).status_code == 404
    assert client.get("/entries/does-not-exist", headers=auth(first_owner)).status_code == 404

    code = client.post("/invitations", headers=auth(first_owner), json={
        "person_id": "maria", "expires_at": "2040-05-01T00:00:00+00:00",
    }).get_json()["invitation_code"]
    client.post("/auth/register-beneficiary", json={
        "invitation_code": code, "username": "maria", "email": "maria@example.com",
        "password": "beneficiary-password-123",
    })
    beneficiary = client.post("/auth/login", json={
        "username": "maria", "password": "beneficiary-password-123",
    }).get_json()["access_token"]
    assert client.get("/entries/private-entry", headers=auth(beneficiary)).status_code == 403


def test_letter_disclaimer_is_single_definition_and_omitted_for_diary_entries():
    app, _ = build_app()
    client = app.test_client()
    token = register_owner(client)
    register_verified_recipient(client, token, "maria", "maria_for_disclaimer")

    diary = client.post(
        "/entries",
        headers=auth(token),
        json={
            "entry_id": "diary-1",
            "kind": "diary",
            "content": "A fictional diary entry.",
        },
    )
    letter = client.post(
        "/entries",
        headers=auth(token),
        json={
            "entry_id": "letter-1",
            "kind": "letter",
            "content": "A fictional letter.",
            "title": "A fictional letter title",
            "recipient_id": "maria",
            "scheduled_release_date": "2040-05-01",
            "confirmed": True,
        },
    )
    listed = client.get("/entries", headers=auth(token)).get_json()["entries"]

    assert diary.status_code == 201
    assert "disclaimer" not in diary.get_json()
    assert letter.status_code == 201
    assert letter.get_json()["disclaimer"] == LETTER_OF_WISHES_DISCLAIMER
    assert next(
        item for item in listed if item["entry_id"] == "diary-1"
    ).get("disclaimer") is None
    assert next(
        item for item in listed if item["entry_id"] == "letter-1"
    )["disclaimer"] == LETTER_OF_WISHES_DISCLAIMER


def test_bearer_auth_has_same_body_shape_for_401_and_403():
    app, _ = build_app()
    client = app.test_client()

    missing = client.get("/entries")
    owner_token = register_owner(client)
    beneficiary_token = None
    invitation = client.post(
        "/invitations",
        headers=auth(owner_token),
        json={
            "person_id": "maria",
            "expires_at": "2040-05-01T00:00:00+00:00",
        },
    ).get_json()["invitation_code"]
    beneficiary = client.post(
        "/auth/register-beneficiary",
        json={
            "invitation_code": invitation,
            "username": "adam_jr",
            "email": "adam@example.com",
            "password": "beneficiary-password-123",
        },
    )
    assert beneficiary.status_code == 201
    beneficiary_token = client.post(
        "/auth/login",
        json={"username": "adam_jr", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    forbidden = client.post(
        "/entries",
        headers=auth(beneficiary_token),
        json={"entry_id": "x", "kind": "diary", "content": "x"},
    )

    assert set(missing.get_json()) == set(forbidden.get_json())
    assert missing.status_code == 401
    assert forbidden.status_code == 403


def test_policy_syntax_error_is_located_and_rejected():
    app, _ = build_app()
    client = app.test_client()
    token = register_owner(client)

    response = client.put(
        "/policy",
        headers=auth(token),
        json={"source": "protocol maria:\n    may read summary\n"},
    )

    assert response.status_code == 400
    assert {"line", "column", "message", "code"} <= response.get_json().keys()
    with app.app_context():
        assert app.extensions["api_state"].active_policy(
            app.extensions["auth_service"].account_from_token(token).owner_id
        ) is None


def test_maria_http_scenario_release_boundary_and_nora_neutral(swipl_executable):
    model = FakeModelClient(
        (
            ModelResponse(
                "",
                tool_calls=(ToolCall("search_entries", {"query": "family"}),),
            ),
            ModelResponse("Family answer.", ("family-1",)),
            ModelResponse(
                "",
                tool_calls=(
                    ToolCall("get_letter", {"title": "To my daughter"}),
                ),
            ),
            ModelResponse("A message for Maria.", ("letter-1",)),
        )
    )
    clock = Clock()
    app, _ = build_app(
        model_client=model,
        clock=clock,
        swipl_executable=swipl_executable,
    )
    client = app.test_client()
    owner_token = register_owner(client)
    register_verified_recipient(client, owner_token, "maria", "adam_jr")
    maria_account_id = client.get("/auth/beneficiaries", headers=auth(owner_token)).get_json()["results"][0]["account_id"]
    client.post(
        "/entries",
        headers=auth(owner_token),
        json={
            "entry_id": "family-1",
            "kind": "diary",
            "content": "Family dinner #family",
            "mentioned_account_ids": [maria_account_id],
        },
    )
    client.post(
        "/entries",
        headers=auth(owner_token),
        json={
            "entry_id": "letter-1",
            "kind": "letter",
            "content": "A message for Maria.",
            "title": "To my daughter",
            "recipient_id": "maria",
            "scheduled_release_date": "2040-05-01",
            "confirmed": True,
        },
    )
    policy = (
        "protocol maria:\n"
        '    may read summary of entries tagged "family"\n'
        'release letter "To my daughter" to maria when date >= 2040-05-01\n'
    )
    assert client.put(
        "/policy", headers=auth(owner_token), json={"source": policy}
    ).status_code == 201
    nora_code = client.post(
        "/invitations",
        headers=auth(owner_token),
        json={
            "person_id": "nora",
            "expires_at": "2040-05-02T00:00:00+00:00",
        },
    ).get_json()["invitation_code"]
    maria_token = client.post(
        "/auth/login",
        json={"username": "adam_jr", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    assert client.post(
        "/death-trigger",
        headers=auth(owner_token),
        json={
            "password": "owner-password-123",
            "confirmation": "I CONFIRM DEATH TRIGGER",
        },
    ).status_code == 200
    summary = client.post(
        "/ask",
        headers=auth(maria_token),
        json={"question": "What did he write about family?"},
    )
    assert summary.status_code == 200
    assert summary.get_json()["citations"] == [
        {"entry_id": "family-1", "date": "2040-04-30"}
    ]
    before = client.post(
        "/ask",
        headers=auth(maria_token),
        json={"question": 'Show me "To my daughter".'},
    )
    assert before.get_json()["answer"] == NEUTRAL_REPLY
    assert "disclaimer" not in before.get_json()
    assert len(model.prompts) == 2
    clock.advance(days=1)
    maria_token = client.post(
        "/auth/login",
        json={"username": "adam_jr", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    after = client.post(
        "/ask",
        headers=auth(maria_token),
        json={"question": 'Show me "To my daughter".'},
    )
    after_body = after.get_json()
    assert after.status_code == 200 and "A message for Maria." in after_body.get(
        "answer", ""
    ), (after.status_code, after_body)
    assert after_body["disclaimer"] == LETTER_OF_WISHES_DISCLAIMER
    nora_registration = client.post(
        "/auth/register-beneficiary",
        json={
            "invitation_code": nora_code,
            "username": "nora_user",
            "email": "nora@example.com",
            "password": "nora-password-123",
        },
    )
    assert nora_registration.status_code == 201
    nora_token = client.post(
        "/auth/login",
        json={"username": "nora_user", "password": "nora-password-123"},
    ).get_json()["access_token"]
    nora = client.post(
        "/ask",
        headers=auth(nora_token),
        json={"question": "What did he write about family?"},
    )
    assert nora.status_code == 200
    assert nora.get_json() == {"answer": NEUTRAL_REPLY, "citations": []}
    owner_token = client.post(
        "/auth/login",
        json={"username": "lola", "password": "owner-password-123"},
    ).get_json()["access_token"]
    assert client.post(
        "/death-trigger",
        headers=auth(owner_token),
        json={
            "password": "owner-password-123",
            "confirmation": "I CONFIRM DEATH TRIGGER",
        },
    ).status_code == 200
    assert client.post(
        "/invitations",
        headers=auth(owner_token),
        json={
            "person_id": "late",
            "expires_at": "2040-05-02T00:00:00+00:00",
        },
    ).status_code == 403


def test_duplicate_entry_and_question_length_are_safe_errors():
    app, _ = build_app()
    client = app.test_client()
    token = register_owner(client)
    payload = {"entry_id": "same", "kind": "diary", "content": "entry"}
    assert client.post("/entries", headers=auth(token), json=payload).status_code == 201
    duplicate = client.post("/entries", headers=auth(token), json=payload)
    assert duplicate.status_code == 409
    long_question = client.post(
        "/ask",
        headers=auth(token),
        json={"question": "x" * 2001},
    )
    assert long_question.status_code == 400


def test_security_headers_and_unknown_route():
    app, _ = build_app()
    response = app.test_client().get("/missing")

    assert response.status_code == 404
    assert response.headers["Cache-Control"] == "no-store"
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert "Server" not in response.headers


def test_tiny_login_limit_can_be_reset():
    app, _ = build_app()
    app.extensions["limiter"].reset()


def test_owner_can_read_change_and_freeze_beneficiary_access_scope():
    app, _ = build_app()
    client = app.test_client()
    owner_token = register_owner(client)
    register_verified_recipient(client, owner_token, "maria", "scope_maria")
    relationship = client.get("/auth/beneficiaries", headers=auth(owner_token)).get_json()["results"][0]
    assert relationship["access_scope"] == "MENTIONED_ONLY"
    account_id = relationship["account_id"]
    updated = client.put(
        f"/beneficiaries/{account_id}/access-scope",
        headers=auth(owner_token), json={"access_scope": "ALL_ENTRIES"},
    )
    assert updated.status_code == 200
    assert updated.get_json()["access_scope"] == "ALL_ENTRIES"
    assert client.get("/auth/beneficiaries", headers=auth(owner_token)).get_json()["results"][0]["access_scope"] == "ALL_ENTRIES"
    assert client.put(
        "/beneficiaries/not-this-owner/access-scope",
        headers=auth(owner_token), json={"access_scope": "MENTIONED_ONLY"},
    ).status_code == 400
    assert client.post("/death-trigger", headers=auth(owner_token), json={
        "password": "owner-password-123", "confirmation": "I CONFIRM DEATH TRIGGER",
    }).status_code == 200
    assert client.put(
        f"/beneficiaries/{account_id}/access-scope",
        headers=auth(owner_token), json={"access_scope": "MENTIONED_ONLY"},
    ).status_code == 403


def test_selected_access_scope_is_saved_from_invitation_through_acceptance():
    app, _ = build_app()
    client = app.test_client()
    owner_token = register_owner(client)
    beneficiary_token = register_another_owner(client, "invited_existing_beneficiary")
    beneficiary_id = client.get("/auth/me", headers=auth(beneficiary_token)).get_json()["account_id"]
    invitation = client.post("/invitations/existing", headers=auth(owner_token), json={
        "account_id": beneficiary_id, "relationship": "Daughter", "access_scope": "ALL_ENTRIES",
    })
    assert invitation.status_code == 201
    assert invitation.get_json()["access_scope"] == "ALL_ENTRIES"
    assert client.post(f"/invitations/{invitation.get_json()['invitation_id']}/accept", headers=auth(beneficiary_token), json={}).status_code == 200
    accepted = client.get("/auth/beneficiaries", headers=auth(owner_token)).get_json()["results"]
    assert len(accepted) == 1
    assert accepted[0]["access_scope"] == "ALL_ENTRIES"
    app.config["RATELIMIT_HEADERS_ENABLED"] = True
    client = app.test_client()
    for _ in range(5):
        client.post(
            "/auth/login",
            json={"username": "lola", "password": "wrong-password-123"},
        )
    assert client.post(
        "/auth/login",
        json={"username": "lola", "password": "wrong-password-123"},
    ).status_code == 429
    app.extensions["limiter"].reset()


def _released_letter_fixture(swipl_executable=None):
    app, clock = build_app(swipl_executable=swipl_executable)
    client = app.test_client()
    owner_token = register_owner(client)
    register_verified_recipient(client, owner_token, "maria", "inbox_maria")
    register_verified_recipient(client, owner_token, "nora", "inbox_nora")
    maria_token = client.post(
        "/auth/login",
        json={"username": "inbox_maria", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    nora_token = client.post(
        "/auth/login",
        json={"username": "inbox_nora", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    owner_id = client.get("/auth/me", headers=auth(owner_token)).get_json()["account_id"]
    maria = client.get("/auth/me", headers=auth(maria_token)).get_json()
    return app, clock, client, owner_token, owner_id, maria_token, maria, nora_token


def test_released_letter_inbox_is_date_recipient_policy_and_read_gated():
    app, clock, client, owner_token, owner_id, maria_token, _maria, nora_token = _released_letter_fixture()
    unrelated_token = register_another_owner(client, "inbox_unrelated")
    original = "Dear Maria,\n\nKeep this memory close.\n\nWith love,\nLola."
    for entry_id, title, content in (
        ("letter-maria", "For Maria", original),
        ("letter-denied", "Private Note", "Never share this #blocked note."),
    ):
        saved = client.post("/entries", headers=auth(owner_token), json={
            "entry_id": entry_id,
            "kind": "letter",
            "content": content,
            "title": title,
            "recipient_id": "maria",
            "scheduled_release_date": "2040-05-01",
            "confirmed": True,
        })
        assert saved.status_code == 201
    policy = (
        "protocol maria:\n"
        '    may not read verbatim of entries tagged "blocked"\n'
        'release letter "For Maria" to maria when date >= 2040-05-01\n'
        'release letter "Private Note" to maria when date >= 2040-05-01\n'
    )
    assert client.put(
        "/policy", headers=auth(owner_token), json={"source": policy}
    ).status_code == 201
    assert client.post("/death-trigger", headers=auth(owner_token), json={
        "password": "owner-password-123",
        "confirmation": "I CONFIRM DEATH TRIGGER",
    }).status_code == 200

    before = client.get("/inbox/letters", headers=auth(maria_token))
    assert before.status_code == 200
    assert before.get_json() == {"letters": [], "unread_count": 0}
    assert b"Dear Maria" not in before.data
    assert b"For Maria" not in before.data
    assert client.get(
        f"/inbox/letters/{owner_id}/letter-maria", headers=auth(maria_token)
    ).status_code == 404

    clock.advance(days=1)
    app.extensions["limiter"].reset()
    maria_token = client.post(
        "/auth/login",
        json={"username": "inbox_maria", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    nora_token = client.post(
        "/auth/login",
        json={"username": "inbox_nora", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    unrelated_token = client.post(
        "/auth/login",
        json={"username": "inbox_unrelated", "password": "owner-password-456"},
    ).get_json()["access_token"]
    on_date = client.get("/inbox/letters", headers=auth(maria_token))
    payload = on_date.get_json()
    assert on_date.status_code == 200
    assert payload["unread_count"] == 1
    assert len(payload["letters"]) == 1
    assert payload["letters"][0] == {
        "owner_id": owner_id,
        "entry_id": "letter-maria",
        "title": "For Maria",
        "sender_name": "lola",
        "release_date": "2040-05-01",
        "read": False,
        "kind": "letter_of_wishes",
        "disclaimer": LETTER_OF_WISHES_DISCLAIMER,
    }

    detail_path = f"/inbox/letters/{owner_id}/letter-maria"
    detail = client.get(detail_path, headers=auth(maria_token))
    assert detail.status_code == 200
    assert detail.get_json()["content"] == original
    assert "\n\n" in detail.get_json()["content"]
    assert detail.get_json()["sender_name"] == "lola"
    assert detail.get_json()["release_date"] == "2040-05-01"
    assert detail.get_json()["disclaimer"] == LETTER_OF_WISHES_DISCLAIMER
    assert client.post(f"{detail_path}/read", headers=auth(maria_token)).get_json() == {"status": "read"}
    assert client.post(f"{detail_path}/read", headers=auth(maria_token)).status_code == 200
    after_read = client.get("/inbox/letters", headers=auth(maria_token)).get_json()
    assert after_read["unread_count"] == 0
    assert after_read["letters"][0]["read"] is True

    assert client.get(
        f"/inbox/letters/{owner_id}/letter-maria", headers=auth(nora_token)
    ).status_code == 404
    assert client.get(
        f"/inbox/letters/{owner_id}/letter-maria", headers=auth(unrelated_token)
    ).status_code == 404
    assert client.get(
        f"/inbox/letters/{owner_id}/letter-denied", headers=auth(maria_token)
    ).status_code == 404
    listed_titles = [item["title"] for item in after_read["letters"]]
    assert "Private Note" not in listed_titles

    clock.advance(days=2)
    app.extensions["limiter"].reset()
    maria_token = client.post(
        "/auth/login",
        json={"username": "inbox_maria", "password": "beneficiary-password-123"},
    ).get_json()["access_token"]
    assert client.get("/inbox/letters", headers=auth(maria_token)).get_json()["letters"][0]["title"] == "For Maria"


def test_released_letter_inbox_fails_closed_when_prolog_cannot_run():
    app, _clock, client, owner_token, owner_id, maria_token, _maria, _nora = _released_letter_fixture(
        swipl_executable="missing-swipl-for-inbox-test"
    )
    saved = client.post("/entries", headers=auth(owner_token), json={
        "entry_id": "letter-fail-closed",
        "kind": "letter",
        "content": "Fictional restricted words.",
        "title": "Fail Closed",
        "recipient_id": "maria",
        "scheduled_release_date": "2040-05-01",
        "confirmed": True,
    })
    assert saved.status_code == 201
    assert client.put("/policy", headers=auth(owner_token), json={
        "source": 'release letter "Fail Closed" to maria when date >= 2040-05-01\n',
    }).status_code == 201
    assert client.post("/death-trigger", headers=auth(owner_token), json={
        "password": "owner-password-123",
        "confirmation": "I CONFIRM DEATH TRIGGER",
    }).status_code == 200
    listing = client.get("/inbox/letters", headers=auth(maria_token))
    assert listing.status_code == 200
    assert listing.get_json() == {"letters": [], "unread_count": 0}
    assert b"Fictional restricted words" not in listing.data
    assert client.get(
        f"/inbox/letters/{owner_id}/letter-fail-closed",
        headers=auth(maria_token),
    ).status_code == 404
