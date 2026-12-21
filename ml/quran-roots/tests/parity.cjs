// node tests/parity.cjs SITE_DIR PY_JSON : the browser implementation must agree with PyTorch (int8 weights)
const fs = require('fs'), path = require('path');
const QR = require(path.resolve(process.argv[2], 'js/quran-roots.js'));
const dir = path.join(process.argv[2], 'models/quran-roots-v1');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'model.json'), 'utf8'));
const buf = fs.readFileSync(path.join(dir, 'weights.bin'));
const model = new QR.RootModel(manifest, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const ref = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
let agree = 0, maxDiff = 0; const t0 = Date.now();
for (const r of ref) {
  const top = model.predict(r.word, 3)[0];
  if (top.root === r.int8) agree++;
  maxDiff = Math.max(maxDiff, Math.abs(top.probability - r.p));
}
console.log(`JS vs PyTorch (same int8 weights) top1 agree ${agree}/${ref.length}, max prob diff ${maxDiff.toFixed(5)}, ${((Date.now() - t0) / ref.length).toFixed(2)} ms/word`);
