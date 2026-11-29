"""
Daily AI budget, so a free Groq account is never pushed past its limits.

Every AI call adds to today's row (UTC day). Before a call we check the budget:
  GROQ_DAILY_CALL_LIMIT   calls per day         (default 400)
  GROQ_DAILY_TOKEN_LIMIT  tokens per day        (default 300000)
The defaults sit well under Groq's free allowance. Past the budget the evaluator
switches to keyword matching and says so on each candidate.
"""
from django.conf import settings
from django.db.models import F
from django.utils import timezone

from ..models import AiUsage


def _today():
    row, _ = AiUsage.objects.get_or_create(day=timezone.now().date())
    return row


def snapshot():
    row = _today()
    return {
        "calls_today": row.calls,
        "tokens_today": row.tokens,
        "call_limit": settings.GROQ_DAILY_CALL_LIMIT,
        "token_limit": settings.GROQ_DAILY_TOKEN_LIMIT,
    }


def ensure_budget():
    from .llm import AIQuotaReached  # local import: llm imports this module

    row = _today()
    if row.calls >= settings.GROQ_DAILY_CALL_LIMIT or row.tokens >= settings.GROQ_DAILY_TOKEN_LIMIT:
        raise AIQuotaReached("Today's AI budget is used up.")


def record(tokens):
    row = _today()
    AiUsage.objects.filter(pk=row.pk).update(calls=F("calls") + 1, tokens=F("tokens") + max(0, int(tokens)))
