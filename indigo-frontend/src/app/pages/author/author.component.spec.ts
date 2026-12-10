import { NO_ERRORS_SCHEMA, Pipe, PipeTransform } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { AuthorComponent } from './author.component';
import { AuthorService } from 'src/app/services/author.service';
import { BookService } from 'src/app/services/book.service';
import { MetadataService } from 'src/app/services/metadata.service';
import { AuthStateService } from 'src/app/services/auth-state.service';

@Pipe({ name: 'translate' })
class TranslateStub implements PipeTransform {
  transform(value: string): string { return value; }
}

describe('Author detail content', () => {
  let metadata: { findAuthor: jasmine.Spy };
  let books: { getAllSummaryPage: jasmine.Spy; buildCoverImageUrl: (id: string) => string };
  beforeEach(async () => {
    metadata = { findAuthor: jasmine.createSpy('findAuthor').and.returnValue(of({ name: 'A. A. Attanasio', description: 'Bio' })) };
    books = {
      getAllSummaryPage: jasmine.createSpy('getAllSummaryPage'),
      buildCoverImageUrl: id => '/cover/' + id
    };
    await TestBed.configureTestingModule({
      declarations: [AuthorComponent, TranslateStub],
      providers: [
        { provide: AuthorService, useValue: { getFavorite: () => of(false) } },
        { provide: BookService, useValue: books },
        { provide: MetadataService, useValue: metadata },
        { provide: AuthStateService, useValue: { getCurrentUser: () => ({ role: 'USER', languageBooks: ['es'] }) } },
        { provide: TranslateService, useValue: { instant: (key: string) => key } }
      ],
      schemas: [NO_ERRORS_SCHEMA]
    }).compileComponents();
  });

  it('renders the stored description and photo in desktop and mobile layouts', () => {
    const fixture = TestBed.createComponent(AuthorComponent);
    fixture.componentInstance.user = { role: 'USER' } as any;
    fixture.componentInstance.selected = { id: '1', name: 'A. A. Attanasio', description: '<p>Descripción almacenada</p>', image: 'data:image/png;base64,aW1hZ2U=' };
    fixture.detectChanges();
    const descriptions = fixture.nativeElement.querySelectorAll('.book-detail-comment');
    expect(descriptions.length).toBe(2);
    descriptions.forEach((node: HTMLElement) => expect(node.textContent).toBe('Descripción almacenada'));
    expect(fixture.nativeElement.querySelectorAll('.book-detail-image').length).toBe(2);
  });

  it('refreshes by name even when sort is different or missing', () => {
    const fixture = TestBed.createComponent(AuthorComponent);
    const component = fixture.componentInstance;
    component.user = { role: 'ADMIN' } as any;
    for (const sort of [undefined, 'Attanasio, A. A.']) {
      component.selected = { id: '1', name: 'A. A. Attanasio', sort };
      component.refreshAuthor();
      expect(metadata.findAuthor.calls.mostRecent().args).toEqual(['es', 'A. A. Attanasio']);
    }
  });

  it('loads the bibliography in pages and cancels pending pages when another author opens', () => {
    const nextPage = new Subject<any>();
    books.getAllSummaryPage.and.returnValues(
      of({ total: 25, items: Array.from({ length: 24 }, (_, i) => ({ id: String(i) })) }),
      nextPage,
      of({ total: 1, items: [{ id: 'new' }] })
    );
    const fixture = TestBed.createComponent(AuthorComponent);
    const component = fixture.componentInstance;
    component.showDetails({ id: '1', name: 'First author' });
    expect(books.getAllSummaryPage.calls.mostRecent().args.slice(1)).toEqual([0, 24, 'pubDate', 'desc']);
    expect(books.getAllSummaryPage.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({
      exactAuthor: 'First author', languages: ['es']
    }));
    expect(component.books.length).toBe(24);

    component.getAll();
    component.getAll();
    expect(books.getAllSummaryPage).toHaveBeenCalledTimes(2);
    expect(books.getAllSummaryPage.calls.mostRecent().args.slice(1)).toEqual([1, 24, 'pubDate', 'desc']);

    component.showDetails({ id: '2', name: 'Second author' });
    expect(nextPage.observed).toBeFalse();
    expect(component.books.map(book => book.id)).toEqual(['new']);
    fixture.destroy();
  });
});
