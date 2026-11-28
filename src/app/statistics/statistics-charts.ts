import { AfterViewInit, Directive, ElementRef, inject, Input, NgZone, OnChanges, OnDestroy, output } from '@angular/core';
import * as d3 from 'd3';
import { diagramRange, LetterRow, letterSlices, Metric, nearestVerse, VerseRow, WordRow } from './statistics-data';

class ChartSurface {
    readonly host;
    readonly svg;
    private readonly tooltip;
    private readonly observer?: ResizeObserver;

    constructor(private element: HTMLElement, private zone: NgZone, label: string, private draw: () => void) {
        this.host = d3.select(element).classed('quran-d3-surface', true);
        this.svg = this.host.append('svg').attr('role', 'group').attr('aria-label', label).attr('direction', 'ltr');
        this.tooltip = this.host.append('div').attr('class', 'stats-chart-tooltip').attr('role', 'tooltip').style('display', 'none');
        if (typeof ResizeObserver !== 'undefined') {
            this.observer = new ResizeObserver(draw);
            this.observer.observe(element);
        } else {
            window.addEventListener('resize', draw);
        }
    }

    width(): number {
        return Math.max(220, this.element.clientWidth || 600);
    }

    show(event: Event, text: string): void {
        const position = event instanceof MouseEvent ? d3.pointer(event, this.element) : [12, 12];
        const left = Math.max(0, Math.min(this.element.clientWidth - 190, position[0]));
        this.tooltip.text(text)
            .style('left', left + 'px')
            .style('top', Math.max(0, position[1] + 12) + 'px')
            .style('display', 'block');
    }

    hide = (): void => {
        this.tooltip.style('display', 'none');
    };

    activate<Element extends d3.BaseType, Datum, Parent extends d3.BaseType, ParentDatum>(
        selection: d3.Selection<Element, Datum, Parent, ParentDatum>,
        label: (datum: Datum) => string,
        callback: (datum: Datum, event: Event) => void,
    ): void {
        selection.attr('role', 'button').attr('tabindex', 0).attr('aria-label', label)
            .on('click.chart', (event: Event, datum) => {
                this.zone.run(() => callback(datum, event));
            })
            .on('keydown.chart', (event: Event, datum) => {
                if (!(event instanceof KeyboardEvent) || (event.key !== 'Enter' && event.key !== ' ')) return;
                event.preventDefault();
                this.zone.run(() => callback(datum, event));
            })
            .on('pointerenter.chart focus.chart', (event: Event, datum) => this.show(event, label(datum)))
            .on('pointerleave.chart blur.chart', this.hide);
    }

    destroy(): void {
        if (this.observer) this.observer.disconnect();
        else window.removeEventListener('resize', this.draw);
        this.host.selectAll('*').on('.chart', null).on('.brush', null).remove();
    }
}

@Directive()
abstract class ResponsiveChart implements AfterViewInit, OnChanges, OnDestroy {
    private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    protected readonly zone = inject(NgZone);
    private surface?: ChartSurface;

    constructor(private readonly label: string) {}

    ngAfterViewInit(): void {
        this.zone.runOutsideAngular(() => {
            this.surface = new ChartSurface(this.element, this.zone, this.label, () => this.render());
            this.render();
        });
    }

    ngOnChanges(): void {
        this.zone.runOutsideAngular(() => this.render());
    }

    ngOnDestroy(): void {
        this.surface?.destroy();
        this.surface = undefined;
    }

    protected get active(): boolean {
        return !!this.surface;
    }

    private render(): void {
        if (this.surface) this.draw(this.surface);
    }

    protected abstract draw(surface: ChartSurface): void;
}

@Directive({selector: '[quran-word-chart]', standalone: true})
export class WordChartDirective extends ResponsiveChart {
    @Input() rows: WordRow[] = [];
    @Input() selected: string | null = null;
    readonly wordSelect = output<WordRow>();

    constructor() {
        super('تكرار الكلمات؛ اضغط على شريط لعرض المواضع');
    }

