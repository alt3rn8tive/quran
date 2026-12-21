"""Train the character-level root finder (BiGRU classifier over the 1,651 Quran roots).

Usage:
  python -I train_root_model.py OUT_DIR --holdout     # evaluation run: 10% of real Quran spellings held out
  python -I train_root_model.py OUT_DIR               # final run on everything, exports OUT_DIR/root-model/
"""
import argparse
import json
import math
import os
import random
import sys
import time

import numpy as np
import torch
import torch.nn as nn

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arabic import model_text, normalize_word  # noqa: E402

# Every letter (in its written shape) and every harakah is its own token; see arabic.model_text.
ALPHABET = list('ءآأؤإئابةتثجحخدذرزسشصضطظعغفقكلمنهوىيٱ') + list('\u0651\u064E\u064F\u0650\u064B\u064C\u064D\u0652\u0670\u0653\u0654\u0655')
CHAR_ID = {c: i + 2 for i, c in enumerate(ALPHABET)}  # 0 pad, 1 unknown
MAX_LEN = 40


def encode(word):
    ids = [CHAR_ID.get(c, 1) for c in model_text(word)[:MAX_LEN]]
    return ids + [0] * (MAX_LEN - len(ids)), max(1, len(ids))


class RootNet(nn.Module):
    def __init__(self, n_roots, emb=64, hidden=128):
        super().__init__()
        self.emb = nn.Embedding(len(ALPHABET) + 2, emb, padding_idx=0)
        self.gru = nn.GRU(emb, hidden, num_layers=2, bidirectional=True, batch_first=True, dropout=0.2)
        self.drop = nn.Dropout(0.3)
        self.out = nn.Linear(2 * hidden, n_roots)

    def forward(self, x, lengths):
        e = self.emb(x)
        packed = nn.utils.rnn.pack_padded_sequence(e, lengths.cpu(), batch_first=True, enforce_sorted=False)
        _, h = self.gru(packed)  # h: [layers*2, B, H]
        top = torch.cat([h[-2], h[-1]], dim=1)
        return self.out(self.drop(top))


def load(out_dir):
    rows = [json.loads(line) for line in open(os.path.join(out_dir, 'train.jsonl'), encoding='utf-8')]
    roots = json.load(open(os.path.join(out_dir, 'quran-roots.json'), encoding='utf-8'))['roots']
    return rows, roots


def tensors(rows, root_id):
    X = np.zeros((len(rows), MAX_LEN), dtype=np.int64)
    L = np.zeros(len(rows), dtype=np.int64)
    Y = []
    for i, r in enumerate(rows):
        X[i], L[i] = encode(r['x'])
        Y.append([(root_id[k], v) for k, v in r['y'].items()])
    return torch.from_numpy(X), torch.from_numpy(L), Y


