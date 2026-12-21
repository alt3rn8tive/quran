"""python -I tests/parity.py MODEL_DIR WORDS_TSV OUT_JSON : PyTorch predictions (float and int8-dequantised) for the JS parity check."""
import json, os, sys
import numpy as np, torch
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts'))
from train_root_model import RootNet, encode
from arabic import normalize_word
mdir, words_tsv, out = sys.argv[1:4]
manifest = json.load(open(os.path.join(mdir, 'model.json'), encoding='utf-8'))
roots = manifest['roots']
model = RootNet(len(roots)); model.load_state_dict(torch.load(os.path.join(mdir, 'model.pt'))); model.eval()
words = [l.split('\t')[0] for l in open(words_tsv, encoding='utf-8') if l.strip()]
def run(m):
    X = torch.tensor([encode(w)[0] for w in words]); L = torch.tensor([encode(w)[1] for w in words])
    with torch.no_grad(): return torch.softmax(m(X, L), 1).numpy()
p = run(model)
sd = model.state_dict()
for k, v in sd.items():
    if v.ndim == 2:
        s = v.abs().amax(1, keepdim=True).clamp_min(1e-8) / 127
        sd[k] = torch.clamp(torch.round(v / s), -127, 127) * s
model.load_state_dict(sd); q = run(model)
res = [{'word': w, 'float': roots[int(a.argmax())], 'int8': roots[int(b.argmax())], 'p': float(b.max())} for w, a, b in zip(words, p, q)]
print('float vs int8 top1 agree', sum(r['float'] == r['int8'] for r in res), '/', len(res))
json.dump(res, open(out, 'w'), ensure_ascii=False)
