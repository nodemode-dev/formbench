import threading
import time

_buckets: dict[str, tuple[float, float]] = {}
_lock = threading.Lock()
_UNITS = {"s": 1.0, "sec": 1.0, "min": 60.0, "m": 60.0, "h": 3600.0, "hour": 3600.0, "day": 86400.0, "d": 86400.0}


def parse(rule: str) -> tuple[int, float]:
    count, _, unit = rule.partition("/")
    return int(count), _UNITS[unit.strip()]


def allow(key: str, rule: str) -> bool:
    capacity, period = parse(rule)
    refill = capacity / period
    now = time.monotonic()
    with _lock:
        tokens, last = _buckets.get(key, (float(capacity), now))
        tokens = min(float(capacity), tokens + (now - last) * refill)
        if tokens < 1.0:
            _buckets[key] = (tokens, now)
            return False
        _buckets[key] = (tokens - 1.0, now)
        if len(_buckets) > 50_000:
            _buckets.clear()
        return True


def reset() -> None:
    with _lock:
        _buckets.clear()
