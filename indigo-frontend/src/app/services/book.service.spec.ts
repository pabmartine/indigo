import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { BookService } from './book.service';
import { moreBooks } from '../domain/bookSummaryPage';

describe('BookService pagination', () => {
  it('requests one count-free slice per page, including the first', () => {
    const post = jasmine.createSpy('post').and.returnValue(of({items: [], hasMore: false}));
    const service = new BookService({ post } as unknown as HttpClient);
    for (const page of [0, 1, 2]) {
      service.getAllSummaryPage({}, page, 2, 'id', 'desc').subscribe();
      expect(post.calls.mostRecent().args[2].params).toEqual({page, size: 2, sort: 'id', order: 'desc', slice: true});
    }
    expect(post.calls.count()).toBe(3);
  });

  it('stops at a full last page without an extra request', () => {
    const response = {items: [{id: 'a'}], size: 1, page: 0};
    expect(moreBooks({...response, hasMore: true}, 1, 1)).toBeTrue();
    expect(moreBooks({...response, hasMore: false}, 1, 1)).toBeFalse();
    expect(moreBooks({...response, total: 2}, 1, 1)).toBeTrue();
  });
});
