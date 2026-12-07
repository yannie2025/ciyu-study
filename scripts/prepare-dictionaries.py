"""Build all 18 offline word packs from ECDICT basic CSV (UTF-8, MIT) + optional SAT headwords (BSD-3-Clause)."""
import csv
import json
import re
import sys
from pathlib import Path

project = Path(__file__).resolve().parent.parent
directory = project / "dictionaries"
directory.mkdir(exist_ok=True)
TAG_PACKS = ("zk", "gk", "cet4", "cet6", "ky", "ielts", "toefl", "gre")
packs = {
    "common": {},
    "oxford3000": {},
    "collins": {},
    "extended": {},
    **{k: {} for k in TAG_PACKS},
}
sat_words = set()
if len(sys.argv) > 2:
    sat_raw = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
    sat_words = {
        str(item.get("word") or "").strip().lower()
        for item in sat_raw
        if re.fullmatch(r"[a-z][a-z '\-]{0,64}", str(item.get("word") or "").strip().lower())
    }
    packs["sat"] = {}

domain_specs = {
    "cs": (re.compile(r"\[计\]"), 7000),
    "econ": (re.compile(r"\[(?:经|商)\]"), 6500),
    "law": (re.compile(r"\[法\]"), 5500),
    "med": (re.compile(r"\[(?:医|生)\]"), 7500),
    "stem": (re.compile(r"\[(?:化|电|物|数)\]"), 7500),
}
domain_pools = {k: {} for k in domain_specs}
form_types = {"p", "d", "i", "3", "r", "t", "s", "0"}

with Path(sys.argv[1]).open(encoding="utf-8-sig", newline="") as file:
    for row in csv.DictReader(file):
        term = row["word"].strip().lower()
        gloss = row["translation"].replace(r"\n", "\n").replace("\r", "").strip()
        if not re.fullmatch(r"[a-z][a-z '\-]{0,64}", term) or not re.search(r"[\u3400-\u9fff]", gloss):
            continue
        phonetic = row["phonetic"].replace("\r", "").strip()[:100]
        lines = [value.strip() for value in gloss.splitlines() if value.strip()]
        meanings = [line for line in lines if not line.startswith("[网络]")] or lines
        forms = {}
        for field in row["exchange"].split("/"):
            label, _, value = field.partition(":")
            if label in form_types and re.fullmatch(r"[a-z][a-z '\-]{0,64}", value.strip().lower()):
                forms[label] = value.strip().lower()
        entry = [phonetic, "\n".join(meanings[:5])[:450], forms]

        tags = row["tag"].split()
        ranks = [int(rank) for rank in (row["frq"], row["bnc"]) if rank.isdigit() and int(rank) > 0]
        min_rank = min(ranks) if ranks else 999999
        collins_star = int(row["collins"]) if row["collins"].isdigit() else 0

        for key in TAG_PACKS:
            if key in tags:
                packs[key].setdefault(term, entry)
        if min_rank <= 24000:
            packs["common"].setdefault(term, entry)
        elif min_rank <= 60000:
            packs["extended"].setdefault(term, entry)
        if row["oxford"] == "1":
            packs["oxford3000"].setdefault(term, entry)
        if collins_star >= 1:
            packs["collins"].setdefault(term, entry)
        if sat_words and term in sat_words:
            packs["sat"].setdefault(term, entry)

        word_parts = term.split()
        if 3 <= len(term) <= 32 and len(word_parts) <= 2 and re.fullmatch(r"[a-z][a-z \-]{2,31}", term):
            has_phonetic = 0 if phonetic else 1
            is_single = 0 if len(word_parts) == 1 else 1
            score = (min_rank, -collins_star, is_single, has_phonetic, len(term), term)
            for dom_id, (pat, _limit) in domain_specs.items():
                if pat.search(gloss):
                    prev = domain_pools[dom_id].get(term)
                    if prev is None or score < prev[0]:
                        domain_pools[dom_id][term] = (score, entry)

for dom_id, (_pat, limit) in domain_specs.items():
    ranked = sorted(domain_pools[dom_id].items(), key=lambda kv: kv[1][0])[:limit]
    packs[dom_id] = {term: entry for term, (_score, entry) in ranked}

for name, entries in packs.items():
    assert entries, name
    path = directory / (name + ".json")
    path.write_text(json.dumps(entries, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    print(name, len(entries), path.stat().st_size)