    protected draw(surface: ChartSurface): void {
        const width = surface.width();
        const top = 12;
        const step = 44;
        const height = Math.max(80, this.rows.length * step + 48);
        const left = 36;
        const right = Math.min(150, width * .42);
        const inner = Math.max(60, width - left - right);
        surface.svg.attr('viewBox', `0 0 ${width} ${height}`);
        surface.hide();

        const x = d3.scaleLinear().domain([0, d3.max(this.rows, (row) => row.count) || 1]).nice().range([0, inner]);
        surface.svg.selectAll<SVGGElement, null>('.word-x-axis').data([null]).join('g')
            .attr('class', 'word-x-axis').attr('transform', `translate(${left},${height - 28})`)
            .call(d3.axisBottom(x).ticks(Math.min(5, x.domain()[1])).tickFormat(d3.format('d')).tickSizeOuter(0));

        const groups = surface.svg.selectAll<SVGGElement, WordRow>('.word-chart-row')
            .data(this.rows, (row) => row.key).join((enter) => {
                const group = enter.append('g').attr('class', 'word-chart-row');
                group.append('rect').attr('class', 'chart-hit');
                group.append('rect').attr('class', 'word-chart-bar');
                group.append('text').attr('class', 'word-chart-label');
                group.append('text').attr('class', 'word-chart-count');
                return group;
            })
            .attr('transform', (_, index) => `translate(0,${top + index * step})`)
            .attr('aria-pressed', (row) => String(row.key === this.selected))
            .classed('is-selected', (row) => row.key === this.selected);

        groups.select('.chart-hit').attr('width', width).attr('height', step - 2).attr('fill', 'transparent');
        groups.select('.word-chart-bar').attr('x', left).attr('y', 10).attr('height', 24).attr('rx', 4)
            .attr('width', (row) => x(row.count));
        groups.select('.word-chart-label').attr('x', width - 8).attr('y', 27).attr('text-anchor', 'end')
            .text((row) => row.key);
        groups.select('.word-chart-count').attr('x', left - 8).attr('y', 27).attr('text-anchor', 'end')
            .text((row) => row.count);
        surface.activate(groups, (row) => `${row.key}: ${row.count} تكراراً في ${row.verseIds.length} آية`,
            (row) => this.wordSelect.emit(row));
        surface.svg.selectAll('.chart-empty').data(this.rows.length ? [] : [null]).join('text')
            .attr('class', 'chart-empty').attr('x', width / 2).attr('y', 30).attr('text-anchor', 'middle')
            .text('لا توجد كلمات بهذه التصفية');
    }
}

@Directive({selector: '[quran-letter-chart]', standalone: true})
export class LetterChartDirective extends ResponsiveChart {
    @Input() rows: LetterRow[] = [];
    @Input() selected: string | null = null;
    readonly letterSelect = output<string>();

    constructor() {
        super('توزيع الحروف؛ اضغط على قطاع أو اسم لعرض تفاصيله');
    }

    protected draw(surface: ChartSurface): void {
        const rows = letterSlices(this.rows, 8);
        const total = d3.sum(rows, (row) => row.count);
        const colors = d3.scaleOrdinal<string, string>().domain(rows.map((row) => row.key)).range(d3.schemeTableau10);
        surface.svg.attr('viewBox', '0 0 360 300');
        surface.hide();
        const chart = surface.svg.selectAll<SVGGElement, null>('.letter-donut').data([null]).join('g')
            .attr('class', 'letter-donut').attr('transform', 'translate(180,150)');
        type Slice = (typeof rows)[number];
        type Arc = d3.PieArcDatum<Slice>;
        const pie = d3.pie<Slice>().sort(null).value((row) => row.count)(rows);
        const arc = d3.arc<Arc>().innerRadius(83).outerRadius(136).padAngle(.015);
        const slices = chart.selectAll<SVGPathElement, Arc>('.letter-slice').data(pie, (slice) => slice.data.key)
            .join('path').attr('class', 'letter-slice').attr('d', arc)
            .attr('fill', (slice) => colors(slice.data.key))
            .attr('aria-pressed', (slice) => String(slice.data.key === this.selected))
            .classed('is-selected', (slice) => slice.data.key === this.selected);
        const label = (row: Slice) => `${row.label}: ${row.count} حرفاً، ${(total ? 100 * row.count / total : 0).toFixed(1)}٪`;
        surface.activate(slices, (slice) => label(slice.data), (slice) => this.letterSelect.emit(slice.data.key));

        const selectedSlice = rows.find((row) => row.key === this.selected);
        const selectedLetter = this.rows.find((row) => row.letter === this.selected);
        chart.selectAll('.donut-number').data([null]).join('text').attr('class', 'donut-number')
            .attr('text-anchor', 'middle').attr('y', -1).text(selectedSlice?.count ?? selectedLetter?.count ?? total);
        chart.selectAll('.donut-caption').data([null]).join('text').attr('class', 'donut-caption')
            .attr('text-anchor', 'middle').attr('y', 30).text(selectedSlice?.label ?? selectedLetter?.letter ?? 'مجموع الحروف');

        const legend = surface.host.selectAll<HTMLDivElement, null>('.stats-donut-legend').data([null]).join('div')
            .attr('class', 'stats-donut-legend');
        const buttons = legend.selectAll<HTMLButtonElement, Slice>('button').data(rows, (row) => row.key)
            .join((enter) => {
                const button = enter.append('button').attr('type', 'button');
                button.append('span').attr('class', 'donut-swatch').attr('aria-hidden', 'true');
                button.append('span').attr('class', 'donut-label');
                return button;
            })
            .attr('aria-pressed', (row) => String(row.key === this.selected));
        buttons.select('.donut-swatch').style('background', (row) => colors(row.key));
        buttons.select('.donut-label').text(label);
        buttons.on('click.chart', (_event, row) => this.zone.run(() => this.letterSelect.emit(row.key)));
    }
}

