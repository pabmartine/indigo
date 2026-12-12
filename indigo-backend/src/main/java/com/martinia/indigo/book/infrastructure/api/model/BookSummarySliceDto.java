package com.martinia.indigo.book.infrastructure.api.model;

import java.util.List;

/** A single lookahead row determines whether scrolling can continue without an exact count. */
public record BookSummarySliceDto(List<BookSummaryDto> items, boolean hasMore, int page, int size) {
	public static BookSummarySliceDto from(List<BookSummaryDto> rows, int page, int size) {
		boolean more = rows.size() > size;
		return new BookSummarySliceDto(more ? rows.subList(0, size) : rows, more, page, size);
	}
}