def evaluate(model, words, golds, root_id, roots, k=3):
    model.eval()
    enc = [encode(w) for w in words]
    X = torch.tensor([e[0] for e in enc])
    L = torch.tensor([e[1] for e in enc])
    with torch.no_grad():
        p = torch.softmax(model(X, L), dim=1)
    top = p.topk(k, dim=1).indices.tolist()
    hit1 = sum(1 for t, g in zip(top, golds) if roots[t[0]] in g)
    hitk = sum(1 for t, g in zip(top, golds) if any(roots[j] in g for j in t))
    return hit1, hitk, top


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out_dir')
    ap.add_argument('--holdout', action='store_true')
    ap.add_argument('--epochs', type=int, default=14)
    args = ap.parse_args()
    torch.manual_seed(7); random.seed(7)
    torch.set_num_threads(int(os.environ.get('THREADS', '4')))

    rows, roots = load(args.out_dir)
    root_id = {r: i for i, r in enumerate(roots)}
    held = []
    if args.holdout:
        # hide 10% of Quran words in every spelling (vowelled, bare, ...): grouped by skeleton
        real = sorted({r['k'] for r in rows if r['src'] == 'real'})
        random.shuffle(real)
        held_k = set(real[:len(real) // 10])
        held = [r for r in rows if r['k'] in held_k and r['src'] == 'real']
        rows = [r for r in rows if r['k'] not in held_k]
    # real spellings matter most: show them twice per epoch
    rows = rows + [r for r in rows if r['src'] == 'real']
    X, L, Y = tensors(rows, root_id)
    print(f'train rows {len(rows)} held {len(held)}', flush=True)

    modern = [line.rstrip('\n').split('\t') for line in open(os.path.join(os.path.dirname(__file__), '..', 'data', 'modern_words.tsv'), encoding='utf-8')]
    lookup = json.load(open(os.path.join(args.out_dir, 'quran-roots.json'), encoding='utf-8'))['lookup']
    unseen = [(w, r) for w, r in modern if normalize_word(w) not in lookup]

    model = RootNet(len(roots))
    opt = torch.optim.AdamW(model.parameters(), lr=3e-3, weight_decay=1e-4)
    batch = 256
    steps = args.epochs * math.ceil(len(rows) / batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=3e-3, total_steps=steps, pct_start=0.1)
    for epoch in range(args.epochs):
        model.train()
        order = torch.randperm(len(rows))
        t0, total = time.time(), 0.0
        for s in range(0, len(rows), batch):
            idx = order[s:s + batch]
            target = torch.zeros(len(idx), len(roots))
            for j, i in enumerate(idx.tolist()):
                for rid, v in Y[i]:
                    target[j, rid] = v
            logits = model(X[idx], L[idx])
            loss = -(target * torch.log_softmax(logits, 1)).sum(1).mean()
            opt.zero_grad(); loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(); sched.step()
            total += loss.item() * len(idx)
        msg = f'epoch {epoch + 1} loss {total / len(rows):.4f} {time.time() - t0:.0f}s'
        if held:
            h1, h3, _ = evaluate(model, [r['x'] for r in held], [set(r['y']) for r in held], root_id, roots)
            msg += f' | held-out Quran words top1 {h1}/{len(held)} ({h1 / len(held):.1%}) top3 {h3 / len(held):.1%}'
        if unseen:
            m1, m3, _ = evaluate(model, [w for w, _ in unseen], [{r} for _, r in unseen], root_id, roots)
            msg += f' | modern words top1 {m1}/{len(unseen)} top3 {m3}/{len(unseen)}'
        print(msg, flush=True)

    if unseen:
        _, _, top = evaluate(model, [w for w, _ in unseen], [{r} for _, r in unseen], root_id, roots)
        misses = [(w, g, [roots[j] for j in t]) for (w, g), t in zip(unseen, top) if roots[t[0]] != g]
        print('modern misses:', misses)
    # the model alone on every real spelling it was trained on (the page itself answers these by exact lookup)
    real = {}
    for r in rows:
        if r['src'] == 'real':
            real[r['x']] = set(r['y'])
    t1, t3, _ = evaluate(model, list(real), list(real.values()), root_id, roots)
    print(f'model alone on trained Quran spellings: top1 {t1}/{len(real)} ({t1 / len(real):.2%}) top3 {t3 / len(real):.2%}')
    if not args.holdout:
        export(model, roots, os.path.join(args.out_dir, 'root-model'))


def export(model, roots, path):
    """Weights as int8 with one float scale per output row (gzip-friendly), plus a JSON manifest."""
    os.makedirs(path, exist_ok=True)
    model.eval()
    tensors_out, blobs, offset = [], [], 0
    for name, t in model.state_dict().items():
        a = t.detach().float().numpy()
        if a.ndim == 2:
            scale = np.maximum(np.abs(a).max(axis=1), 1e-8) / 127.0
            q = np.clip(np.round(a / scale[:, None]), -127, 127).astype(np.int8)
            blobs += [scale.astype(np.float32).tobytes(), q.tobytes()]
            tensors_out.append({'name': name, 'shape': list(a.shape), 'dtype': 'int8', 'offset': offset})
            offset += scale.nbytes + q.nbytes
        else:
            blobs.append(a.astype(np.float32).tobytes())
            tensors_out.append({'name': name, 'shape': list(a.shape), 'dtype': 'float32', 'offset': offset})
            offset += a.astype(np.float32).nbytes
        pad = (-offset) % 4
        blobs.append(b'\0' * pad); offset += pad
    with open(os.path.join(path, 'weights.bin'), 'wb') as f:
        f.write(b''.join(blobs))
    manifest = {'format': 'quran-root-bigru-v1', 'alphabet': ''.join(ALPHABET), 'max_len': MAX_LEN,
                'hidden': model.gru.hidden_size, 'layers': model.gru.num_layers, 'roots': roots, 'tensors': tensors_out}
    with open(os.path.join(path, 'model.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False)
    torch.save(model.state_dict(), os.path.join(path, 'model.pt'))
    print('exported', path, offset, 'bytes')


if __name__ == '__main__':
    main()
