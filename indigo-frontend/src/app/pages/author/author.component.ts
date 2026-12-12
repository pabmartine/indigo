import { moreBooks } from 'src/app/domain/bookSummaryPage';
import { CatalogViewport } from 'src/app/utils/catalog-viewport';
import { normalizeBookLanguages } from 'src/app/utils/book-languages';
import { Component, ViewChild, EventEmitter, ElementRef, HostListener, OnDestroy, Output, ChangeDetectorRef } from '@angular/core';
import { Subscription } from 'rxjs';
import { Author } from 'src/app/domain/author';
import { MessageService } from 'primeng/api';
import { MetadataService } from 'src/app/services/metadata.service';
import { TranslateService } from '@ngx-translate/core';
import { AuthorService } from 'src/app/services/author.service';
import { User } from 'src/app/domain/user';
import { Book } from 'src/app/domain/book';
import { Search } from 'src/app/domain/search';
import { BookService } from 'src/app/services/book.service';
import { AuthStateService } from 'src/app/services/auth-state.service';
import { ImageService } from 'src/app/utils/image.service';

@Component({
  selector: 'app-author',
  templateUrl: './author.component.html',
  styleUrls: ['./author.component.css'],
  providers: [MessageService]
})
export class AuthorComponent implements OnDestroy {

  @Output() eventClose: EventEmitter<void> = new EventEmitter<void>();
  @Output() eventOpen: EventEmitter<void> = new EventEmitter<void>();
  @Output() eventBook: EventEmitter<Book> = new EventEmitter<Book>();
  @Output() eventAuthor: EventEmitter<Author> = new EventEmitter<Author>();

  selected: Author;
  favoriteAuthor: boolean;
  user: User;

  books: Book[] = [];
  isLoadingBooks = false;
  booksLoadFailed = false;
  expandBooks: boolean;
  showExpandBooks: boolean;

  title: string;
  private adv_search: Search;
  private readonly pageSize = 24;
  private nextPage = 0;
  private booksRequest?: Subscription;
  private bibliography?: CatalogViewport;

  @ViewChild('bibliographyEnd') set bibliographyEnd(ref: ElementRef<HTMLElement> | undefined) {
    this.bibliography?.destroy();
    this.bibliography = undefined;
    if (!ref) return;
    const end = ref.nativeElement;
    this.bibliography = new CatalogViewport(end.parentElement!, end, () => {
      if (this.expandBooks && !this.booksLoadFailed) this.getAll();
    });
    this.bibliography.start();
  }
  private openTimer?: ReturnType<typeof setTimeout>;
  private overflowTimer?: ReturnType<typeof setTimeout>;

  total: number;
  hasMoreBooks = false;

  constructor(
    private bookService: BookService,
    private messageService: MessageService,
    private metadataService: MetadataService,
    private authorService: AuthorService,
    public translate: TranslateService,
    private cdr: ChangeDetectorRef,
    private authState: AuthStateService,
    private imageService: ImageService,
    private element: ElementRef<HTMLElement>
  ) { }

  ngOnDestroy(): void {
    this.cancelBookLoading();
  }

  private cancelBookLoading(): void {
    this.bibliography?.destroy();
    this.expandBooks = false;
    this.booksRequest?.unsubscribe();
    this.isLoadingBooks = false;
    clearTimeout(this.openTimer);
    clearTimeout(this.overflowTimer);
  }

  isAdmin() {
    return this.user.role == 'ADMIN';
  }

  showDetails(author: Author) {
    this.close();
    this.selected = author;
    this.user = this.authState.getCurrentUser() || { languageBooks: ['en'], role: 'USER', username: '' } as User;
    this.getFavoriteAuthor();
    this.doSearch();
    this.openTimer = setTimeout(() => {
      this.open();
    }, 200);
  }

  close() {
    this.cancelBookLoading();
    this.eventClose.emit();
  }

  open() {
    this.eventOpen.emit();
  }

  openBook(book: Book) {
    this.eventBook.emit(book);
  }

  refreshAuthor(): void {
    this.messageService.clear();
    this.messageService.add({
      severity: 'success',
      detail: this.translate.instant('locale.authors.refresh.process'),
      closable: false,
      life: 5000
    });

    this.metadataService.findAuthor("es", this.selected.name).subscribe({
      next: (data) => {
        this.selected = data;

        if (data.image && !data.image.startsWith('http') && !data.image.startsWith('data:')) {
          this.selected.image = this.imageService.toDataUrlSafe(data.image);
        } else if (data.image) {
          this.selected.image = data.image;
        }

        this.eventAuthor.emit(this.selected);

        this.messageService.clear();
        this.messageService.add({
          severity: 'success',
          detail: this.translate.instant('locale.authors.refresh.result.ok'),
          closable: false,
          life: 5000
        });

        // Forzar detección de cambios después de actualizar el autor
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.log(error);
        this.messageService.clear();
        this.messageService.add({
          severity: 'error',
          detail: this.translate.instant('locale.authors.refresh.result.error'),
          closable: false,
          life: 5000
        });
      }
    });
  }

