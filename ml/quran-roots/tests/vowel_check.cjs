const fs = require('fs'), path = require('path');
const QR = require(path.resolve(process.argv[2], 'js/quran-roots.js'));
const idx = new QR.RootIndex(JSON.parse(fs.readFileSync(path.join(process.argv[2], 'data/quran-roots.json'), 'utf8')));
for (const q of ['ايمانهم', 'أَيْمَانهم', 'إيمانهم', 'اليم', 'الأليم', 'علم', 'تعدوا']) {
  const r = idx.candidates(q, null);
  console.log(q, '| roots:', r.candidates.map(c => c.root).join(','), '| vowellings', r.vowellings.length + ':', r.vowellings.slice(0, 8).map(v => v.text + '(' + v.root + ' ' + v.count + ')').join(' '), r.needsModel ? '| model' : '');
}
