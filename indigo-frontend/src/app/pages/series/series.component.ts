import { CatalogViewport } from 'src/app/utils/catalog-viewport';
import { AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { SelectItem } from 'primeng/api/selectitem';
import { Serie } from 'src/app/domain/serie';
import { SerieService } from 'src/app/services/serie.service';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { TranslateService } from '@ngx-translate/core';
import { Search } from 'src/app/domain/search';
import { BookService } from 'src/app/services/book.service';
import { Subject, from, of } from 'rxjs';
import { catchError, map, mergeMap, takeUntil } from 'rxjs/operators';
import { AuthStateService } from 'src/app/services/auth-state.service';
import { User } from 'src/app/domain/user';
@Component({
  selector: 'app-series',
  templateUrl: './series.component.html',
  styleUrls: ['./series.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService]
})
export class SeriesComponent implements OnInit, OnDestroy, AfterViewInit {

  @ViewChild('catalogGrid') catalogGrid?: ElementRef<HTMLDivElement>;
  private viewport?: CatalogViewport;
  private initialFrame?: number;

  @ViewChild('scrollSentinel') scrollSentinel?: ElementRef<HTMLDivElement>;

  series: Serie[] = [];
  readonly covers = new Map<string, {title: string; url: string}[]>();
  seriesRows: Serie[][] = [];

  title: string;
  total: number;

  private exhausted = false;
  private page: number;
  private lastPage: number;
  private size: number;
  private sort: string;
  private order: string;

  sorts: SelectItem[] = [
    { label: 'Total (Desc)', value: 'numBooks,desc' },
    { label: 'Total (Asc)', value: 'numBooks,asc' },
    { label: 'Name (Asc)', value: '_id,asc' },
    { label: 'Name (Desc)', value: '_id,desc' }
  ];
  selectedSort: string;

  get selectedSortLabel(): string {
    return this.sorts.find(option => option.value === this.selectedSort)?.label || this.sorts[0].label;
  }

  // Estado de carga
  isLoading: boolean = false;
  isScrolling: boolean = false;
  seriesColumns = 6;
  seriesRowHeight = 260;

  user: User;

  // Subject para manejar la destrucción del componente
  private destroy$ = new Subject<void>();
  private resetPages$ = new Subject<void>();

  // Cache para optimizar rendimiento
  private seriesCache = new Map<string, Serie[]>();

  constructor(
    private serieService: SerieService,
    private bookService: BookService,
    private router: Router,
    private messageService: MessageService,
    public translate: TranslateService,
    private cdr: ChangeDetectorRef,
    private ngZone: NgZone,
    private authState: AuthStateService
  ) {
    this.user = this.authState.getCurrentUser() || { languageBooks: ['en'], role: 'USER', username: '' } as User;
    // Ensure languageBooks is always initialized
    if (!this.user.languageBooks || this.user.languageBooks.length === 0) {
      this.user.languageBooks = this.authState.getLanguageBooks();
    }
  }

  ngOnInit(): void {
    this.initializeSortOptions();
    this.reset();
  }

  ngAfterViewInit(): void {
    this.initialFrame = requestAnimationFrame(() => {
      this.viewport = new CatalogViewport(this.catalogGrid!.nativeElement,
        this.scrollSentinel!.nativeElement, () => this.ngZone.run(() => this.onScroll()));
      this.size = this.viewport.pageSize(280);
      this.ngZone.runOutsideAngular(() => this.viewport!.start());
      this.loadInitialDataInParallel();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.resetPages$.complete();
    this.seriesCache.clear();
    this.viewport?.destroy();
    if (this.initialFrame !== undefined) cancelAnimationFrame(this.initialFrame);
  }

  private updateSeriesRows(): void {
    const rows: Serie[][] = [];
    for (let index = 0; index < this.series.length; index += this.seriesColumns) {
      rows.push(this.series.slice(index, index + this.seriesColumns));
    }
    this.seriesRows = rows;
  }

  private initializeSortOptions(): void {
    const translationKeys = [
      'locale.series.order_by.total.desc',
      'locale.series.order_by.total.asc',
      'locale.series.order_by.sort.asc',
      'locale.series.order_by.sort.desc'
    ];

    this.translate.get(translationKeys)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (translations) => {
          if (translations && Object.keys(translations).length > 0) {
            this.sorts = [
              { label: translations['locale.series.order_by.total.desc'] || 'Total (Desc)', value: 'numBooks,desc' },
              { label: translations['locale.series.order_by.total.asc'] || 'Total (Asc)', value: 'numBooks,asc' },
              { label: translations['locale.series.order_by.sort.asc'] || 'Name (Asc)', value: '_id,asc' },
              { label: translations['locale.series.order_by.sort.desc'] || 'Name (Desc)', value: '_id,desc' }
            ];
            this.cdr.detectChanges();
          }
        },
        error: (error) => {
          console.error('Error loading translations for sorts:', error);
        }
      });
  }

  private loadInitialDataInParallel(): void {
    this.getAll();
  }

  // Método para trackBy en ngFor
  trackBySerieId(index: number, serie: Serie): string {
    return serie.name ? serie.name.toString() : index.toString();
  }

  onChange(event): void {
    this.exhausted = false;
    this.resetPages$.next();
    this.covers.clear();
    this.isScrolling = false;
    const index = this.selectedSort.indexOf(",");
    this.sort = this.selectedSort.slice(0, index);
    this.order = this.selectedSort.slice(index + 1);

    sessionStorage.setItem('series_order', this.selectedSort);

    this.page = 0;
    this.series.length = 0;
    this.seriesCache.clear(); // Limpiar cache cuando cambia el orden

    this.getAll();
  }

  onScroll(): void {
    if (!this.exhausted && this.total > 0 && this.series.length < this.total && !this.isScrolling) {
      this.getAll();
    }
  }

  onVirtualScrollIndexChange(index: number): void {
    const preloadThreshold = 3;
    if (index + preloadThreshold >= this.seriesRows.length) {
      this.onScroll();
    }
  }

  getAll(): void {
    if (this.isScrolling) return;
    const cacheKey = `${this.page}-${this.size}-${this.sort}-${this.order}-${this.user.languageBooks?.join(',')}`;

    // Verificar cache
    if (this.seriesCache.has(cacheKey)) {
      const cachedData = this.seriesCache.get(cacheKey);
      Array.prototype.push.apply(this.series, cachedData);
      this.updateSeriesRows();
      this.page++;
      this.viewport?.refresh();
      this.cdr.detectChanges();
      return;
    }

    this.isScrolling = true;
    this.serieService.getPage(this.user.languageBooks, this.page, this.size, this.sort, this.order)
      .pipe(takeUntil(this.destroy$), takeUntil(this.resetPages$))
      .subscribe({
        next: (response) => {
          this.exhausted = (response.items || []).length < this.size;
          this.total = response.total || 0;
          this.lastPage = this.total / this.size;
          this.title = this.translate.instant('locale.series.title') + " (" + this.total + ")";

          const processedSeries = this.mapSeriesWithCover(response.items || []);
          Array.prototype.push.apply(this.series, processedSeries);
          this.loadCovers(processedSeries);
          this.updateSeriesRows();
          this.page++;
          this.viewport?.refresh();
          this.cdr.detectChanges();
          this.isScrolling = false;
          this.seriesCache.set(cacheKey, processedSeries);
        },
        error: (error) => {
          console.error('Error loading series page:', error);
          this.messageService.clear();
          this.messageService.add({
            severity: 'error',
            detail: this.translate.instant('locale.series.error.data'),
            closable: false,
            life: 5000
          });
          this.isScrolling = false;
        }
      });
  }

  private loadCovers(series: Serie[]): void {
    from(series).pipe(
      mergeMap(serie => this.bookService.getSerie(serie.name, this.user.languageBooks, true).pipe(
        map(books => ({
          name: serie.name,
          covers: books
            .filter(book => book.id)
            .sort((left, right) => (left.serie?.index ?? Infinity) - (right.serie?.index ?? Infinity))
            .slice(0, 5)
            .map(book => ({title: book.title, url: this.bookService.buildCoverImageUrl(book.id)}))
        })),
        catchError(() => of({ name: serie.name, covers: [] }))
      ), 3),
      takeUntil(this.resetPages$),
      takeUntil(this.destroy$)
    ).subscribe(({ name, covers }) => {
      this.covers.set(name, covers);
      this.cdr.markForCheck();
    });
  }

  private mapSeriesWithCover(series: Serie[]): Serie[] {
    return series.map(serie => ({
      ...serie,
      image: undefined,
      originalImage: this.serieService.buildCoverUrl(serie.name)
    }));
  }

  getBooksBySerie(serie: string): void {
    this.reset();

    const search: Search = new Search();
    search.serie = serie;
    search.exactSerie = true;
    this.router.navigate(["books"], { queryParams: { adv_search: JSON.stringify(search) } });
  }

  private reset(): void {
    this.exhausted = false;
    this.series.length = 0;
    this.total = 0;
    this.page = 0;
    this.lastPage = 0;

    const storedSort = sessionStorage.getItem('series_order');
    this.selectedSort = this.sorts.some(option => option.value === storedSort) ? storedSort : '_id,asc';
    [this.sort, this.order] = this.selectedSort.split(',');
  }
}