  addFavoriteAuthor(): void {
    this.authorService.addFavorite(this.selected.name, this.user.username).subscribe({
      next: (data) => {
        this.favoriteAuthor = true;
        this.messageService.clear();
        this.messageService.add({
          severity: 'success',
          detail: this.translate.instant('locale.authors.favorites.add.ok'),
          closable: false,
          life: 5000
        });

        // Forzar detección de cambios para actualizar el botón de favorito
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.log(error);
        this.messageService.clear();
        this.messageService.add({
          severity: 'error',
          detail: this.translate.instant('locale.authors.favorites.add.error'),
          closable: false,
          life: 5000
        });
      }
    });
  }

  deleteFavoriteAuthor(): void {
    this.authorService.deleteFavorite(this.selected.name, this.user.username).subscribe({
      next: (data) => {
        this.favoriteAuthor = false;
        this.messageService.clear();
        this.messageService.add({
          severity: 'success',
          detail: this.translate.instant('locale.authors.favorites.delete.ok'),
          closable: false,
          life: 5000
        });

        // Forzar detección de cambios para actualizar el botón de favorito
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.log(error);
        this.messageService.clear();
        this.messageService.add({
          severity: 'error',
          detail: this.translate.instant('locale.authors.favorites.delete.error'),
          closable: false,
          life: 5000
        });
      }
    });
  }

  getFavoriteAuthor(): void {
    this.authorService.getFavorite(this.selected.name, this.user.username).subscribe({
      next: (data) => {
        if (data) {
          this.favoriteAuthor = true;
        }
        // Forzar detección de cambios después de verificar favorito
        this.cdr.detectChanges();
      },
      error: (error) => {
        console.log(error);
      }
    });
  }

  checkOverflowBooks() {
    const rows = this.element.nativeElement.querySelectorAll<HTMLElement>('.inline');
    this.showExpandBooks = this.expandBooks || this.hasMoreBooks ||
      Array.from(rows).some(row => row.clientWidth > 0 &&
        (row.scrollHeight > row.clientHeight || row.scrollWidth > row.clientWidth));
    this.cdr.markForCheck();
  }

  @HostListener('window:resize', ['$event'])
  onResize(event) {
    this.checkOverflowBooks();
  }

  private doSearch() {
    this.total = 0;
    this.hasMoreBooks = false;
    this.books = [];
    this.nextPage = 0;
    this.expandBooks = false;
    this.showExpandBooks = false;

    this.adv_search = new Search();
    this.adv_search.exactAuthor = this.selected.name;
    this.adv_search.languages = normalizeBookLanguages(this.user.languageBooks?.length ? this.user.languageBooks : this.authState.getLanguageBooks());

    this.getAll();
  }

  getAll(): void {
    if (this.isLoadingBooks || (this.nextPage > 0 && !this.hasMoreBooks)) return;

    this.isLoadingBooks = true;
    this.booksLoadFailed = false;
    this.booksRequest = this.bookService
      .getAllSummaryPage(this.adv_search, this.nextPage, this.pageSize, "pubDate", "desc").subscribe({
      next: (response) => {
        this.isLoadingBooks = false;
        const processedBooks = (response.items || []).map(book => ({
          ...book,
          image: undefined,
          coverUrl: this.bookService.buildCoverImageUrl(book.id) || book.image
        }));

        this.books = [...this.books, ...processedBooks];
        this.nextPage++;
        this.hasMoreBooks = moreBooks(response, this.books.length, this.pageSize);
        this.total = response.total ?? this.books.length;
        const suffix = response.total == null && this.hasMoreBooks ? '+' : '';
        this.title = this.translate.instant('locale.books.title_published') + "  (" + this.total + suffix + ")";
        this.bibliography?.refresh();
        this.cdr.detectChanges();

        this.overflowTimer = setTimeout(() => {
          this.checkOverflowBooks();
        }, 200);
      },
      error: (error) => {
        this.isLoadingBooks = false;
        this.booksLoadFailed = true;
        this.cdr.markForCheck();
        console.log(error);
        this.messageService.clear();
        this.messageService.add({
          severity: 'error',
          detail: this.translate.instant('locale.books.error.data'),
          closable: false,
          life: 5000
        });
      }
    });
  }
}
