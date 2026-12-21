"""Rebuild the root index and retrain the root finder, then copy both into the site.

    python -I ml/quran-roots/scripts/rebuild.py --site .            (from the site folder)

Steps: build_index.py -> make_training_data.py -> train_root_model.py (final run) -> copy to
data/quran-roots.json and models/quran-roots-v1/. Takes ~20 minutes on a 4-core CPU, no GPU needed.
To teach it more words, add "word<TAB>root" lines to ml/quran-roots/data/extra_words.tsv first.
Add --holdout-eval to also run the evaluation (10% of Quran spellings hidden) before the final run.
"""
import argparse
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, '..', 'data')


def run(*args):
    print('+', ' '.join(args), flush=True)
    subprocess.run([sys.executable, '-I', *args], check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--site', default='.')
    ap.add_argument('--morphology', default=os.path.join(DATA, 'quran-morphology.txt'))
    ap.add_argument('--extra', default=os.path.join(DATA, 'extra_words.tsv'))
    ap.add_argument('--work', default=os.path.join(HERE, '..', 'work'))
    ap.add_argument('--epochs', default='14')
    ap.add_argument('--holdout-eval', action='store_true')
    a = ap.parse_args()
    run(os.path.join(HERE, 'build_index.py'), a.morphology, os.path.join(a.site, 'js', 'data.js'), a.work, a.extra)
    run(os.path.join(HERE, 'make_training_data.py'), a.work)
    if a.holdout_eval:
        run(os.path.join(HERE, 'train_root_model.py'), a.work, '--holdout', '--epochs', a.epochs)
    run(os.path.join(HERE, 'train_root_model.py'), a.work, '--epochs', a.epochs)
    shutil.copy(os.path.join(a.work, 'quran-roots.json'), os.path.join(a.site, 'data', 'quran-roots.json'))
    dest = os.path.join(a.site, 'models', 'quran-roots-v1')
    os.makedirs(dest, exist_ok=True)
    for name in ('model.json', 'weights.bin'):
        shutil.copy(os.path.join(a.work, 'root-model', name), os.path.join(dest, name))
    print('Done. Run npm run release before publishing.')


if __name__ == '__main__':
    main()
