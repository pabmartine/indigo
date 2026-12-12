package com.martinia.indigo.book.domain.ports.usecases;

import com.martinia.indigo.book.domain.model.Book;
import com.martinia.indigo.book.domain.model.BookPageData;
import com.martinia.indigo.common.domain.model.Search;

import java.util.List;

public interface FindAllBooksUseCase {

	List<Book> findAll(Search search, int page, int size, String sort, String order);

	List<Book> findSummary(Search search, int page, int size, String sort, String order);

	BookPageData findSummaryPage(Search search, int page, int size, String sort, String order);

	BookPageData findAllPage(Search search, int page, int size, String sort, String order);

	List<Book> findSummarySlice(Search search, int page, int size, String sort, String order);
}
