// node tests/index_check.cjs SITE_DIR : checks the root index against the corpus and the page helpers
const fs = require('fs'), path = require('path');
const site = process.argv[2];
const QR = require(path.resolve(site, 'js/quran-roots.js'));
const data = JSON.parse(fs.readFileSync(path.join(site, 'data/quran-roots.json'), 'utf8'));
const idx = new QR.RootIndex(data);
const src = fs.readFileSync(path.join(site, 'js/data.js'), 'utf8');
const all_ayat = new Function(src + '; return all_ayat;')();
function show(q) {
  const r = idx.candidates(q, null);
  console.log(q, '=>', r.candidates.map(c => c.root + ':' + c.source + ':' + c.occurrences).join(' '), r.needsModel ? '(needs model)' : '');
  return r;
}
['كتب', 'ك ت ب', 'يعلمون', 'الصابرين', 'رد', 'مكتبة', 'الصلاة', 'الصلوة', 'يا قوم', 'ملك', 'آمنوا', 'السماوات'].forEach(show);
const d = idx.details(idx.rootId('كتب'));
console.log(d.letters, d.lemmas.length, d.lemmas.slice(0, 3).map(g => g.lemma + '(' + g.posLabel + ',' + g.count + '): ' + g.forms.slice(0, 5).map(f => f.text + ' ' + f.count).join(', ')));
const forms = d.lemmas.flatMap(g => g.forms);
const ayat = QR.ayatFor(forms, all_ayat);
console.log('ayat', ayat.length, 'first', ayat[0].sura + ':' + ayat[0].verse, ayat[0].parts.filter(p => p.mark).map(p => p.text).join(','));
// every marked token must normalise to the form we said is there
let bad = 0, total = 0;
for (let rid = 0; rid < data.roots.length; rid++) {
  for (const [form, , occ] of data.forms[rid]) {
    for (let p of occ) {
      let span = 0; if (Array.isArray(p)) { span = p[1]; p = p[0]; }
      const toks = QR.siteTokens(all_ayat[Math.floor(p / 256)].text).slice(p % 256, p % 256 + span + 1).join(' ');
      total++; if (toks !== form) bad++;
    }
  }
}
console.log('occurrence check', total - bad, '/', total);
console.log('search link length', QR.searchLink(forms).length);
