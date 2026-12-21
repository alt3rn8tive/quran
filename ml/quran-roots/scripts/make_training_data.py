"""Training data for the root finder (word -> Quran root). Every letter and every harakah is one token.

Sources, all derived from the Quranic Arabic Corpus (plus the optional extra word list):
  real   every Quran word in site (imla'i) and Uthmani spelling: fully vowelled, without harakat,
         partly vowelled, and as a bare skeleton, so the model works however the user types
  recomb the word's own stem with other prefixes / suffixes (unseen but plausible forms)
  tmpl   sound triliteral roots poured into common patterns, vowelled and bare (teaches pattern
         stripping for words that never occur in the Quran, such as مكتبة / استغفار / تعليم)

Usage: python -I make_training_data.py OUT_DIR   (reads words.jsonl, quran-roots.json, extra.json)
Writes OUT_DIR/train.jsonl ({"x": text, "k": skeleton, "y": {root: weight}, "src": ...})
"""
import collections
import json
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arabic import model_text, normalize_word, strip_marks  # noqa: E402

rng = random.Random(13)

NOUN_PREFIXES = ['', 'ال', 'وال', 'فال', 'بال', 'كال', 'لل', 'و', 'ف', 'ب', 'ل', 'ك']
NOUN_SUFFIXES = ['', 'ه', 'ات', 'ون', 'ين', 'ان', 'ي', 'ك', 'هم', 'ها', 'كم', 'نا', 'هما', 'تهم', 'ته', 'تها', 'تنا']
VERB_PREFIXES = ['', 'و', 'ف', 'س', 'وس', 'فس', 'ل', 'ول', 'فل']
VERB_SUFFIXES = ['', 'وا', 'ون', 'ين', 'ت', 'تم', 'نا', 'ن', 'ه', 'ها', 'هم', 'كم', 'ني', 'ك', 'وه', 'ونه', 'ان']

# patterns over f-ʿ-l slots (1, 2, 3); a/i/u short vowels, aa/ii/uu long; final "a" after a slot = ta marbuta
TEMPLATES = [
    '1a2a3a', '1a2i3a', 'ma12uu3', 'ma12a3', 'ma12a3a', 'ma12i3', 'mu12i3', 'mu1a22i3', 'mu1a22a3', 'mu1aa2i3',
    'muta1a22i3', 'muta1aa2i3', 'musta12i3', 'musta12a3', 'mun12a3', 'mu1ta2i3', 'mu1ta2a3', 'ta12ii3',
    'ta1a22u3', 'ta1aa2u3', 'isti12aa3', 'i1ti2aa3', 'in1i2aa3', 'i12aa3', '1aa2i3', '1a2ii3', '1a22aa3',
    '1u2uu3', '1i2aa3', '1a2aa3', '1a2aa3a', '1i2aa3a', 'ma1aa2i3', '1a2aa2i3', 'ma1aa2ii3', 'mu1aa2a3a',
    '1u22aa3', 'ya12u3u', 'ya12i3u', 'ya12a3u', 'tu12i3u', 'yu1a22i3u', 'yu12i3u', 'yata1a22a3u', 'yasta12i3u',
    'ista12a3a', 'i1ta2a3a', 'in1a2a3a', 'ta1a22a3a', 'ta1aa2a3a', '1aa2a3a', '1a22a3a', 'a12a3u', '1aa2uu3',
    '1a2ii3a', '1u2u3', '1a23', '1i23', '1u23a', '1a23a', 'ma12a3aat', '1aa2i3aat', 'ta12ii3aat', 'ya12a3uun',
    'ya12u3uun', 'mu12i3uun', 'mu12i3iin', '1aa2i3uun', '1aa2i3iin', 'ta1a22a3tum', '1a2a3naa',
]
VOWEL = {'a': '\u064E', 'i': '\u0650', 'u': '\u064F'}
LONG = {'aa': 'ا', 'ii': 'ي', 'uu': 'و'}
CONS = {'m': 'م', 't': 'ت', 'y': 'ي', 'n': 'ن', 's': 'س'}


