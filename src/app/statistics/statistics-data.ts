import { highlightRanges } from '../core/quran-engine.mjs';

// Count the letters and tokens of the bundled, numbered ayat.
export type Marks = 'ignore' | 'keep';
export type Metric = 'words' | 'letters';

export interface StatisticsAyah {
    sura_id: number;
    verse_id: number;
    text: string;
}

interface Token {
    text: string;
    start: number;
    end: number;
}

export interface WordRow {
    key: string;
    count: number;
    verseIds: number[];
}

export interface LetterRow {
    letter: string;
    count: number;
    percentage: number;
}

export interface VerseRow extends StatisticsAyah {
    tokens: Token[];
    wordCount: number;
    letterCount: number;
}

export interface Statistics {
    verses: VerseRow[];
    words: WordRow[];
    letters: LetterRow[];
    ayahCount: number;
    totalWords: number;
    totalLetters: number;
    distinctWords: number;
    singletons: number;
    averageWords: number;
    maxWords: number;
    minWords: number;
    longest: VerseRow[];
    shortest: VerseRow[];
}

function letters(text: string): string[] {
    return text.normalize('NFC').match(/[\u0621-\u063A\u0641-\u064A\u0671]/gu) ?? [];
}

export function wordKey(word: string, marks: Marks): string {
    return marks === 'keep' ? word.normalize('NFC') : letters(word).join('');
}

function tokens(text: string): Token[] {
    const words = /[\u0621-\u063A\u0641-\u064A\u0671][\u0621-\u063A\u0641-\u065F\u0670\u0671]*/gu;
    return Array.from(text.matchAll(words), (match) => ({
        text: match[0],
        start: match.index,
        end: match.index + match[0].length,
    }));
}

export function calculateStatistics(ayat: readonly StatisticsAyah[], surahId: number, marks: Marks): Statistics {
    const wordCounts = new Map<string, {count: number; verseIds: Set<number>}>();
    const letterCounts = new Map<string, number>();
    let totalWords = 0;
    let totalLetters = 0;
    const verses = ayat.filter((ayah) => ayah.sura_id === surahId).map((ayah) => {
        const verseTokens = tokens(ayah.text);
        let letterCount = 0;
        for (const token of verseTokens) {
            const key = wordKey(token.text, marks);
            const word = wordCounts.get(key) ?? {count: 0, verseIds: new Set<number>()};
            word.count++;
            word.verseIds.add(ayah.verse_id);
            wordCounts.set(key, word);
            for (const letter of letters(token.text)) {
                letterCounts.set(letter, (letterCounts.get(letter) ?? 0) + 1);
                letterCount++;
            }
        }
        totalWords += verseTokens.length;
        totalLetters += letterCount;
        return {...ayah, tokens: verseTokens, wordCount: verseTokens.length, letterCount};
    });
    const words = Array.from(wordCounts, ([key, word]) => ({key, count: word.count, verseIds: [...word.verseIds]}))
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
    const letterRows = Array.from(letterCounts, ([letter, count]) => ({
        letter, count, percentage: totalLetters ? 100 * count / totalLetters : 0,
    })).sort((a, b) => b.count - a.count || a.letter.localeCompare(b.letter));
    const lengths = verses.map((verse) => verse.wordCount);
    const maxWords = lengths.length ? Math.max(...lengths) : 0;
    const minWords = lengths.length ? Math.min(...lengths) : 0;
    return {
        verses,
        words,
        letters: letterRows,
        ayahCount: verses.length,
        totalWords,
        totalLetters,
        distinctWords: words.length,
        singletons: words.filter((word) => word.count === 1).length,
        averageWords: verses.length ? totalWords / verses.length : 0,
        maxWords,
        minWords,
        longest: verses.filter((verse) => verse.wordCount === maxWords),
        shortest: verses.filter((verse) => verse.wordCount === minWords),
    };
}

export interface Occurrence {
    sura_id: number;
    verse_id: number;
    count: number;
    html: string;
}

export function wordOccurrences(stats: Statistics, key: string, marks: Marks): Occurrence[] {
    return stats.verses.flatMap((verse) => {
        const matches = verse.tokens.filter((token) => wordKey(token.text, marks) === key);
        if (!matches.length) return [];
        const ranges = matches.map(({start, end}) => [start, end]);
        return [{
            sura_id: verse.sura_id,
            verse_id: verse.verse_id,
            count: matches.length,
            html: highlightRanges(verse.text, ranges),
        }];
    });
}

export interface LetterSlice {
    key: string;
    label: string;
    count: number;
}

export function letterSlices(rows: readonly LetterRow[], limit: number): LetterSlice[] {
    const slices = rows.slice(0, limit).map((row) => ({key: row.letter, label: row.letter, count: row.count}));
    const rest = rows.slice(limit);
    if (rest.length) slices.push({key: 'other', label: 'بقية الحروف', count: rest.reduce((sum, row) => sum + row.count, 0)});
    return slices;
}

type VerseNumber = Pick<StatisticsAyah, 'verse_id'>;

export function diagramRange(verses: readonly VerseNumber[], start: unknown, end: unknown): [number, number] {
    if (!verses.length) return [0, 0];
    const low = verses[0].verse_id;
    const high = verses[verses.length - 1].verse_id;
    function clamp(value: unknown, fallback: number): number {
        if ((typeof value !== 'number' && typeof value !== 'string') || value === '' || !Number.isFinite(Number(value))) return fallback;
        return Math.max(low, Math.min(high, Math.round(Number(value))));
    }
    const a = clamp(start, low);
    const b = clamp(end, high);
    return [Math.min(a, b), Math.max(a, b)];
}

export function nearestVerse<T extends VerseNumber>(verses: readonly T[], value: number): T | null {
    return verses.reduce<T | null>((nearest, verse) =>
        !nearest || Math.abs(verse.verse_id - value) < Math.abs(nearest.verse_id - value) ? verse : nearest,
    null);
}

export const QuranSurahStats = {letters, key: wordKey, tokens, calculate: calculateStatistics, occurrences: wordOccurrences};
export const QuranStatisticsCharts = {letterSlices, range: diagramRange, nearest: nearestVerse};
