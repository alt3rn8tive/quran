# Quran verse retrieval

The questions page offers two kinds of results. The topic catalog in `data/quran-questions.json` supplies written answer points and verse references. For other questions the page searches the Quran's words and can optionally rank related verses with E5. E5 returns references and similarity scores. The UI resolves every reference against the bundled text and displays the original ayah. Similarity measures retrieval relevance and does not establish that a verse answers a question.

The embedding index contains all 6,236 numbered ayat from the site's `js/data.js`. It uses the query and passage prefixes from the multilingual E5 model card, then mean pools and normalizes the hidden states. Normalization removes vocalization and pause marks for ranking only. Each ayah is indexed as the mean of three embeddings: the ayah alone, the ayah with one neighbor on each side, and the ayah with up to three neighbors on each side within its surah (shrunk to at most 250 words). The mean is not renormalized. The index stores vectors as little-endian signed 16-bit integers. Since v3 the index also mixes in an embedding of each verse's explanation from Tafsir al-Muyassar and al-Mukhtasar (weight 0.6 for tafsir, 0.4 for the verse windows); only vectors are shipped, no tafsir text, and there are no runtime inference services.

## Ranking on the page

When the reader asks for related verses, the page combines two rankings with reciprocal rank fusion (`QuranQuestions.fuse`, k = 10):

1. A loose keyword ranking. Words are lightly stemmed (attached prefixes such as و ف ب ال and suffixes such as ها هم ون ات), and a short concept list in `js/quran-questions.js` adds the Quranic wording of everyday terms (for example القمار → الميسر, الجنة → جنات الفردوس عدن). Concept words count at 0.6 weight, or at full weight when the question's own word never occurs in the Quran.
2. The worker's top 60 E5 results. The concept words are appended to the E5 query.

The plain keyword list shown before the model is downloaded keeps the stricter rule that a verse must contain at least half of the question's words.

The model retains the quantized encoder and 15,916 of the 250,037 token embedding rows. The subset preserves all Arabic token pieces, special tokens and the pieces used by the corpus and retrieval prefixes. The build checks exact tokenization parity with full E5 on 6,256 corpus and benchmark inputs, then checks embedding parity on 25 probes. The longest verse in this build uses 226 tokens. See the [model notice](MODEL-NOTICE.md) for the model and license.

The website loads the module worker after the user requests semantic retrieval. The worker verifies asset sizes and hashes before loading them and uses the site's existing Transformers.js/WASM runtime. The release's manifest records the corpus SHA-256 and first-load asset sizes.

## Build

Use Node.js and Python 3.12 with `numpy==2.2.6`, `onnx==1.17.0`, `onnxruntime==1.22.1`, `tokenizers==0.21.4` and `transformers==4.51.3`. The existing planner development environment also meets these requirements.

```sh
OMP_NUM_THREADS=2 MKL_NUM_THREADS=2 TOKENIZERS_PARALLELISM=false \
python ml/quran-questions/build_index.py \
  --from-bundle models/quran-questions-e5-v3 \
  --output /workspace/work/quran-questions/e5-v3
```

`--from-bundle` reuses the Arabic model of an earlier release after checking its files against that release's manifest. Without it, pass `--cache DIR` and the build downloads the pinned ONNX conversion, verifies its input hashes and creates the Arabic subset again. Before publishing an update, compare references against the current Quran corpus and use a new artifact directory for the release.

## Verification

`benchmark.json` holds 227 questions: the 20 original development questions plus 207 written for v2, split into `dev` (used while tuning) and `test` (held out). Each case names one or more reference ayat that would support an answer. The bundled `benchmark-report.json` records the CPU results of the E5 index alone. The test counts cases with any preselected ayah in the first 12 results. Human review of question coverage and judgment of other relevant ayat would require a separate evaluation.

Serve the repository locally and run the following with Playwright installed and Chromium available. The test downloads the deployed assets, verifies that all requests stay on the same origin, runs the production worker and checks ranked results and input validation.

```sh
node ml/quran-questions/check-browser.cjs http://127.0.0.1:8780/quran/
```

Results on the 227 questions (a preselected ayah in the first 12 results; dev / test):

| Ranking | Dev (124) | Test (103) |
| --- | --- | --- |
| v1 keyword list | 43 | 36 |
| v1 E5 search | 64 | 57 |
| v2 loose keyword ranking | 85 | 68 |
| v2 E5 search with concept words | 88 | 73 |
| v2 combined ranking shown on the page | 98 | 80 |

The v1 E5 index found a preselected reference for 10 of the original 20 questions; the v2 combined ranking finds one for 15. `check-browser.cjs` runs the v2 worker in Chromium WASM without concept words and found a preselected reference in its first 12 results for 162 of 227 questions. The metric measures retrieval coverage on this sample, which was written by the same author as the concept list; coverage and relevance for new question phrasing will vary.

## v3: fine-tuned model, tafsir-enriched index and tafsir keywords

The v3 encoder was fine-tuned on the free cloud CPU (450 steps, batch 64, contrastive loss) starting from the v2 Arabic model. Training data: 11,811 Arabic questions with their verses, covering every one of the 6,236 verses (about 2,500 of them need several verses, such as whole stories), after removing 702 questions close to any benchmark question; plus 55,677 phrase-to-verse pairs drawn from Tafsir al-Muyassar, al-Mukhtasar and al-Sa'di. The questions were written with help from AI assistants reading each verse's tafsir. Some topics were chosen after reading dev questions the model missed, so only the test split and AyaTEC are clean held-out measures.

The page also loads `tafsir-terms.json` (about 1.8 MB, 0.6 MB compressed) with meaning search: stemmed words of each verse's Muyassar and Mukhtasar explanation with counts, built with the page's own `keywords()`. `QuranQuestions.createTermIndex` ranks verses by these words with the same BM25 scoring, and `fuse` combines three rankings: verse keywords, meaning search and tafsir keywords. If the file cannot be loaded, the page fuses the first two.

A second, independent test set was used: 213 answerable questions of the Qur'an QA 2023 shared task (AyaTEC, CC BY-NC-ND 4.0), evaluation only, never trained on.

| Ranking (first 12 results) | This benchmark, dev / test / all | AyaTEC (213) |
| --- | --- | --- |
| v2 combined ranking on the page | 97 / 81 / 178 | 154 |
| v3 combined ranking on the page | 114 / 93 / 207 | 168 |
| v3 without the tafsir keyword ranking | 111 / 88 / 199 | 169 |

`check-browser.cjs` (Chromium WASM, no concept words) finds a preselected reference for 195 of 227 questions, up from 162.

A cross-encoder reranker (6 layers, rereading the top 30 candidates) was also trained. It added at most 2 hits per test set, lowered the rank of the first correct verse, and int8 quantization blurred its scores, so it is not shipped; its code is kept in the training kit. The training kit with scripts and data is kept outside the website.