def realise(template, root, ta_marbuta=None):
    """Spell a template fully vowelled: consonants get their vowel, shadda for doubled slots, sukun otherwise."""
    out = []  # [letter, marks]
    i = 0
    while i < len(template):
        c, two = template[i], template[i:i + 2]
        if c in '123' or c in CONS:
            out.append([root[int(c) - 1] if c in '123' else CONS[c], ''])
            if c in '123' and template[i + 1:i + 2] == c:
                out[-1][1] += '\u0651'; i += 1
        elif two in LONG:
            if out:
                out[-1][1] += VOWEL[two[0]]
            out.append([LONG[two], '']); i += 1
        elif c in VOWEL:
            if not out:
                out.append(['أ', VOWEL[c]] if c == 'a' else ['ا', ''])
            elif i == len(template) - 1 and c == 'a' and template[i - 1] in '123':
                out[-1][1] += VOWEL[c]; out.append(['ة', ''])
            else:
                out[-1][1] += VOWEL[c]
        i += 1
    for k, (letter, marks) in enumerate(out):  # sukun on a vowel-less consonant before another letter
        if not marks and k + 1 < len(out) and k > 0 and not (letter in 'اوي' and out[k - 1][1] in VOWEL.values()):
            out[k][1] = '\u0652'
    return model_text(''.join(l + m for l, m in out))


def variants(text):
    """The ways a user might type one word: vowelled, partly vowelled, bare letters, bare skeleton."""
    full = model_text(text)
    return {full, model_text(strip_marks(full, 0.5, rng)), strip_marks(full), normalize_word(full)} - {''}


def main(out_dir):
    words = [json.loads(line) for line in open(os.path.join(out_dir, 'words.jsonl'), encoding='utf-8')]
    rooted = [w for w in words if w['root']]
    examples = collections.defaultdict(collections.Counter)  # (src, x) -> root counts

    for w in rooted:
        for x in variants(w['site']) | variants(w['uthmani']):
            examples[('real', x)][w['root']] += 1

    # extra word/root pairs supplied by the site owner count as real words
    extra_path = os.path.join(out_dir, 'extra.json')
    for word, root in (json.load(open(extra_path, encoding='utf-8')) if os.path.exists(extra_path) else []):
        for x in variants(word):
            examples[('real', x)][root] += 3

    for w in rooted:
        stems = [t for k, t in w['segments'] if k == 'stem']
        if not stems:
            continue
        stem = model_text(stems[-1].replace('\u0670', '\u064Eا'))  # superscript alif is a written alif in imla'i
        prefs, suffs = (VERB_PREFIXES, VERB_SUFFIXES) if w['pos'] == 'V' else (NOUN_PREFIXES, NOUN_SUFFIXES)
        if len(normalize_word(stem)) < 2:
            continue
        for x in (stem, strip_marks(stem)):
            examples[('recomb', x)][w['root']] += 1
        for _ in range(2):
            x = rng.choice(prefs) + stem + rng.choice(suffs)
            examples[('recomb', rng.choice([x, strip_marks(x)]))][w['root']] += 1

    roots = json.load(open(os.path.join(out_dir, 'quran-roots.json'), encoding='utf-8'))['roots']
    sound = [r for r in roots if len(r) == 3 and not set(r) & set('اويأءؤئ') and r[1] != r[2]]
    for r in sound:
        for t in TEMPLATES:
            x = realise(t, r)
            examples[('tmpl', x)][r] += 1
            examples[('tmpl', strip_marks(x))][r] += 1
            if rng.random() < 0.3:
                x2 = rng.choice(NOUN_PREFIXES[:6]) + strip_marks(x) + rng.choice(['', 'ه', 'ات', 'ون', 'ين', 'هم'])
                examples[('tmpl', x2)][r] += 1

    real_x = {x for (src, x) in examples if src == 'real'}
    merged = collections.OrderedDict()
    for (src, x), c in examples.items():
        if not x or (src != 'real' and x in real_x):
            continue  # a string that is a real Quran word keeps its real labels only
        if src == 'real':
            merged[(x, 'real')] = ('real', c)
        elif (x, 'synth') not in merged:
            c = examples.get(('recomb', x), collections.Counter()) + examples.get(('tmpl', x), collections.Counter())
            merged[(x, 'synth')] = ('recomb' if ('recomb', x) in examples else 'tmpl', c)
    n = collections.Counter()
    with open(os.path.join(out_dir, 'train.jsonl'), 'w', encoding='utf-8') as f:
        for (x, _), (src, c) in merged.items():
            total = sum(c.values())
            f.write(json.dumps({'x': x, 'k': normalize_word(x), 'y': {r: v / total for r, v in c.items()}, 'src': src}, ensure_ascii=False) + '\n')
            n[src] += 1
    print(dict(n), 'sound roots', len(sound))


if __name__ == '__main__':
    main(sys.argv[1])
