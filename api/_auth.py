"""Per-user logins.

Passwords are stored as salted PBKDF2 hashes. A login sets a signed HttpOnly cookie
holding the user id plus a fingerprint of their password hash, so changing a password
logs that user out everywhere.

ADMIN_PASSWORD bootstraps the first account: while no users exist, logging in with
any username and ADMIN_PASSWORD creates that user as the admin. It is also the
cookie-signing secret unless SESSION_SECRET is set.

API keys (for the pricing app's "Add to inventory" button) are random tokens stored
as SHA-256 hashes.
"""
import hashlib
import hmac
import os
import secrets

COOKIE = "inv_session"
MAX_AGE = 60 * 60 * 24 * 365
ITERATIONS = 200_000


def admin_password() -> str:
    return os.getenv("ADMIN_PASSWORD", "")


def on_vercel() -> bool:
    return bool(os.getenv("VERCEL"))


def _secret() -> bytes:
    s = os.getenv("SESSION_SECRET") or admin_password()
    if not s:
        if on_vercel():
            raise RuntimeError("ADMIN_PASSWORD is not set")
        s = "local-dev-only"
    return s.encode()


def misconfigured() -> bool:
    return on_vercel() and not admin_password()


def hash_password(pw: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ITERATIONS)
    return f"pbkdf2${ITERATIONS}${salt.hex()}${h.hex()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        _, iters, salt, h = stored.split("$")
        got = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), int(iters))
        return hmac.compare_digest(got.hex(), h)
    except (ValueError, TypeError):
        return False


def _sig(uid: int, pw_hash: str) -> str:
    fp = hashlib.sha256(pw_hash.encode()).hexdigest()[:16]
    return hmac.new(_secret(), f"{uid}.{fp}".encode(), hashlib.sha256).hexdigest()


def make_cookie(uid: int, pw_hash: str) -> str:
    return f"{uid}.{_sig(uid, pw_hash)}"


def cookie_user_id(value: str):
    """Return the user id claimed by a cookie (verify with check_cookie)."""
    try:
        uid, _ = value.split(".", 1)
        return int(uid)
    except (ValueError, AttributeError):
        return None


def check_cookie(value: str, uid: int, pw_hash: str) -> bool:
    return hmac.compare_digest(value, make_cookie(uid, pw_hash))


def new_api_key() -> str:
    return "inv_" + secrets.token_urlsafe(24)


def hash_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()
