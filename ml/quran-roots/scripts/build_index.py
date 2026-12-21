"""Build the root index used by the root search page and the root-finder training data.

Inputs : quran-morphology.txt (Quranic Arabic Corpus, Arabic script) and the site's js/data.js
Outputs: <out>/quran-roots.json  (browser index: roots, lemmas, forms + occurrences, word->root lookup)
         <out>/words.jsonl       (one line per Quran word: location, uthmani, site spelling, root, lemma, segments)

Usage: python -I build_index.py MORPHOLOGY DATA_JS OUT_DIR [EXTRA_TSV]

EXTRA_TSV (optional): more "word<TAB>root" pairs (e.g. modern words, dialect spellings, corrections).
They go into the exact lookup, so the page answers them with certainty, and into the model's training data.
The root must be one of the Quran's roots (otherwise there is nothing to show); other lines are reported and skipped.
"""
import collections
import difflib
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arabic import normalize_word  # noqa: E402

HAS_LETTER = re.compile('[\u0621-\u064A\u0671]')


def load_site_ayat(path):
    src = open(path, encoding='utf-8').read()
    start = src.index('[', src.index('var all_ayat'))
    body = src[start:]
    body = body[:body.index('\n];') + 2]
    body = re.sub(r',\s*}', '}', body)
    body = re.sub(r',\s*]', ']', body)
    return [(a['sura_id'], a['verse_id'], a['text']) for a in json.loads(body)]


def load_morphology(path):
    words = collections.OrderedDict()
    for line in open(path, encoding='utf-8'):
        line = line.rstrip('\n')
        if not line:
            continue
        loc, text, pos, feats = line.split('\t')
        s, a, w, _seg = map(int, loc.split(':'))
        tags = feats.split('|')
        rec = words.setdefault((s, a, w), {'segments': [], 'root': None, 'lemma': None, 'pos': None})
        root = next((t[5:] for t in tags if t.startswith('ROOT:')), None)
        lemma = next((t[4:] for t in tags if t.startswith('LEM:')), None)
        kind = 'pref' if 'PREF' in tags else 'suff' if 'SUFF' in tags else 'stem'
        rec['segments'].append([kind, text])
        if root and not rec['root']:
            rec['root'], rec['lemma'], rec['pos'] = root, lemma, (tags[0] if tags[0] in ('PN', 'ADJ', 'ACT_PCPL', 'PASS_PCPL', 'VN') else pos)
        elif kind == 'stem' and not rec['lemma']:
            rec['lemma'], rec['pos'] = lemma, pos
    return words


def align(corpus_words, site_tokens):
    """Map each corpus word to a [first, last] range of site tokens by aligning letter skeletons."""
    c_chars, c_owner, s_chars, s_owner = [], [], [], []
    for i, w in enumerate(corpus_words):
        for ch in normalize_word(w):
            c_chars.append(ch); c_owner.append(i)
    for i, w in enumerate(site_tokens):
        for ch in normalize_word(w):
            s_chars.append(ch); s_owner.append(i)
    hits = collections.defaultdict(list)
    matcher = difflib.SequenceMatcher(None, c_chars, s_chars, autojunk=False)
    for a, b, size in matcher.get_matching_blocks():
        for k in range(size):
            hits[c_owner[a + k]].append(s_owner[b + k])
    ranges = []
    for i in range(len(corpus_words)):
        if hits[i]:
            ranges.append([min(hits[i]), max(hits[i])])
        else:  # nothing matched: fall back to the proportional position
            j = min(len(site_tokens) - 1, round(i * len(site_tokens) / max(1, len(corpus_words))))
            ranges.append([j, j])
    # a stray letter match (usually a hamza) must not pull a word back onto its neighbour's token
    for i in range(1, len(ranges)):
        lo, hi = ranges[i]
        prev_hi = ranges[i - 1][1]
        if lo <= prev_hi < hi:
            ranges[i][0] = prev_hi + 1
    return ranges


