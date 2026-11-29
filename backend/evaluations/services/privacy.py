"""
Privacy helpers: hide a candidate's identity, and lock it away safely.

  redact_resume()  replaces name, email, phone, links, university and pronouns with
                   placeholders like [EMAIL_REDACTED] and returns the removed
                   values separately.
  encrypt_pii() /  turn those removed values into an unreadable string for the
  decrypt_pii()    database and back again (keys are managed in services/keys.py).

These are simple pattern-based rules - good for a demo, not a legal guarantee.
"""
import re

from . import keys

# Patterns that spot common identity details in resume text.
EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
PHONE_RE = re.compile(r"(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)")
UNIVERSITY_RE = re.compile(
    r"\b(?:[A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,5}\s+"
    r"(?:University|College|Institute)|(?:University|College|Institute)"
    r"\s+of\s+[A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})\b"
)
URL_RE = re.compile(r"(?i)\b(?:https?://|www\.)\S+|\b(?:linkedin|github|gitlab|behance|medium)\.com/\S+")
NAME_LABEL_RE = re.compile(
    r"(?im)^\s*(?:full\s+name|candidate\s+name|candidate|name)\s*[:\-\u2013]\s*(.+?)\s*$"
)  # "Name: Jane Doe"
PRONOUN_RE = re.compile(
    r"\b(?:he|him|his|she|her|hers|they|them|their|theirs)\b", re.I
)

# --- Finding the name -------------------------------------------------------
# Most resumes simply start with the name, often followed by "| email | phone" or a job
# title. We look at the first lines and accept one that LOOKS like a person's name:
# 2-4 capitalised words, no digits, and no job-title / section words.
HEADER_LINES = 12
PARTICLES = {"van", "von", "de", "del", "della", "der", "da", "di", "du", "la", "le", "bin", "bint", "al", "el", "ibn", "dos", "das", "ben"}
CREDENTIALS = {"mba", "phd", "md", "cpa", "pmp", "msc", "bsc", "ba", "bs", "ms", "ma", "bsc.", "msc.", "jr", "sr", "ii", "iii", "dds", "pe", "cfa", "esq"}
NOT_A_NAME = {
    "resume", "r\u00e9sum\u00e9", "cv", "curriculum", "vitae", "profile", "summary", "objective", "about", "contact",
    "experience", "education", "skills", "projects", "work", "history", "employment", "certifications", "awards",
    "languages", "interests", "references", "page", "personal", "details", "information", "professional",
    "senior", "junior", "lead", "principal", "staff", "chief", "head", "associate", "intern", "software", "data",
    "machine", "learning", "full", "stack", "backend", "frontend", "front", "back", "end", "web", "mobile",
    "cloud", "devops", "security", "product", "project", "program", "business", "systems", "system", "network",
    "engineer", "engineering", "developer", "development", "programmer", "architect", "analyst", "scientist",
    "manager", "director", "consultant", "designer", "specialist", "administrator", "officer", "executive",
    "technical", "technology", "technologies", "computer", "science", "applied", "artificial", "intelligence",
    "python", "java", "javascript", "typescript", "django", "react", "node", "sql", "aws", "docker", "kubernetes",
    "university", "college", "institute", "school", "academy", "bachelor", "master", "diploma", "degree",
    "company", "ltd", "inc", "llc", "pvt", "limited", "corp", "corporation", "technologies",
    "built", "designed", "developed", "led", "worked", "responsible", "kind", "best", "regards", "sincerely",
    "the", "and", "for", "with", "from", "met", "present", "current", "year", "years", "month", "months",
    "january", "february", "march", "april", "may", "june", "july", "august", "september", "october",
    "november", "december", "street", "road", "avenue", "city", "state", "india", "usa", "remote", "fresher",
}
FILENAME_NOISE = {
    "resume", "cv", "curriculum", "vitae", "final", "updated", "new", "latest", "copy", "version", "v1", "v2",
    "v3", "doc", "docx", "pdf", "txt", "md", "profile", "application", "applicant", "candidate", "job", "for",
    "the", "my", "of", "and", "2023", "2024", "2025", "2026", "ats", "format",
}
_LETTERS = r"[^\W\d_]"
_TOKEN_RE = re.compile(r"^[^\W\d_](?:[^\W\d_]|['\u2019.-])*$")


def _is_cap_token(token):
    return bool(_TOKEN_RE.match(token)) and token[0].isupper()


def _clean_name(candidate):
    """Return a tidy name if `candidate` looks like a person's name, else ''."""
    candidate = re.sub(r"^(?:dr|mr|mrs|ms|miss|prof|er|shri|smt)\.?\s+", "", candidate.replace(",", " ").strip(), flags=re.I)
    candidate = re.sub(r"\s+", " ", candidate).strip(" \t|,;:-\u2013\u2014\u2022\u00b7*#_\"'()[]")
    words = candidate.split(" ")
    # drop trailing credentials: "Jane Doe MBA"
    while words and words[-1].lower().strip(".,") in CREDENTIALS:
        words.pop()
    if not 2 <= len(words) <= 5:
        return ""
    real = 0
    for index, word in enumerate(words):
        low = word.lower().strip(".,")
        if low in NOT_A_NAME:
            return ""
        if low in PARTICLES and 0 < index < len(words) - 1:
            continue
        if not _is_cap_token(word):
            return ""
        if len(word.strip(".")) >= 2 or word.endswith("."):
            real += 1
    return " ".join(words) if real >= 2 else ""


