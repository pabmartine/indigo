package com.martinia.indigo.book.infrastructure.api.controllers;

import com.martinia.indigo.book.infrastructure.api.model.BookDto;
import com.martinia.indigo.book.domain.model.BookPageData;
import com.martinia.indigo.book.infrastructure.api.model.BookSummaryPageDto;
import com.martinia.indigo.book.infrastructure.api.model.BookSummarySliceDto;
import com.martinia.indigo.book.infrastructure.api.model.BookSummaryDto;
import com.martinia.indigo.book.infrastructure.api.mappers.BookDtoMapper;
import com.martinia.indigo.book.infrastructure.api.mappers.BookSummaryDtoMapper;
import com.martinia.indigo.book.domain.model.Book;
import com.martinia.indigo.book.domain.ports.usecases.FindAllBooksUseCase;
import com.martinia.indigo.common.domain.model.Search;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.parameters.RequestBody;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import jakarta.annotation.Resource;
import java.util.List;

@RestController
@RequestMapping("/api/book")
@Tag(name = "Books", description = "API for book management")
public class FindAllBooksController {

	@Resource
	private FindAllBooksUseCase useCase;

	@Resource
	private BookDtoMapper mapper;

	@Resource
	private BookSummaryDtoMapper summaryMapper;

	@Operation(summary = "Find all books with advanced search and pagination",
			description = "Retrieves a paginated and sortable list of books based on advanced search criteria.",
			requestBody = @RequestBody(description = "Search object with criteria for filtering books (optional)",
					content = @Content(mediaType = "application/json", schema = @Schema(implementation = Search.class))),
			responses = {
					@ApiResponse(responseCode = "200", description = "Successfully retrieved the list of books",
							content = @Content(mediaType = "application/json",
									schema = @Schema(implementation = BookDto.class)))
			})
	@PostMapping(value = "/all/advance", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<List<BookDto>> getBooks(
			@org.springframework.web.bind.annotation.RequestBody(required = false) Search search,
			@Parameter(description = "Page number for pagination (0-indexed)", example = "0") @RequestParam int page,
			@Parameter(description = "Number of books per page", example = "10") @RequestParam int size,
			@Parameter(description = "Field to sort by (e.g., 'title')", example = "title") @RequestParam String sort,
			@Parameter(description = "Sort order (asc or desc)", example = "asc") @RequestParam String order) {
		List<Book> books = useCase.findAll(search, page, size, sort, order);
		List<BookDto> booksDto = mapper.domains2Dtos(books);
		return new ResponseEntity<>(booksDto, HttpStatus.OK);
	}

	@Operation(summary = "Find all books summary",
			description = "Retrieves a paginated and sortable lightweight list of books for cards and grids.",
			requestBody = @RequestBody(description = "Search object with criteria for filtering books (optional)",
					content = @Content(mediaType = "application/json", schema = @Schema(implementation = Search.class))),
			responses = {
					@ApiResponse(responseCode = "200", description = "Successfully retrieved the lightweight list of books",
							content = @Content(mediaType = "application/json",
									schema = @Schema(implementation = BookSummaryDto.class)))
			})
	@PostMapping(value = "/all/advance/summary", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<List<BookSummaryDto>> getBooksSummary(
			@org.springframework.web.bind.annotation.RequestBody(required = false) Search search,
			@Parameter(description = "Page number for pagination (0-indexed)", example = "0") @RequestParam int page,
			@Parameter(description = "Number of books per page", example = "10") @RequestParam int size,
			@Parameter(description = "Field to sort by (e.g., 'title')", example = "title") @RequestParam String sort,
			@Parameter(description = "Sort order (asc or desc)", example = "asc") @RequestParam String order) {
		List<Book> books = useCase.findSummary(search, page, size, sort, order);
		List<BookSummaryDto> booksDto = summaryMapper.domains2Dtos(books);
		return new ResponseEntity<>(booksDto, HttpStatus.OK);
	}

	@Operation(summary = "Find all books summary with total",
			description = "Retrieves a paginated lightweight list of books together with the total number of matching books.",
			requestBody = @RequestBody(description = "Search object with criteria for filtering books (optional)",
					content = @Content(mediaType = "application/json", schema = @Schema(implementation = Search.class))),
			responses = {
					@ApiResponse(responseCode = "200", description = "Successfully retrieved the lightweight list of books with total",
							content = @Content(mediaType = "application/json",
									schema = @Schema(implementation = BookSummaryPageDto.class)))
			})
	@PostMapping(value = "/all/advance/summary/page", consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<BookSummaryPageDto> getBooksSummaryPage(
			@org.springframework.web.bind.annotation.RequestBody(required = false) Search search,
			@Parameter(description = "Page number for pagination (0-indexed)", example = "0") @RequestParam int page,
			@Parameter(description = "Number of books per page", example = "10") @RequestParam int size,
			@Parameter(description = "Field to sort by (e.g., 'title')", example = "title") @RequestParam String sort,
			@Parameter(description = "Sort order (asc or desc)", example = "asc") @RequestParam String order) {
		BookPageData booksPage = useCase.findSummaryPage(search, page, size, sort, order);
		List<BookSummaryDto> booksDto = summaryMapper.domains2Dtos(booksPage.items());
		return new ResponseEntity<>(new BookSummaryPageDto(booksDto, booksPage.total(), page, size), HttpStatus.OK);
	}

	@PostMapping(value = "/all/advance/summary/page", params = "slice=true", consumes = MediaType.APPLICATION_JSON_VALUE)
	public ResponseEntity<BookSummarySliceDto> getBooksSlice(
			@org.springframework.web.bind.annotation.RequestBody(required = false) Search search,
			@RequestParam int page, @RequestParam int size, @RequestParam String sort, @RequestParam String order) {
		if (page < 0 || size < 1 || size > 200) return ResponseEntity.badRequest().build();
		var rows = useCase.findSummarySlice(search, page, size, sort, order);
		return ResponseEntity.ok(BookSummarySliceDto.from(summaryMapper.domains2Dtos(rows), page, size));
	}
}