def load_extra(path, roots):
    pairs, skipped = [], []
    if not path:
        return pairs
    known = {normalize_word(r): r for r in roots}
    for n, line in enumerate(open(path, encoding='utf-8'), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        parts = line.split('\t')
        if len(parts) < 2:
            skipped.append((n, line, 'expected word<TAB>root')); continue
        word, root = parts[0].strip(), parts[1].replace(' ', '').strip()
        if root not in roots and normalize_word(root) in known:
            root = known[normalize_word(root)]
        if root not in roots:
            skipped.append((n, line, 'root not in the Quran')); continue
        pairs.append((word, root))
    for n, line, why in skipped:
        print(f'extra line {n} skipped ({why}): {line}')
    return pairs


def main(morph_path, data_js, out_dir, extra_path=None):
    os.makedirs(out_dir, exist_ok=True)
    words = load_morphology(morph_path)
    site = load_site_ayat(data_js)
    ayah_index = {(s, a): i for i, (s, a, _t) in enumerate(site)}
    by_ayah = collections.defaultdict(list)
    for (s, a, w), rec in words.items():
        rec['uthmani'] = ''.join(t for _k, t in rec['segments'])
        by_ayah[(s, a)].append((w, rec))

    records = []
    for (s, a, text) in site:
        tokens = [t for t in text.split() if HAS_LETTER.search(t)]
        entries = sorted(by_ayah[(s, a)], key=lambda e: e[0])
        ranges = align([rec['uthmani'] for _w, rec in entries], tokens)
        for (w, rec), (lo, hi) in zip(entries, ranges):
            records.append({
                'ref': [s, a, w], 'ayah': ayah_index[(s, a)], 'tok': [lo, hi],
                'uthmani': rec['uthmani'], 'site': ' '.join(tokens[lo:hi + 1]),
                'root': rec['root'], 'lemma': rec['lemma'], 'pos': rec['pos'], 'segments': rec['segments'],
            })

    with open(os.path.join(out_dir, 'words.jsonl'), 'w', encoding='utf-8') as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + '\n')

    rooted = [r for r in records if r['root']]
    root_count = collections.Counter(r['root'] for r in rooted)
    roots = sorted(root_count, key=lambda r: (-root_count[r], r))
    root_id = {r: i for i, r in enumerate(roots)}
    lemma_key = sorted({(r['lemma'], r['root'], r['pos']) for r in rooted}, key=lambda k: (root_id[k[1]], k[0]))
    lemma_id = {k: i for i, k in enumerate(lemma_key)}

    # forms per root, in site spelling; occurrences packed as ayahIndex * 256 + first token index
    forms = [collections.OrderedDict() for _ in roots]
    for r in rooted:
        key = (r['site'], lemma_id[(r['lemma'], r['root'], r['pos'])])
        occ = forms[root_id[r['root']]].setdefault(key, [])
        packed = r['ayah'] * 256 + r['tok'][0]
        if r['tok'][1] != r['tok'][0]:
            packed = [packed, r['tok'][1] - r['tok'][0]]  # rare: one corpus word spans several site tokens
        occ.append(packed)
    assert max(r['tok'][0] for r in records) < 256

    lookup = collections.defaultdict(collections.Counter)
    for r in rooted:
        for spelling in {normalize_word(r['site']), normalize_word(r['uthmani'])}:
            lookup[spelling][root_id[r['root']]] += 1

    extra = load_extra(extra_path, set(roots))
    for word, root in extra:
        key = normalize_word(word)
        if root_id[root] not in lookup[key]:
            lookup[key][root_id[root]] = 1
    with open(os.path.join(out_dir, 'extra.json'), 'w', encoding='utf-8') as f:
        json.dump(extra, f, ensure_ascii=False)

    index = {
        'meta': {
            'source': 'Quranic Arabic Corpus morphology v0.4 (corpus.quran.com), Arabic-script fork github.com/mustafa0x/quran-morphology; GNU GPL',
            'words': len(records), 'rooted_words': len(rooted), 'extra_words': len(extra), 'roots': len(roots), 'lemmas': len(lemma_key),
            'occurrence': 'ayahIndex*256 + token index (tokens of the site text with letters only); [packed, extraTokens] when a word spans several tokens',
        },
        'roots': roots,
        'lemmas': [[l, root_id[r], p] for (l, r, p) in lemma_key],
        'forms': [[[form, lem, occ] for (form, lem), occ in f.items()] for f in forms],
        'lookup': {k: [[rid, n] for rid, n in c.most_common()] for k, c in sorted(lookup.items())},
    }
    with open(os.path.join(out_dir, 'quran-roots.json'), 'w', encoding='utf-8') as f:
        json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
    amb = sum(1 for c in lookup.values() if len(c) > 1)
    print(f"words {len(records)} rooted {len(rooted)} roots {len(roots)} lemmas {len(lemma_key)} lookup keys {len(lookup)} (ambiguous {amb})")


if __name__ == '__main__':
    main(*sys.argv[1:5])
