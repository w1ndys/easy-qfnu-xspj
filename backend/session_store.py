from datetime import datetime, timedelta
from uuid import uuid4

from backend.services.jw_client import JwClient


class SessionStore:
    def __init__(self) -> None:
        self.sessions: dict[str, dict] = {}
        self.ttl = timedelta(hours=2)

    def create(self) -> str:
        self.cleanup()
        session_id = uuid4().hex
        self.sessions[session_id] = {
            "client": JwClient(),
            "created_at": datetime.now(),
            "last_active_at": datetime.now(),
            "logged_in": False,
        }
        return session_id

    def get(self, session_id: str) -> dict | None:
        item = self.sessions.get(session_id)
        if not item:
            return None
        item["last_active_at"] = datetime.now()
        return item

    def cleanup(self) -> None:
        now = datetime.now()
        expired = [
            session_id
            for session_id, item in self.sessions.items()
            if now - item["last_active_at"] > self.ttl
        ]
        for session_id in expired:
            self.sessions.pop(session_id, None)
