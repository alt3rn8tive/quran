"""Arabic normalisation shared by the index builder and the model trainer.

The browser copy lives in js/quran-roots.js (normalizeWord); keep them in step.
"""
import re

DIACRITICS = re.compile('[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]')
LETTERS = re.compile('[^\u0621-\u064A]')

_MAP = str.maketrans({
    '\u0671': 'ا',  # alef wasla
    'أ': 'ا', 'إ': 'ا', 'آ': 'ا',
    'ى': 'ي',
    'ة': 'ه',
    'ؤ': 'ء', 'ئ': 'ء',
})


def normalize_word(text):
    """Skeleton used for lookup and as model input: no diacritics, unified alef/ya/ta marbuta/hamza seats."""
    text = DIACRITICS.sub('', text).translate(_MAP)
    return LETTERS.sub('', text)


def normalize_root(text):
    """Roots are compared on the same skeleton (the corpus spells hamza roots with أ)."""
    return normalize_word(text)


# ---- model input: every letter and every harakah is its own token ------------------------------
# Letters keep their written shape (أ إ آ ٱ ة ى ؤ ئ stay distinct); marks after a letter are put in
# a fixed order so that the same vowelling always gives the same token sequence.
MARK_ORDER = '\u0651\u064E\u064F\u0650\u064B\u064C\u064D\u0652\u0670\u0653\u0654\u0655'
MARKS = set(MARK_ORDER)
KEEP = re.compile('[^\u0621-\u063A\u0641-\u064A\u0671' + MARK_ORDER + ']')


def model_text(text):
    text = KEEP.sub('', text)
    out, marks = [], []
    for ch in text:
        if ch in MARKS:
            if out:  # a mark with no letter before it is dropped
                marks.append(ch)
        else:
            out.extend(sorted(set(marks), key=MARK_ORDER.index)); marks = []
            out.append(ch)
    out.extend(sorted(set(marks), key=MARK_ORDER.index))
    return ''.join(out)


def strip_marks(text, keep_probability=0.0, rng=None):
    """Remove harakat (all of them, or each one with 1 - keep_probability)."""
    return ''.join(c for c in text if c not in MARKS or (rng is not None and rng.random() < keep_probability))
