// Keep the published Quran corpus and the model's compiler bytes unchanged.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const output = path.join(root, 'src/generated');
fs.mkdirSync(output, { recursive: true });
for (const [source, target, exports] of [
    ['data.js', 'corpus.mjs', 'all_ayat, all_suwar'],
    ['query-builder.js', 'query-builder.mjs', 'QuranQueryBuilder']
]) {
    const code = fs.readFileSync(path.join(root, 'js', source), 'utf8');
    fs.writeFileSync(path.join(output, target), code + '\nexport { ' + exports + ' };\n');
}
