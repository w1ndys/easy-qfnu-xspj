from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_urlsafe
from threading import Lock, RLock

from backend.services.jw_client import JwClient


@dataclass
class ClientSession:
    client: JwClient
    last_active_at: datetime
    lock: Lock = field(default_factory=Lock)


def close_client_session(session: ClientSession) -> None:
    close = getattr(getattr(session.client, "session", None), "close", None)
    if callable(close):
        close()


class PendingLoginStore:
    def __init__(
        self,
        ttl: timedelta = timedelta(minutes=10),
        clock: Callable[[], datetime] | None = None,
        client_factory: Callable[[], JwClient] = JwClient,
    ) -> None:
        self.ttl = ttl
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        self._client_factory = client_factory
        self._sessions: dict[str, ClientSession] = {}
        self._lock = RLock()

    def create(self) -> tuple[str, ClientSession]:
        now = self._clock()
        with self._lock:
            self._cleanup_expired(now)
            login_id = token_urlsafe(24)
            while login_id in self._sessions:
                login_id = token_urlsafe(24)
            session = ClientSession(
                client=self._client_factory(),
                last_active_at=now,
            )
            self._sessions[login_id] = session
            return login_id, session

    def get(self, login_id: str) -> ClientSession | None:
        now = self._clock()
        with self._lock:
            self._cleanup_expired(now)
            session = self._sessions.get(login_id)
            if session is not None:
                session.last_active_at = now
            return session

    def delete(self, login_id: str) -> bool:
        with self._lock:
            session = self._sessions.pop(login_id, None)
            if session is None:
                return False
            close_client_session(session)
            return True

    def take(self, login_id: str) -> ClientSession | None:
        with self._lock:
            self._cleanup_expired(self._clock())
            return self._sessions.pop(login_id, None)

    def cleanup(self) -> None:
        with self._lock:
            self._cleanup_expired(self._clock())

    def _cleanup_expired(self, now: datetime) -> None:
        expired = [
            login_id
            for login_id, session in self._sessions.items()
            if now - session.last_active_at >= self.ttl
        ]
        for login_id in expired:
            session = self._sessions.pop(login_id)
            close_client_session(session)


def hash_auth_token(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()


class AuthSessionStore:
    def __init__(
        self,
        ttl: timedelta = timedelta(hours=2),
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.ttl = ttl
        self._clock = clock or (lambda: datetime.now(timezone.utc))
        self._sessions: dict[str, ClientSession] = {}
        self._lock = RLock()

    def create(self, session: ClientSession) -> tuple[str, datetime]:
        now = self._clock()
        with self._lock:
            self._cleanup_expired(now)
            token = token_urlsafe(32)
            token_hash = hash_auth_token(token)
            while token_hash in self._sessions:
                token = token_urlsafe(32)
                token_hash = hash_auth_token(token)
            session.last_active_at = now
            self._sessions[token_hash] = session
            return token, now + self.ttl

    def get(self, token: str) -> ClientSession | None:
        now = self._clock()
        with self._lock:
            self._cleanup_expired(now)
            session = self._sessions.get(hash_auth_token(token))
            if session is not None:
                session.last_active_at = now
            return session

    def delete(self, token: str) -> bool:
        with self._lock:
            session = self._sessions.pop(hash_auth_token(token), None)
            if session is None:
                return False
            close_client_session(session)
            return True

    def cleanup(self) -> None:
        with self._lock:
            self._cleanup_expired(self._clock())

    def _cleanup_expired(self, now: datetime) -> None:
        expired = [
            token_hash
            for token_hash, session in self._sessions.items()
            if now - session.last_active_at >= self.ttl
        ]
        for token_hash in expired:
            session = self._sessions.pop(token_hash)
            close_client_session(session)