function domain(start: number, end: number): [number, number] {
    return start === end ? [start - .5, end + .5] : [start, end];
}

function verseTicks(data: readonly VerseRow[]): number[] {
    const interval = Math.max(1, Math.ceil(data.length / 6));
    return data.filter((_, index) => index === 0 || index === data.length - 1 || index % interval === 0)
        .map((verse) => verse.verse_id);
}

@Directive({selector: '[quran-verse-chart]', standalone: true})
export class VerseChartDirective extends ResponsiveChart {
    @Input() verses: VerseRow[] = [];
    @Input() metric: Metric = 'words';
    @Input() start: number | null = null;
    @Input() end: number | null = null;
    @Input() selected: number | null = null;
    readonly verseSelect = output<VerseRow>();
    readonly rangeSelect = output<[number, number]>();

    constructor() {
        super('أطوال الآيات مع نطاق قابل للتحديد؛ استخدم السحب في الرسم السفلي أو حقول النطاق');
    }

    protected draw(surface: ChartSurface): void {
        if (!this.verses.length) return;
        const [first, last] = [this.verses[0].verse_id, this.verses[this.verses.length - 1].verse_id];
        const bounds = diagramRange(this.verses, this.start, this.end);
        const data = this.verses.filter((verse) => verse.verse_id >= bounds[0] && verse.verse_id <= bounds[1]);
        const metric = this.metric === 'letters' ? 'letterCount' : 'wordCount';
        const width = surface.width();
        const left = 45;
        const inner = width - left - 18;
        const focusHeight = 210;
        const overviewHeight = 56;
        surface.svg.attr('viewBox', `0 0 ${width} 394`);
        surface.hide();

        const x = d3.scaleLinear().domain(domain(...bounds)).range([0, inner]);
        const fullX = d3.scaleLinear().domain(domain(first, last)).range([0, inner]);
        const y = d3.scaleLinear().domain([0, d3.max(data, (verse) => verse[metric]) || 1]).nice().range([focusHeight, 0]);
        const fullY = d3.scaleLinear().domain([0, d3.max(this.verses, (verse) => verse[metric]) || 1]).range([overviewHeight, 0]);
        const focus = surface.svg.selectAll<SVGGElement, null>('.verse-focus').data([null]).join('g')
            .attr('class', 'verse-focus').attr('transform', `translate(${left},25)`);
        focus.selectAll<SVGGElement, null>('.verse-y-axis').data([null]).join('g').attr('class', 'verse-y-axis')
            .call(d3.axisLeft(y).ticks(Math.min(5, y.domain()[1])).tickSize(-inner).tickFormat(d3.format('d')));
        focus.selectAll<SVGGElement, null>('.verse-x-axis').data([null]).join('g')
            .attr('class', 'verse-x-axis').attr('transform', `translate(0,${focusHeight})`)
            .call(d3.axisBottom(x).tickValues(verseTicks(data)).tickFormat(d3.format('d')).tickSizeOuter(0));
        const area = d3.area<VerseRow>().x((verse) => x(verse.verse_id)).y0(focusHeight).y1((verse) => y(verse[metric]));
        const line = d3.line<VerseRow>().x((verse) => x(verse.verse_id)).y((verse) => y(verse[metric]));
        focus.selectAll('.verse-area').data([data]).join('path').attr('class', 'verse-area').attr('d', area);
        focus.selectAll('.verse-line').data([data]).join('path').attr('class', 'verse-line').attr('d', line);

        const label = (verse: VerseRow) => `الآية ${verse.verse_id}: ${verse.wordCount} كلمة، ${verse.letterCount} حرفاً`;
        const nearest = (event: MouseEvent) => nearestVerse(data, x.invert(d3.pointer(event, focus.node())[0]));
        const hoverNearest = (event: MouseEvent) => {
            const verse = nearest(event);
            if (verse) surface.show(event, label(verse));
        };
        focus.selectAll('.verse-chart-hit').data([null]).join('rect').attr('class', 'verse-chart-hit')
            .attr('width', inner).attr('height', focusHeight).attr('fill', 'transparent')
            .on('pointermove.chart', hoverNearest).on('pointerleave.chart', surface.hide)
            .on('click.chart', (event: MouseEvent) => {
                const verse = nearest(event);
                if (verse) this.zone.run(() => this.verseSelect.emit(verse));
            });
        const points = focus.selectAll<SVGGElement, VerseRow>('.verse-chart-point')
            .data(data, (verse) => verse.verse_id).join((enter) => {
                const group = enter.append('g').attr('class', 'verse-chart-point');
                group.append('circle').attr('class', 'point-hit').attr('r', 9).attr('fill', 'transparent');
                group.append('circle').attr('class', 'point-visible');
                return group;
            })
            .attr('id', (verse) => 'stats-bar-' + verse.verse_id)
            .attr('transform', (verse) => `translate(${x(verse.verse_id)},${y(verse[metric])})`)
            .attr('aria-pressed', (verse) => String(verse.verse_id === this.selected))
            .classed('is-selected', (verse) => verse.verse_id === this.selected);
        points.select('.point-visible').attr('r', (verse) => verse.verse_id === this.selected ? 6 : data.length > 70 ? 2.5 : 4);
        surface.activate(points, label, (verse, event) => {
            const selected = event instanceof MouseEvent && event.detail !== 0 ? nearest(event) : verse;
            if (selected) this.verseSelect.emit(selected);
        });
        points.on('pointerenter.chart pointermove.chart', hoverNearest);
        surface.svg.selectAll('.focus-axis-label').data([null]).join('text').attr('class', 'focus-axis-label')
            .attr('x', left).attr('y', 15).text(this.metric === 'letters' ? 'عدد الحروف' : 'عدد الكلمات');
        surface.svg.selectAll('.overview-caption').data([null]).join('text').attr('class', 'overview-caption')
            .attr('x', width / 2).attr('y', 282).attr('text-anchor', 'middle').text('كل الآيات — اسحب لتحديد النطاق');

        const overview = surface.svg.selectAll<SVGGElement, null>('.verse-overview').data([null]).join('g')
            .attr('class', 'verse-overview').attr('transform', `translate(${left},300)`);
        const overviewArea = d3.area<VerseRow>().x((verse) => fullX(verse.verse_id)).y0(overviewHeight).y1((verse) => fullY(verse[metric]));
        overview.selectAll('.overview-area').data([this.verses]).join('path').attr('class', 'overview-area').attr('d', overviewArea);
        overview.selectAll<SVGGElement, null>('.overview-axis').data([null]).join('g')
            .attr('class', 'overview-axis').attr('transform', `translate(0,${overviewHeight})`)
            .call(d3.axisBottom(fullX).tickValues(verseTicks(this.verses)).tickFormat(d3.format('d')).tickSizeOuter(0));
        const brush = d3.brushX<null>().extent([[0, 0], [inner, overviewHeight]]).touchable(true)
            .on('end', (event: d3.D3BrushEvent<null>) => {
                if (!this.active || !event.sourceEvent) return;
                const selection = event.selection as [number, number] | null;
                const range = selection
                    ? diagramRange(this.verses, fullX.invert(selection[0]), fullX.invert(selection[1]))
                    : [first, last] as [number, number];
                this.zone.run(() => this.rangeSelect.emit(range));
            });
        const brushGroup = overview.selectAll<SVGGElement, null>('.verse-brush').data([null]).join('g')
            .attr('class', 'verse-brush').call(brush);
        const fullRange = bounds[0] === first && bounds[1] === last;
        let selection: [number, number] | null = null;
        if (!fullRange) {
            selection = bounds[0] === bounds[1]
                ? [Math.max(0, fullX(bounds[0]) - 2), Math.min(inner, fullX(bounds[1]) + 2)]
                : [fullX(bounds[0]), fullX(bounds[1])];
        }
        brushGroup.call(brush.move, selection);
        brushGroup.selectAll('.handle').attr('width', 10);
        surface.svg.selectAll('.chart-x-label').data([null]).join('text').attr('class', 'chart-x-label')
            .attr('x', width / 2).attr('y', 390).attr('text-anchor', 'middle').text('رقم الآية');
    }
}
