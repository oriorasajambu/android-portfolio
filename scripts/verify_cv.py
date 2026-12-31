"""Verify the public CV contains the expected content and nothing private."""
import json
import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
from pypdf import PdfReader

PATH = "public/rio-wirawan-cv.pdf"
reader = PdfReader(PATH)
text = "\n".join(p.extract_text() or "" for p in reader.pages)
flat = re.sub(r"\s+", " ", text)


def squash(s: str) -> str:
    """Compare without spaces: a line break in the PDF can add or drop one."""
    return re.sub(r"\s+", "", s)


meta = {k: str(v) for k, v in (reader.metadata or {}).items()}
raw = open(PATH, "rb").read()

# Everything the site says about work and study has to be in the CV too.
content = Path("src/content")
profile = json.loads((content / "profile.json").read_text(encoding="utf-8"))[0]
jobs = json.loads((content / "experience.json").read_text(encoding="utf-8"))
courses = json.loads((content / "courses.json").read_text(encoding="utf-8"))
expected = [profile["name"], profile["title"], profile["email"], profile["summary"]]
expected += [text for e in profile["education"] for text in (e["title"], e["org"], e["period"])]
expected += [text for j in jobs for text in (j["role"], j["company"], j["summary"], *j.get("highlights", []))]
expected += [c["title"] for c in courses]

errors = []
for needle in expected:
    if squash(needle) not in squash(text):
        errors.append(f"missing expected text: {needle!r}")

# Generic patterns only. Exact private values live in the gitignored private/cv-forbidden.txt.
forbidden = [r"\bJl\.\s", r"Canva"]
_private = Path("private/cv-forbidden.txt")
if _private.exists():
    forbidden += [l.strip() for l in _private.read_text(encoding="utf-8").splitlines() if l.strip()]
else:
    print("note: private/cv-forbidden.txt not found; running generic privacy checks only")
for pat in forbidden:
    if re.search(pat, flat, re.I):
        errors.append(f"forbidden text in page content: {pat}")
    if re.search(pat.encode(), raw, re.I):
        errors.append(f"forbidden bytes in file: {pat}")
if re.search(r"\+?62\s?8\d{2}|\b08\d{8,11}\b", flat):
    errors.append("phone-number-like text found")

allowed_meta = {"/Title", "/Author"}
extra = set(meta) - allowed_meta
if extra:
    errors.append(f"unexpected metadata keys: {sorted(extra)}")
for page in reader.pages:
    for a in page.get("/Annots") or []:
        o = a.get_object()
        if o.get("/Subtype") != "/Link":
            errors.append(f"non-link annotation: {o.get('/Subtype')}")
if "/Metadata" in reader.trailer["/Root"]:
    errors.append("XMP metadata stream present")

print(f"pages={len(reader.pages)} metadata={meta}")
if errors:
    print("FAIL\n- " + "\n- ".join(errors))
    sys.exit(1)
print("OK: public CV verified")
