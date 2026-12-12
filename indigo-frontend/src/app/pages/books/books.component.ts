import { moreBooks } from 'src/app/domain/bookSummaryPage';
import { CurrentReadingService } from 'src/app/services/current-reading.service';
import { normalizeBookLanguages } from 'src/app/utils/book-languages';
import { Location } from "@angular/common"
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
} from "@angular/core"
import { ActivatedRoute, NavigationEnd, Router } from "@angular/router"
import { TranslateService } from "@ngx-translate/core"
import { MessageService } from "primeng/api"
import { SelectItem } from "primeng/api/selectitem"
import { combineLatest, Subject } from "rxjs"
import { catchError, debounceTime, filter, takeUntil } from "rxjs/operators"
import { of } from "rxjs"
import { Author } from "src/app/domain/author"
import { Book } from "src/app/domain/book"
import { Search } from "src/app/domain/search"
import { BookService } from "src/app/services/book.service"
import { DetailComponent } from "src/app/pages/detail/detail.component"
import { AuthorComponent } from "../author/author.component"
import { AuthorService } from "src/app/services/author.service"
import { AuthStateService } from "src/app/services/auth-state.service"
import { CatalogViewport } from 'src/app/utils/catalog-viewport'
import { ImageService } from 'src/app/utils/image.service'

// Interfaz para libros con imagen temporal
interface BookWithTempImage extends Book {
  originalImage?: string
}

@Component({
  selector: "app-books",
  templateUrl: "./books.component.html",
  styleUrls: ["./books.component.css"],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MessageService],
})
export class BooksComponent implements OnInit, OnDestroy, AfterViewInit {
  @ViewChild(DetailComponent) detailComponent: DetailComponent
  @ViewChild(AuthorComponent) authorComponent: AuthorComponent

  private catalogViewport?: CatalogViewport

