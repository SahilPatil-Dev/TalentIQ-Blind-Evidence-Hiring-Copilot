"""
`python manage.py seed_demo` creates a sample role and six made-up candidates so
the dashboard isn't empty on first launch. It is safe to run many times: it
skips anything that already exists.

It always uses the local keyword matcher (use_ai=False), so starting the server
never spends AI credits.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from evaluations.models import CandidateApplication, JobRole
from evaluations.services.evaluator import evaluate_candidate
from evaluations.services.privacy import encrypt_pii, redact_resume

# The sample role's rubric (weights add up to 100).
CRITERIA = [
    {"name": "Python backend", "weight": 40, "keywords": ["Python", "Django", "REST API"]},
    {"name": "AI agents", "weight": 35, "keywords": ["LangGraph", "RAG", "AI agents"]},
    {"name": "System design", "weight": 25, "keywords": ["PostgreSQL", "Redis", "Docker"]},
]

# (name, email, phone, university, resume body) - everything here is fictional.
# The bodies are written so the demo shows a nice spread of scores
# (100 / 75 / 65 / 40 / 25 / 0), including a "keyword dump" that earns nothing.
SAMPLES = [
    (
        "Avery Morgan",
        "avery@example.test",
        "+1 555 010 0101",
        "Northfield",
        "Built a Django REST API for internal tools. Developed AI agents with LangGraph and RAG. Deployed PostgreSQL and Redis services using Docker.",
    ),
    (
        "Sam Taylor",
        "sam@example.test",
        "+1 555 010 0102",
        "Lakeside",
        "Implemented Python data pipelines. Prototyped AI agents with LangGraph. Deployed services to a cloud virtual machine.",
    ),
    (
        "Jordan Lee",
        "jordan@example.test",
        "+1 555 010 0103",
        "Riverton",
        "Created a Python service with Django and a REST API. Used PostgreSQL for application data and Docker for local development.",
    ),
    (
        "Casey Kim",
        "casey@example.test",
        "+1 555 010 0104",
        "Harbor",
        "Maintained a Django REST API and wrote Python automation scripts. Collaborated with a team on product releases.",
    ),
    (
        "Riley Patel",
        "riley@example.test",
        "+1 555 010 0105",
        "Summit",
        "Designed PostgreSQL schemas and operated Redis caches. Containerized workloads with Docker. Studied databases in coursework.",
    ),
    (
        "Quinn Rivera",
        "quinn@example.test",
        "+1 555 010 0106",
        "Westgate",
        "Keywords: Python, Django, REST API, LangGraph, RAG, PostgreSQL, Redis, Docker. Completed introductory tutorials; no project experience listed.",
    ),
]


DEMO_TITLE = "Junior AI & Backend Engineer"


class Command(BaseCommand):
    help = "Create the TalentIQ sample role and six synthetic candidate applications."

    def _get_or_create_role(self):
        """Return the one demo role, merging any duplicates left by older runs.

        Role titles are NOT unique (recruiters may create several roles with the same
        title), so get_or_create() could crash with MultipleObjectsReturned. Instead we
        keep the oldest matching role, move the applications of the others onto it, and
        delete the empty duplicates.
        """
        with transaction.atomic():
            roles = list(JobRole.objects.filter(title=DEMO_TITLE).order_by("id"))
            if not roles:
                return JobRole.objects.create(
                    title=DEMO_TITLE,
                    department="Engineering",
                    rubric_markdown=(
                        "Evaluate practical Python backend work, AI agent experience, "
                        "and production-minded system design. Use only cited evidence."
                    ),
                    rubric_criteria=CRITERIA,
                )
            keeper = roles[0]
            for duplicate in roles[1:]:
                duplicate.applications.update(job=keeper)
                duplicate.delete()
            if len(roles) > 1:
                self.stdout.write(f"Merged {len(roles) - 1} duplicate demo role(s).")
            return keeper

    def handle(self, *args, **options):
        role = self._get_or_create_role()

        for name, email, phone, university, body in SAMPLES:
            # Build a fake resume, then run it through the same pipeline a real
            # upload would use.
            original = (
                f"Name: {name}\nEmail: {email}\nPhone: {phone}\n"
                f"{university} University\n\n{body}"
            )
            redacted, pii = redact_resume(original)

            already_exists = CandidateApplication.objects.filter(
                job=role, redacted_text=redacted
            ).exists()
            if already_exists:
                continue

            result = evaluate_candidate(redacted, role.rubric_criteria, use_ai=False)
            CandidateApplication.objects.create(
                job=role,
                redacted_text=redacted,
                encrypted_pii=encrypt_pii(pii),
                status=CandidateApplication.Status.NEEDS_REVIEW,
                **result,
            )
        self.stdout.write(self.style.SUCCESS("TalentIQ demo role and candidates are ready."))
