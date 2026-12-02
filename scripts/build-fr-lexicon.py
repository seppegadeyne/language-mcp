"""Build assets/lexicon/fr-lexik.tsv.gz from the LeXiK 1.0 download (CC BY-SA 4.0, Carriere 2026, Lectura).

Usage: python3 -I scripts/build-fr-lexicon.py <lexik_formes_mots.tsv.gz> <lexik_lemmes.tsv.gz> <lexik_multext.tsv.gz> <out.tsv.gz>
Keeps non-PROPN forms with any corpus frequency; one row per (lowercase form, lemma id); columns:
form lemma upos feats gender aux group fem plur phone zipf conf. The raw phone keeps LeXiK markup
(*h* = h aspire, [x] = latent/liaison consonant, {a|b} = variants); src/lexicon-fr.ts derives IPA at read time.
The gzip header carries no timestamp or file name, so the output is byte-reproducible.
"""
import csv, gzip, hashlib, io, math, sys, collections

FORMS, LEMMES, MULTEXT, OUT = sys.argv[1:5]
CONF_RANK = {c: i for i, c in enumerate("ARBPKTENMSGCD—")}
FIELDS = ["form", "lemma", "upos", "feats", "gender", "aux", "group", "fem", "plur", "phone", "zipf", "conf"]


def read(path):
    with gzip.open(path, "rt", encoding="utf-8", newline="") as f:
        r = csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE)
        hdr = next(r)
        for rec in r:
            assert len(rec) == len(hdr), (path, rec[:3])
            yield dict(zip(hdr, rec))


# multext -> UD feats (annex)
feats_of = {}
with gzip.open(MULTEXT, "rt", encoding="utf-8", newline="") as f:
    for rec in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
        feats_of[rec["multext"]] = rec["feats"]

# lemma props
lem = {}
for r in read(LEMMES):
    props = dict(kv.split(":", 1) for kv in r["proprietes"].split(";") if ":" in kv)
    lem[r["id_lemme"]] = (props.get("genre", ""), props.get("auxiliaire", ""), props.get("groupe", ""),
                          props.get("feminin", ""), props.get("pluriel", ""))

# forms
rows = {}
freq_of = collections.defaultdict(float)  # max freq per lowercase form (graphie frequency per million)
for r in read(FORMS):
    if r["upos"] == "PROPN":
        continue
    form = r["ortho"].lower()
    fo = float(r["freq_opensubtitles"] or 0)
    freq_of[form] = max(freq_of[form], fo, float(r["freq_wikipedia"] or 0), float(r["freq_gutenberg"] or 0))
    key = (form, r["id_lemme"].lower())
    phone = r["phone"]
    conf = r["confiance"]
    if key not in rows:
        rows[key] = dict(form=form, lemma=r["lemme"], upos=r["upos"], feats=set(), phone=phone, conf=conf,
                         id=r["id_lemme"], ortho_exact=(r["ortho"] == form))
    d = rows[key]
    if r["ortho"] == form and not d["ortho_exact"]:
        d.update(phone=phone, conf=conf, ortho_exact=True, lemma=r["lemme"])
    elif CONF_RANK.get(conf, 99) < CONF_RANK.get(d["conf"], 99) and not d["ortho_exact"]:
        d.update(phone=phone, conf=conf)
    for m in r["multext"].split(";"):
        if feats_of.get(m):
            d["feats"].add(feats_of[m])

out_rows = []
for (form, idl), d in rows.items():
    genre, aux, group, fem, plur = (x.lower() for x in lem.get(d["id"], ("", "", "", "", "")))
    fz = freq_of[form]
    zipf = round(math.log10(fz) + 3, 2) if fz > 0 else ""
    ph = d["phone"]
    out_rows.append([form, d["lemma"].lower(), d["upos"], ";".join(sorted(d["feats"])), genre, aux, group, fem, plur,
                     ph, zipf, d["conf"]])
out_rows.sort(key=lambda x: (x[0], x[1]))


buf = io.StringIO()
w = csv.writer(buf, delimiter="\t", quoting=csv.QUOTE_NONE, escapechar="\\", lineterminator="\n")
w.writerow(FIELDS)
w.writerows(x for x in out_rows if x[10] != "")
with open(OUT, "wb") as raw, gzip.GzipFile(filename="", fileobj=raw, mode="wb", compresslevel=9, mtime=0) as gz:
    gz.write(buf.getvalue().encode("utf-8"))
sha = lambda p: hashlib.sha256(open(p, "rb").read()).hexdigest()
print("rows:", buf.getvalue().count("\n") - 1)
for p in (FORMS, LEMMES, MULTEXT, OUT):
    print(sha(p), p)
