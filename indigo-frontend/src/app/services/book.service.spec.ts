import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { BookService } from './book.service';

describe('BookService pagination', () => {
  const post = jasmine.createSpy('post');
  const service = new BookService({ post } as unknown as HttpClient);
  beforeEach(() => post.calls.reset());

  it('reuses the total for a complete interior page', () => {
    post.and.returnValue(of([{}, {}]));
    service.getAllSummaryPage({}, 1, 2, 'id', 'desc', 6).subscribe(page => expect(page.total).toBe(6));
    expect(post.calls.count()).toBe(1);
    expect(post.calls.first().args[0]).toContain('/summary?');
  });

  it('requests a fresh total for first, last and unknown pages', () => {
    post.and.returnValue(of({items: [], total: 0}));
    for (const [page, total] of [[0, 6], [2, 6], [1, 0]]) {
      service.getAllSummaryPage({}, page, 2, 'id', 'desc', total).subscribe();
      expect(post.calls.mostRecent().args[0]).toContain('/summary/page?');
    }
  });

  it('recovers when the catalog shrinks', () => {
    post.and.returnValues(of([]), of({items: [], total: 1}));
    service.getAllSummaryPage({}, 1, 2, 'id', 'desc', 6).subscribe(page => expect(page.total).toBe(1));
    expect(post.calls.count()).toBe(2);
  });
});