  @ViewChild('catalogGrid') set catalogGrid(grid: ElementRef<HTMLElement> | undefined) {
    this.catalogViewport?.destroy()
    this.catalogViewport = undefined
    if (!grid || typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return

    const sentinel = grid.nativeElement.querySelector<HTMLElement>('.catalog-sentinel')!
    this.catalogViewport = new CatalogViewport(grid.nativeElement, sentinel, () => {
      this.ngZone.run(() => this.onScroll())
    })
    this.ngZone.runOutsideAngular(() => this.catalogViewport!.start())
  }

  books: BookWithTempImage[] = []
  favorites: BookWithTempImage[] = []

  authorInfo: Author | null = null
  title: string = 'Books'
  private adv_search: Search | null = null

  total = 0

  private page: number = 0
  size = 20
  private exhausted = false
  partialTotal = false
  private sort: string = 'id'
  private order: string = 'desc'

  sorts: SelectItem[] = [
    { label: 'ID (Desc)', value: 'id,desc' },
    { label: 'ID (Asc)', value: 'id,asc' },
    { label: 'Pub Date (Desc)', value: 'pubDate,desc' },
    { label: 'Pub Date (Asc)', value: 'pubDate,asc' },
    { label: 'Title (Asc)', value: 'title,asc' },
    { label: 'Title (Desc)', value: 'title,desc' },
    { label: 'Rating (Desc)', value: 'rating,desc' },
    { label: 'Rating (Asc)', value: 'rating,asc' },
  ]
  selectedSort: string = 'id,desc'

  searched = false
  private isInitialized = false

  user: any = {}

  private favoritesCache: BookWithTempImage[] | null = null
  private filtersKey: string = "default"
  private ignoreNextRouteSearch = false

  private destroy$ = new Subject<void>()
  private searchChanged$ = new Subject<void>()

  showDetail = false
  showAuthorDetail = false
  isListView = false
  isScrolling = false
  listItemSize = 210

  constructor(
    private bookService: BookService,
    private authorService: AuthorService,
    private router: Router,
    private route: ActivatedRoute,
    private messageService: MessageService,
    public translate: TranslateService,
    private location: Location,
    private cdr: ChangeDetectorRef,
    private authState: AuthStateService,
    private imageService: ImageService,
    public reading: CurrentReadingService,
    private ngZone: NgZone,
  ) {
    this.initializeUser()
    this.initializeScreenSize()
    this.initializeDefaults()
  }

  ngOnInit(): void {
    // Cargar traducciones de forma segura después de la inicialización
    setTimeout(() => {
      this.loadTranslations()
    }, 100)

    if (!this.isInitialized) {
      // IMPORTANTE: Procesar parámetros de URL ANTES de las suscripciones
      this.initializeSearch()
      this.initializeSubscriptions()
      this.isInitialized = true
    }
  }

  ngAfterViewInit(): void {
    this.route.queryParamMap.pipe(takeUntil(this.destroy$)).subscribe(params => {
      const id = params.get('resume')
      if (!id || id !== this.reading?.current?.id) return
      this.bookService.getBookId(id).pipe(takeUntil(this.destroy$)).subscribe({
        next: book => {
          if (!book?.path) return
          this.showDetails(book)
          this.detailComponent.viewEpub()
          this.router.navigate([], { relativeTo: this.route, queryParams: { resume: null }, queryParamsHandling: 'merge', replaceUrl: true })
        },
        error: () => this.messageService.add({ severity: 'error', detail: this.translate.instant('locale.books.detail.view.error') })
      })
    })
  }

  ngOnDestroy() {
    this.catalogViewport?.destroy()
    this.destroy$.next()
    this.destroy$.complete()
    this.searchChanged$.complete()
    if (this.favoritesCache) {
      this.favoritesCache = null
    }
  }

  private initializeUser(): void {
    const currentUser = this.authState.getCurrentUser()
    if (currentUser) {
      this.user = currentUser
      // Ensure languageBooks is always initialized
      if (!this.user.languageBooks || this.user.languageBooks.length === 0) {
        this.user.languageBooks = ['en']
      }
    } else {
      this.user = { languageBooks: ['en'], role: 'USER', username: '' }
    }
  }

  private initializeScreenSize(): void {
    if (typeof window !== 'undefined') {
      if (window.innerWidth <= 600) {
        this.size = 10
        this.listItemSize = 190
      } else if (window.innerWidth < 1024) {
        this.size = 20
        this.listItemSize = 200
      } else {
        this.size = 60
        this.listItemSize = 210
      }
    }
  }

  private initializeDefaults(): void {
    this.adv_search = null
    this.authorInfo = null
    this.title = this.translate.instant('locale.books.title')
    this.page = 0
    this.exhausted = false
    this.sort = 'id'
    this.order = 'desc'
    this.selectedSort = 'id,desc'
    this.total = 0
    this.partialTotal = false
    this.searched = false
    this.showDetail = false
    this.showAuthorDetail = false
    this.books = []
    this.favorites = []
  }

  private loadTranslations(): void {
    if (!this.translate) {
      return
    }

    const translationKeys = [
      "locale.books.order_by.id.desc",
      "locale.books.order_by.id.asc",
      "locale.books.order_by.pubdate.desc",
      "locale.books.order_by.pubdate.asc",
      "locale.books.order_by.title.asc",
      "locale.books.order_by.title.desc",
      "locale.books.order_by.rating.desc",
      "locale.books.order_by.rating.asc",
    ]

    this.translate.get(translationKeys)
      .pipe(
        takeUntil(this.destroy$),
        catchError(error => {
          console.error('Error loading translations:', error)
          return of({}) // Retornar objeto vacío en caso de error
        })
      )
      .subscribe({
        next: (translations) => {
          if (translations && Object.keys(translations).length > 0) {
            this.sorts = [
              { label: translations["locale.books.order_by.id.desc"] || 'ID (Desc)', value: "id,desc" },
              { label: translations["locale.books.order_by.id.asc"] || 'ID (Asc)', value: "id,asc" },
              { label: translations["locale.books.order_by.pubdate.desc"] || 'Pub Date (Desc)', value: "pubDate,desc" },
              { label: translations["locale.books.order_by.pubdate.asc"] || 'Pub Date (Asc)', value: "pubDate,asc" },
              { label: translations["locale.books.order_by.title.asc"] || 'Title (Asc)', value: "title,asc" },
              { label: translations["locale.books.order_by.title.desc"] || 'Title (Desc)', value: "title,desc" },
              { label: translations["locale.books.order_by.rating.desc"] || 'Rating (Desc)', value: "rating,desc" },
              { label: translations["locale.books.order_by.rating.asc"] || 'Rating (Asc)', value: "rating,asc" },
            ]
            this.cdr.detectChanges()
          }
        }
      })
  }

  private initializeSubscriptions(): void {
    combineLatest([
      this.router.events.pipe(filter((e) => e instanceof NavigationEnd)),
      this.route.queryParams
    ])
      .pipe(debounceTime(50), takeUntil(this.destroy$))
      .subscribe(([navigationEvent, params]) => {
        this.handleRouteChange(navigationEvent as NavigationEnd, params)
      })
  }

  private handleRouteChange(navigationEvent: NavigationEnd, params: any): void {
    if (this.ignoreNextRouteSearch) {
      this.ignoreNextRouteSearch = false
      return
    }

    let shouldSearch = false
    let paramsChanged = false

    if (params["author"]) {
      try {
        const newAuthorInfo = JSON.parse(params["author"])
        if (JSON.stringify(this.authorInfo) !== JSON.stringify(newAuthorInfo)) {
          this.authorInfo = newAuthorInfo
          paramsChanged = true
        }
      } catch (error) {
        console.error('Error parsing author params:', error)
      }
    } else if (this.authorInfo !== null) {
      this.authorInfo = null
      paramsChanged = true
    }

    if (params["adv_search"]) {
      try {
        const newAdvSearch = JSON.parse(params["adv_search"])
        if (JSON.stringify(this.adv_search) !== JSON.stringify(newAdvSearch)) {
          this.adv_search = newAdvSearch
          paramsChanged = true
        }
      } catch (error) {
        console.error('Error parsing adv_search params:', error)
      }
    } else if (navigationEvent.url === "/books" && this.adv_search !== null && !params["author"]) {
      if (!this.isAuthorSearch(this.adv_search)) {
        this.adv_search = null
        paramsChanged = true
      }
    }

    if (paramsChanged) {
      shouldSearch = true
    }

    if (
      navigationEvent.url === "/books" &&
      !sessionStorage.getItem("position") &&
      !this.searched &&
      !params["adv_search"] &&
      !params["author"]
    ) {
      this.adv_search = null
      shouldSearch = true
    }

    if (shouldSearch) {
      this.doSearch()
    }
  }

  private initializeSearch(): void {
    const queryParams = this.route.snapshot.queryParams

    if (queryParams["adv_search"]) {
      try {
        this.adv_search = JSON.parse(queryParams["adv_search"])
      } catch (error) {
        console.error('Error parsing initial adv_search:', error)
        this.adv_search = null
      }
    }

    // Procesar autor si existe
    if (queryParams["author"]) {
      try {
        this.authorInfo = JSON.parse(queryParams["author"])
      } catch (error) {
        console.error('Error parsing initial author:', error)
        this.authorInfo = null
      }
    }

    const hasQueryParams = queryParams["author"] || queryParams["adv_search"]
    if (!hasQueryParams && !this.searched) {
      this.doSearch()
    } else if (hasQueryParams && !this.searched) {
      this.ignoreNextRouteSearch = true
      this.doSearch()
    }
  }

  private restoreScrollPosition(): void {
    const storedPosition = sessionStorage.getItem("position")
    if (!storedPosition) {
      return
    }

    setTimeout(() => {
      document.documentElement.scrollTop = Number(storedPosition)
      sessionStorage.removeItem("position")
    })
  }

  onChange(event: any): void {
    this.searchChanged$.next()
    this.isScrolling = false
    if (this.selectedSort) {
      const index = this.selectedSort.indexOf(",")
      this.sort = this.selectedSort.slice(0, index)
      this.order = this.selectedSort.slice(index + 1)
      sessionStorage.setItem("books_order", this.selectedSort)
    }

    this.page = 0
    this.exhausted = false
    this.books.length = 0
    this.getAll()
  }

  onScroll(): void {
    if (!this.exhausted && this.page > 0 && !this.isScrolling) {
      this.getAll()
    }
  }

  onVirtualScrollIndexChange(index: number): void {
    if (!this.isListView) {
      return
    }

    const preloadThreshold = Math.max(8, Math.ceil(window.innerHeight / this.listItemSize) + 2)
    if (index + preloadThreshold >= this.books.length) {
      this.onScroll()
    }
  }

  private updateTitle(): void {
    const count = this.total + (this.partialTotal ? '+' : '')
    let searchContext = ""
    try {
      if (this.isGlobalSearch(this.adv_search)) {
        searchContext = this.adv_search?.path || ''
        this.title = this.translate.instant('locale.books.search_results') + searchContext + ' (' + count + ')'
      } else if (this.isAuthorSearch(this.adv_search)) {
        searchContext = this.authorInfo ? this.authorInfo.name : (this.adv_search?.exactAuthor || this.adv_search?.author || '')
        this.title = `Books by ${searchContext} (${count})`
      } else if (this.isTagSearch(this.adv_search)) {
        searchContext = this.adv_search?.selectedTags?.join(", ") || ''
        this.title = `Books in ${searchContext} (${count})`
      } else if (this.isSerieSearch(this.adv_search)) {
        searchContext = this.adv_search?.serie || ''
        this.title = `Books in series ${searchContext} (${count})`
      } else {
        this.title = this.translate.instant('locale.books.title') + ' (' + count + ')'
      }
    } catch (error) {
      console.error('Error updating title:', error)
      this.title = this.translate.instant('locale.books.title') + ' (' + count + ')'
    }
    this.cdr.detectChanges()
  }

  getAll(): void {
    if (this.isScrolling) return
    if (!this.adv_search) {
      this.adv_search = new Search()
    }

    // CRUCIAL: Asegurar que los idiomas estén configurados - use fallback chain
    this.adv_search.languages = normalizeBookLanguages(this.user?.languageBooks || this.authState.getLanguageBooks())
    const filters = this.createFiltersKey(this.adv_search)
    if (filters !== this.filtersKey) this.total = 0
    this.filtersKey = filters

    this.isScrolling = true
    this.bookService
      .getAllSummaryPage(this.adv_search, this.page, this.size, this.sort, this.order)
      .pipe(takeUntil(this.searchChanged$), takeUntil(this.destroy$))
      .subscribe({
        next: (response) => {
          const data = response.items || []
          const loaded = this.books.length + data.length
          this.exhausted = !moreBooks(response, loaded, this.size)
          this.total = response.total ?? loaded
          this.partialTotal = response.total == null && !this.exhausted
          const booksWithTempData: BookWithTempImage[] = data.map((book) => {
            const processedBook: BookWithTempImage = { ...book }
            const coverUrl = this.bookService.buildCoverImageUrl(book.id)

            processedBook.coverUrl = coverUrl || undefined
            processedBook.image = undefined
            processedBook.originalImage = coverUrl || undefined

            if (book.rating) {
              processedBook.rating = Math.round(book.rating)
            }

            if (!processedBook.authors || !Array.isArray(processedBook.authors)) {
              processedBook.authors = []
            }

            return processedBook
          })

          this.books = [...this.books, ...booksWithTempData]
          this.page++
          this.updateTitle()
          this.restoreScrollPosition()

          this.isScrolling = false
          this.catalogViewport?.refresh()
        },
        error: (error) => {
          console.error("Error fetching books:", error)
          this.messageService.clear()
          this.messageService.add({
            severity: "error",
            summary: "Error",
            detail: error.status === 503
              ? "Preparando la búsqueda. Inténtalo de nuevo en unos instantes."
              : "Error loading books",
            closable: true,
            life: 5000,
          })
          this.isScrolling = false
        },
      })
  }

  trackByBookId(index: number, book: BookWithTempImage): string {
    return book.id || `book-${index}`
  }

  getFirstAuthor(book: BookWithTempImage): string {
    return book.authors && book.authors.length > 0 ? book.authors[0] : 'Unknown Author'
  }

  showDetails(book: BookWithTempImage): void {
    if (this.detailComponent) {
      this.detailComponent.showDetails(book)
      this.showDetail = true
      this.cdr.detectChanges()
    }
  }

  closeDetails(): void {
    this.showDetail = false
    this.cdr.detectChanges()
  }

  openDetails(): void {
    this.showDetail = true
    this.cdr.detectChanges()
  }

  showAuthorDetails(author: Author): void {
    if (this.authorComponent) {
      this.authorComponent.showDetails(author)
      this.showAuthorDetail = true
      this.cdr.detectChanges()
    }
  }

  closeAuthorDetails(): void {
    this.showAuthorDetail = false
    this.cdr.detectChanges()
  }

  openAuthorDetails(): void {
    this.showAuthorDetail = true
    this.cdr.detectChanges()
  }

  openBook(book: BookWithTempImage): void {
    this.closeAuthorDetails()
    this.showDetails(book)
  }

  openAuthor(authorName: string): void {
    if (!authorName || authorName === 'Unknown Author') {
      this.messageService.add({
        severity: "warn",
        summary: "Author not available",
        detail: "Author information is not available for this book.",
      })
      return
    }

    this.closeDetails()
    this.authorService
      .getByName(authorName)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => {
          if (data) {
            const authorData = { ...data }
            if (authorData.image) {
              authorData.image = this.imageService.toDataUrlSafe(authorData.image)
            }
            this.showAuthorDetails(authorData)
          }
        },
        error: (error) => {
          console.error("Error fetching author:", error)
        },
      })
  }

  refreshBook(book: Book): void {
    const index = this.books.findIndex((b) => b.id === book.id)
    if (index !== -1) {
      const originalBookData = this.books[index]
      const coverUrl = this.bookService.buildCoverImageUrl(book.id) || originalBookData.image
      this.books[index] = {
        ...book,
        image: coverUrl || originalBookData.image,
        originalImage: coverUrl || originalBookData.originalImage,
        authors: book.authors || []
      }

      this.cdr.detectChanges()
    }

    const favIndex = this.favorites.findIndex((b) => b.id === book.id)
    if (favIndex !== -1) {
      const originalFavData = this.favorites[favIndex]
      const coverUrl = this.bookService.buildCoverImageUrl(book.id) || originalFavData.image
      this.favorites[favIndex] = {
        ...book,
        image: coverUrl || originalFavData.image,
        originalImage: coverUrl || originalFavData.originalImage,
        authors: book.authors || []
      }
      if (this.favoritesCache) {
        const favCacheIndex = this.favoritesCache.findIndex((fb) => fb.id === book.id)
        if (favCacheIndex !== -1) {
          this.favoritesCache[favCacheIndex] = { ...this.favorites[favIndex] }
        }
      }
      this.cdr.detectChanges()
    }
  }

  deleteBook(bookId: string): void {
    let foundAndDeleted = false
    const index = this.books.findIndex((b) => b.id === bookId)
    if (index !== -1) {
      this.books.splice(index, 1)
      this.total = Math.max(0, this.total - 1)
      foundAndDeleted = true
    }
    const favIndex = this.favorites.findIndex((b) => b.id === bookId)
    if (favIndex !== -1) {
      this.favorites.splice(favIndex, 1)
      if (this.favoritesCache) {
        const favCacheIndex = this.favoritesCache.findIndex((fb) => fb.id === bookId)
        if (favCacheIndex !== -1) this.favoritesCache.splice(favCacheIndex, 1)
      }
      foundAndDeleted = true
    }

    if (foundAndDeleted) {
      this.updateTitle()
      this.cdr.detectChanges()
    }
  }

  private doSearch(): void {
    // Ensure user is properly initialized BEFORE reset
    if (!this.user || !this.user.languageBooks || this.user.languageBooks.length === 0) {
      console.warn('User languageBooks not initialized, re-initializing user')
      this.initializeUser()
    }

    this.reset()
    this.searched = true

    if (!this.adv_search) {
      this.adv_search = new Search()
      if (this.shouldLoadFavorites()) {
        this.getFavoritesBooks()
      }
    } else {
      this.favorites.length = 0
      this.favoritesCache = null
    }

    // CRUCIAL: Configurar idiomas - ALWAYS ensure languages are set
    this.adv_search.languages = normalizeBookLanguages(this.user?.languageBooks || this.authState.getLanguageBooks())
    this.getAll()
  }

  private shouldLoadFavorites(): boolean {
    return this.router.url === "/books" && !this.hasSpecificSearchCriteria(this.adv_search)
  }

  private hasSpecificSearchCriteria(search: Search | null): boolean {
    if (!search) return false
    return !!(
      !!search.exactAuthor || (search.author && search.author.length > 0) ||
      (search.path && search.path.length > 0) ||
      (search.selectedTags && search.selectedTags.length > 0) ||
      (search.serie && search.serie.length > 0) ||
      (search.title && search.title.length > 0) ||
      search.ini ||
      search.end ||
      search.min ||
      search.max
    )
  }

  getFavoritesBooks(): void {
    if (this.favoritesCache) {
      this.favorites = [...this.favoritesCache]
      this.cdr.detectChanges()
      return
    }

    if (!this.user.username) {
      return
    }

    this.bookService
      .getFavorites(this.user.username)
      .pipe(takeUntil(this.searchChanged$), takeUntil(this.destroy$))
      .subscribe({
        next: (data: Book[]) => {
          this.favorites.length = 0

          const favoritesWithTempData: BookWithTempImage[] = data.filter(book => book != null).map((book) => {
            const processedBook: BookWithTempImage = { ...book }
            const coverUrl = this.bookService.buildCoverImageUrl(book.id)

            processedBook.coverUrl = coverUrl || undefined
            processedBook.image = undefined
            processedBook.originalImage = coverUrl || undefined

            if (book.rating) {
              processedBook.rating = Math.round(book.rating)
            }

            if (!processedBook.authors || !Array.isArray(processedBook.authors)) {
              processedBook.authors = []
            }

            return processedBook
          })

          Array.prototype.push.apply(this.favorites, favoritesWithTempData)
          this.favoritesCache = [...favoritesWithTempData]
          this.cdr.detectChanges()
        },
        error: (error) => {
          console.error("Error fetching favorites:", error)
        },
      })
  }

  isAdmin(): boolean {
    return !!this.user && this.user.role === "ADMIN"
  }

  private reset(): void {
    this.searchChanged$.next()
    this.isScrolling = false
    this.total = 0
    this.partialTotal = false
    this.page = 0
    this.exhausted = false

    const storedSort = sessionStorage.getItem("books_order")
    if (storedSort && this.sorts && this.sorts.length > 0 && this.sorts.some((s) => s && s.value === storedSort)) {
      this.selectedSort = storedSort
    } else if (this.sorts && this.sorts.length > 0 && this.sorts[0] && this.sorts[0].value) {
      this.selectedSort = this.sorts[0].value
    } else {
      this.selectedSort = "id,desc"
    }

    if (this.selectedSort) {
      const index = this.selectedSort.indexOf(",")
      if (index > -1) {
        this.sort = this.selectedSort.slice(0, index)
        this.order = this.selectedSort.slice(index + 1)
      } else {
        this.sort = "id"
        this.order = "desc"
      }
    }

    this.books.length = 0
    this.cdr.detectChanges()
  }

  public isGlobalSearch(search: Search | null): boolean {
    return (
      !!search &&
      !!search.path &&
      search.path.length > 0 &&
      !this.hasValue(search.title) &&
      !this.hasValue(search.ini) &&
      !this.hasValue(search.end) &&
      !this.hasValue(search.min) &&
      !this.hasValue(search.max) &&
      !this.hasArrayValue(search.selectedTags) &&
      !this.hasValue(search.exactAuthor || search.author) &&
      !this.hasValue(search.serie)
    )
  }

  public isAuthorSearch(search: Search | null): boolean {
    return (
      !!search &&
      !!(search.exactAuthor || search.author) &&
      !this.hasValue(search.title) &&
      !this.hasValue(search.ini) &&
      !this.hasValue(search.end) &&
      !this.hasValue(search.min) &&
      !this.hasValue(search.max) &&
      !this.hasArrayValue(search.selectedTags) &&
      !this.hasValue(search.serie) &&
      !this.hasValue(search.path)
    )
  }

  public isTagSearch(search: Search | null): boolean {
    return (
      !!search &&
      this.hasArrayValue(search.selectedTags) &&
      !this.hasValue(search.title) &&
      !this.hasValue(search.ini) &&
      !this.hasValue(search.end) &&
      !this.hasValue(search.min) &&
      !this.hasValue(search.max) &&
      !this.hasValue(search.exactAuthor || search.author) &&
      !this.hasValue(search.serie) &&
      !this.hasValue(search.path)
    )
  }

  public isSerieSearch(search: Search | null): boolean {
    return (
      !!search &&
      !!search.serie &&
      search.serie.length > 0 &&
      !this.hasValue(search.title) &&
      !this.hasValue(search.ini) &&
      !this.hasValue(search.end) &&
      !this.hasValue(search.min) &&
      !this.hasValue(search.max) &&
      !this.hasArrayValue(search.selectedTags) &&
      !this.hasValue(search.exactAuthor || search.author) &&
      !this.hasValue(search.path)
    )
  }

  private hasValue(value: any): boolean {
    return value !== null && value !== undefined && value !== ""
  }

  private hasArrayValue(value: any[] | null | undefined): boolean {
    return !!value && Array.isArray(value) && value.length > 0
  }

  private createFiltersKey(search: Search | null): string {
    if (!search) {
      return "default"
    }

    return JSON.stringify(search)
  }

  close(): void {
    this.location.back()
  }

  readonly savingFavorites = new Set<string>()

  isSaved(book: BookWithTempImage): boolean {
    return this.favorites.some(item => item.id === book.id)
  }

  toggleFavorite(book: BookWithTempImage): void {
    if (!book.path || !this.user.username || this.savingFavorites.has(book.id)) return
    const saved = this.isSaved(book)
    const request = saved ? this.bookService.deleteFavorite(book.path, this.user.username)
      : this.bookService.addFavorite(book.path, this.user.username)
    this.savingFavorites.add(book.id)
    request.pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.savingFavorites.delete(book.id)
        this.favoritesCache = null
        this.getFavoritesBooks()
      },
      error: () => {
        this.savingFavorites.delete(book.id)
        this.messageService.add({ severity: 'error', detail: this.translate.instant('locale.books.favorite.add.error') })
        this.cdr.markForCheck()
      }
    })
  }

  get hasCatalogueFilter(): boolean {
    const params = this.route.snapshot.queryParamMap
    return params.has('adv_search') || params.has('author')
  }

  get catalogueFeature(): BookWithTempImage | undefined {
    return this.hasCatalogueFilter ? undefined : this.books?.[0]
  }

  setView(isList: boolean): void {
    if (this.isListView === isList) return
    this.isListView = isList
    this.cdr.detectChanges()
  }
}