def _header_name(lines):
    """Look for a name in the first non-empty lines (first segment before | , - bullets)."""
    seen = 0
    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        seen += 1
        if seen > HEADER_LINES:
            break
        if EMAIL_RE.search(stripped) and len(stripped) > 60:
            continue
        for segment in re.split(r"\s*[|\u2022\u00b7\u2013\u2014/]\s*|\s+-\s+|\s{3,}", stripped):
            if re.search(r"[\d@:/]", segment):
                continue
            name = _clean_name(segment)
            if name:
                return name
    return ""


def _email_name(text):
    """Last resort 1: jane.doe@x.com -> Jane Doe (needs at least two alphabetic parts)."""
    match = EMAIL_RE.search(text)
    if not match:
        return ""
    parts = [p for p in re.split(r"[._\-+]+", match.group(0).split("@")[0]) if p.isalpha() and len(p) >= 2]
    if len(parts) < 2 or any(p.lower() in NOT_A_NAME for p in parts):
        return ""
    return " ".join(p.capitalize() for p in parts[:3])


def _filename_name(filename):
    """Last resort 2: Jane_Doe_Resume.pdf -> Jane Doe."""
    stem = re.sub(r"\.[A-Za-z0-9]{1,5}$", "", filename or "")
    parts = [p for p in re.split(r"[\s._\-()+,]+", stem) if p and p.isalpha()]
    parts = [p for p in parts if p.lower() not in FILENAME_NOISE]
    if not 2 <= len(parts) <= 4:
        return ""
    return " ".join(p.capitalize() for p in parts)


def _replace_name(text, name):
    """Replace the full name everywhere, and each name part (3+ letters) too."""
    tokens = [name] + sorted(
        {t.strip(".") for t in name.split() if len(t.strip(".")) >= 3 and t.lower() not in NOT_A_NAME and t.lower() not in PARTICLES},
        key=len,
        reverse=True,
    )
    for token in tokens:
        pattern = re.compile(rf"(?<!\w){re.escape(token)}(?!\w)", re.I)
        text = pattern.sub("[CANDIDATE_ID_REDACTED]", text)
    return text


def encrypt_pii(data):
    """dict -> encrypted text that is safe to store (uses the managed key ring)."""
    return keys.encrypt_data(data)


def decrypt_pii(value):
    """Encrypted text -> the original dict ({} if there is nothing stored)."""
    return keys.decrypt_data(value)


def redact_resume(text, filename=""):
    """Return (redacted_text, pii). `pii` holds the values that were removed.

    `filename` (optional) is only used as a last-resort hint for the name.
    """
    pii = {}
    lines = text.splitlines()

    # 1) The candidate's name. Try, in order: a "Name: ..." label, the header lines,
    #    the e-mail address, then the file name. Once found it is removed EVERYWHERE.
    name = ""
    for line in lines[:30]:
        match = NAME_LABEL_RE.match(line)
        if match:
            name = _clean_name(match.group(1)) or match.group(1).strip()
            break
    name = name or _header_name(lines) or _email_name(text) or _filename_name(filename)
    text = "\n".join(lines)

    # 2) Links (LinkedIn/GitHub URLs often contain the name), email, phone and university.
    #    We remember the first match of each so it can be revealed later. This runs BEFORE
    #    the name is removed so the name cannot damage an e-mail or a university name.
    for key, pattern, replacement in (
        ("links", URL_RE, "[LINK_REDACTED]"),
        ("email", EMAIL_RE, "[EMAIL_REDACTED]"),
        ("phone", PHONE_RE, "[PHONE_REDACTED]"),
        ("university", UNIVERSITY_RE, "[UNIVERSITY_REDACTED]"),
    ):
        matches = pattern.findall(text)
        if matches:
            pii[key] = matches[0] if key != "links" else matches[:3]
            text = pattern.sub(replacement, text)

    # The name is removed everywhere it still appears (header, sign-off, sentences).
    if name:
        pii["name"] = name
        text = _replace_name(text, name)
        text = re.sub(r"(?im)^(\s*(?:full\s+name|candidate\s+name|candidate|name)\s*[:\-\u2013]\s*)\[CANDIDATE_ID_REDACTED\]", "[CANDIDATE_ID_REDACTED]", text)

    # 3) Gendered pronouns, to reduce bias during screening.
    text = PRONOUN_RE.sub("[PRONOUN_REDACTED]", text)
    return text, pii
