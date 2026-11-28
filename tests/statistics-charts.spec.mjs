import { all_ayat } from '../src/app/core/quran-engine.mjs';
import { QuranSurahStats, QuranStatisticsCharts } from '../src/app/statistics/statistics-data.ts';

describe('Interactive chart data', function () {
    it('combines the remaining letters exactly once and preserves the full total', function () {
        var letters=QuranSurahStats.calculate(all_ayat,1,'ignore').letters;
        var slices=QuranStatisticsCharts.letterSlices(letters,8);
        expect(slices.length).toBe(9); expect(slices[8].key).toBe('other');
        expect(slices.reduce(function (sum,row) { return sum+row.count; },0)).toBe(143);
        expect(QuranStatisticsCharts.letterSlices(letters.slice(0,3),8).length).toBe(3);
    });
    it('normalizes reversed, missing, single-ayah and out-of-range selections', function () {
        var verses=[{verse_id:1},{verse_id:2},{verse_id:3},{verse_id:4}];
        expect(QuranStatisticsCharts.range(verses,4,2)).toEqual([2,4]);
        expect(QuranStatisticsCharts.range(verses,-3,90)).toEqual([1,4]);
        expect(QuranStatisticsCharts.range(verses,null,undefined)).toEqual([1,4]);
        expect(QuranStatisticsCharts.range(verses,3,3)).toEqual([3,3]);
        expect(QuranStatisticsCharts.nearest(verses,2.2).verse_id).toBe(2);
    });
});
