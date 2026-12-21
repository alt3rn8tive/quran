describe('Questions from the Quran', function () {
    var corpus;

    beforeAll(function () {
        corpus = QuranQuestions.createCorpus(all_ayat, all_suwar);
    });

    it('reads a reference or bounded same-surah range directly from the corpus', function () {
        expect(corpus.reference('ما نص الآية ٢٥٥ من سورة البقرة؟')[0]).toEqual(
            corpus.verse('2:255'),
        );
        expect(
            corpus.reference('۱۱۲:۱–۴').map(function (verse) {
                return verse.ref;
            }),
        ).toEqual(['112:1', '112:2', '112:3', '112:4']);
        expect(corpus.reference('2:999')).toEqual([]);
        expect(corpus.reference('1:7-8')).toEqual([]);
    });

    it('ignores question scaffolding when finding literal occurrences', function () {
        var verses = corpus.search('أين ذكرت البعوضة؟');
        expect(
            verses.map(function (verse) {
                return verse.ref;
            }),
        ).toEqual(['2:26']);
        expect(verses[0].href).toBe('#!/surah?id=2#ayah-26');
        expect(corpus.search('ما سعر الدولار اليوم؟')).toEqual([]);
    });

    it('matches attached prefixes and suffixes when finding words', function () {
        var refs = corpus
            .search('ماذا قال القرآن عن المكيال والموازين؟')
            .map(function (verse) {
                return verse.ref;
            });
        expect(refs).toContain('11:85');
    });

    it('adds the Quranic wording of everyday terms to a loose search', function () {
        expect(QuranQuestions.expansion('هل القمار حرام؟')).toContain('الميسر');
        var refs = corpus
            .search('هل القمار حرام؟', { loose: true })
            .map(function (verse) {
                return verse.ref;
            });
        expect(refs.slice(0, 12)).toContain('5:90');
        expect(corpus.search('ما سعر الدولار اليوم؟')).toEqual([]);
    });

    it('ranks verses found by both keyword and meaning search first', function () {
        expect(
            QuranQuestions.fuse(['1:1', '2:2', '3:3'], ['4:4', '2:2', '5:5']),
        ).toEqual(['2:2', '1:1', '4:4', '3:3', '5:5']);
        expect(QuranQuestions.fuse(['1:1', '2:2'], [], 1)).toEqual(['1:1']);
        expect(
            QuranQuestions.fuse(['1:1', '2:2'], ['3:3', '1:1'], 3, ['2:2', '1:1']),
        ).toEqual(['1:1', '2:2', '3:3']);
    });

    it('searches the tafsir keyword index with the same word matching', function () {
        var ayat = [
            { sura_id: 1, verse_id: 1, text: '' },
            { sura_id: 2, verse_id: 219, text: '' },
            { sura_id: 24, verse_id: 30, text: '' },
        ];
        var words = function (text) {
            return QuranQuestions.keywords(text);
        };
        var texts = [
            'الثناء على الله',
            'يسألونك عن حكم القمار والخمر',
            'أمر المؤمنين بغض البصر وحفظ الفروج',
        ];
        var terms = {};
        var lengths = texts.map(function (text, index) {
            words(text).forEach(function (word) {
                (terms[word] = terms[word] || []).push(index, 1);
            });
            return words(text).length;
        });
        var index = QuranQuestions.createTermIndex(
            { version: 1, lengths: lengths, terms: terms },
            ayat,
        );
        expect(index.search('ما حكم غض البصر؟')[0]).toBe('24:30');
        expect(index.search('هل القمار حرام؟')[0]).toBe('2:219');
        expect(function () {
            QuranQuestions.createTermIndex({ version: 2 }, ayat);
        }).toThrow();
    });

    it('does not apply a prepared answer to a materially changed question', function () {
        var catalog = QuranQuestions.createCatalog(
            {
                version: 1,
                topics: [
                    {
                        id: 'paradise',
                        question: 'كيف أدخل الجنة؟',
                        aliases: ['ما أسباب دخول الجنة؟'],
                        points: [
                            { text: 'الإيمان وعمل الصالحات', refs: ['4:124'] },
                        ],
                    },
                ],
            },
            corpus,
        );
        var answer = catalog.answer('من فضلك كيف أَدْخُلُ الجنة في القرآن؟');
        expect(answer.id).toBe('paradise');
        expect(answer.points[0].verses[0].text).toBe(
            corpus.verse('4:124').text,
        );
        expect(catalog.answer('هل أدخل الجنة دون إيمان؟')).toBeNull();
    });

    it('rejects missing evidence before rendering a prepared answer', function () {
        expect(function () {
            QuranQuestions.createCatalog(
                {
                    version: 1,
                    topics: [
                        {
                            id: 'invalid',
                            question: 'سؤال',
                            aliases: [],
                            points: [{ text: 'جواب', refs: ['4:999'] }],
                        },
                    ],
                },
                corpus,
            );
        }).toThrowError('Unknown verse reference');
    });
});
