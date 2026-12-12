package com.martinia.indigo.book.domain.ports.repositories;

import com.martinia.indigo.book.infrastructure.mongo.entities.BookMongoEntity;
import com.martinia.indigo.common.domain.model.Search;
import com.martinia.indigo.configuration.infrastructure.mongo.BookSearchIndex;
import org.junit.jupiter.api.Test;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.MockitoAnnotations;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.TextCriteria;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CustomBookRepositoryImplTest {

	@Mock
	private MongoTemplate mongoTemplate;

	@InjectMocks
	private CustomBookRepositoryImpl customBookRepository;

	public CustomBookRepositoryImplTest() {
		MockitoAnnotations.initMocks(this);
	}

	@Test
	void sliceUsesOriginalOffsetAndDoesNotCount() {
		customBookRepository.findSummarySlice(new Search(), 3, 20, "id", "desc");
		var captured = org.mockito.ArgumentCaptor.forClass(Query.class);
		verify(mongoTemplate).find(captured.capture(), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class));
		assertEquals(60, captured.getValue().getSkip());
		assertEquals(21, captured.getValue().getLimit());
		org.mockito.Mockito.verifyNoMoreInteractions(mongoTemplate);
	}

	@Test
	void unfilteredCountUsesIdIndex() {
		when(mongoTemplate.count(org.mockito.ArgumentMatchers.any(Query.class), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class))).thenReturn(90_826L);
		assertEquals(90_826L, customBookRepository.countBooks(new Search()));
		var query = org.mockito.ArgumentCaptor.forClass(Query.class);
		verify(mongoTemplate).count(query.capture(), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class));
		assertEquals("_id_", query.getValue().getHint());
	}

	@Test
	void emptyFirstPageAvoidsCountButPageBeyondEndStillCounts() {
		when(mongoTemplate.find(org.mockito.ArgumentMatchers.any(Query.class), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class))).thenReturn(List.of());
		assertEquals(0, customBookRepository.findSummaryPage(new Search(), 0, 60, "title", "asc").total());
		org.mockito.Mockito.verify(mongoTemplate, org.mockito.Mockito.never()).count(org.mockito.ArgumentMatchers.any(Query.class), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class));
		when(mongoTemplate.count(org.mockito.ArgumentMatchers.any(Query.class), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class))).thenReturn(100L);
		assertEquals(100, customBookRepository.findSummaryPage(new Search(), 3, 60, "title", "asc").total());
	}

	@Test
	void count_WithSearchCriteria_ShouldReturnCount() {
		Search search = new Search();
		search.setPath("path");
		search.setTitle("title");
		search.setAuthor("author");
		search.setIni(Calendar.getInstance().getTime());
		search.setEnd(Calendar.getInstance().getTime());
		search.setMin(100);
		search.setMax(200);
		search.setSelectedTags(Arrays.asList("tag1", "tag2"));
		search.setSerie("serie");
		search.setLanguages(Arrays.asList("en", "es"));

		Query query = new Query();

		List<Criteria> criterias = new ArrayList<>();

		criterias.add(BookSearchIndex.global(search.getPath()));
		criterias.add(BookSearchIndex.title(search.getTitle()));
		criterias.add(BookSearchIndex.author(search.getAuthor()));
		criterias.add(Criteria.where("pubDate").gte(search.getIni()));

		Calendar cEnd = Calendar.getInstance();
		cEnd.setTime(search.getEnd());
		cEnd.set(Calendar.HOUR_OF_DAY, 23);
		cEnd.set(Calendar.MINUTE, 59);
		criterias.add(Criteria.where("pubDate").lte(cEnd.getTime()));

		criterias.add(Criteria.where("pages").gte(search.getMin()));
		criterias.add(Criteria.where("pages").lte(search.getMax()));

		criterias.add(Criteria.where("tags").in(search.getSelectedTags()));

		criterias.add(Criteria.where("serie.name").regex(java.util.regex.Pattern.quote(search.getSerie()), "i"));

		criterias.add(Criteria.where("languages").in(com.martinia.indigo.common.util.LanguageCodeUtils.expand(search.getLanguages())));

		query.addCriteria(new Criteria().andOperator(criterias.toArray(new Criteria[0])));
		query.withHint(BookSearchIndex.INDEX);

		long expectedCount = 10;
		when(mongoTemplate.count(query, BookMongoEntity.class)).thenReturn(expectedCount);

		long count = customBookRepository.countBooks(search);

		assertEquals(expectedCount, count);
		verify(mongoTemplate).count(query, BookMongoEntity.class);
	}

	@Test
	void findAll_WithSearchCriteriaAndPageable_ShouldReturnBookList() {
		Search search = new Search();
		search.setPath("path");
		search.setTitle("title");
		search.setAuthor("author");
		search.setIni(Calendar.getInstance().getTime());
		search.setEnd(Calendar.getInstance().getTime());
		search.setMin(100);
		search.setMax(200);
		search.setSelectedTags(Arrays.asList("tag1", "tag2"));
		search.setSerie("serie");
		search.setLanguages(Arrays.asList("en", "es"));

		int page = 0;
		int size = 10;
		String sort = "title";
		String order = "asc";
		Pageable pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.fromString(order), sort));

		Query query = new Query().with(pageable);

		List<Criteria> criterias = new ArrayList<>();

		criterias.add(BookSearchIndex.global(search.getPath()));
		criterias.add(BookSearchIndex.title(search.getTitle()));
		criterias.add(BookSearchIndex.author(search.getAuthor()));

		criterias.add(Criteria.where("pubDate").gte(search.getIni()));

		Calendar cEnd = Calendar.getInstance();
		cEnd.setTime(search.getEnd());
		cEnd.set(Calendar.HOUR_OF_DAY, 23);
		cEnd.set(Calendar.MINUTE, 59);
		criterias.add(Criteria.where("pubDate").lte(cEnd.getTime()));

		criterias.add(Criteria.where("pages").gte(search.getMin()));
		criterias.add(Criteria.where("pages").lte(search.getMax()));

		criterias.add(Criteria.where("tags").in(search.getSelectedTags()));

		criterias.add(Criteria.where("serie.name").regex(java.util.regex.Pattern.quote(search.getSerie()), "i"));

		criterias.add(Criteria.where("languages").in(com.martinia.indigo.common.util.LanguageCodeUtils.expand(search.getLanguages())));

		query.addCriteria(new Criteria().andOperator(criterias.toArray(new Criteria[0])));
		query.withHint(BookSearchIndex.INDEX);

		query.fields().exclude("search").exclude("reviews").exclude("similar").exclude("recommendations");

		List<BookMongoEntity> expectedBooks = new ArrayList<>();
		expectedBooks.add(new BookMongoEntity());
		expectedBooks.add(new BookMongoEntity());
		when(mongoTemplate.find(query, BookMongoEntity.class)).thenReturn(expectedBooks);

		List<BookMongoEntity> books = customBookRepository.findAll(search, page, size, sort, order);

		assertEquals(expectedBooks, books);
		verify(mongoTemplate).find(query, BookMongoEntity.class);
	}

	@Test
	void getRecommendationsWithoutAffinityDoesNotScanLibrary() {
		assertEquals(List.of(), customBookRepository.getRecommendationsByBook(new BookMongoEntity()));
		org.mockito.Mockito.verifyNoInteractions(mongoTemplate);
	}

	@Test
	void getSerie_WithSerieAndLanguages_ShouldReturnBooksInSerie() {
		String serie = "Serie1";
		List<String> languages = Arrays.asList("en", "es");

		Query query = new Query();

		List<Criteria> criterias = new ArrayList<>();
		criterias.add(Criteria.where("serie.name").is(serie));
		criterias.add(Criteria.where("languages").in(com.martinia.indigo.common.util.LanguageCodeUtils.expand(languages)));
		query.addCriteria(new Criteria().andOperator(criterias.toArray(new Criteria[0])));

		List<BookMongoEntity> expectedBooks = new ArrayList<>();
		expectedBooks.add(new BookMongoEntity());
		expectedBooks.add(new BookMongoEntity());
		when(mongoTemplate.find(query, BookMongoEntity.class)).thenReturn(expectedBooks);

		List<BookMongoEntity> books = customBookRepository.getSerie(serie, languages);

		assertEquals(expectedBooks, books);
verify(mongoTemplate).find(query, BookMongoEntity.class);
	}

	@Test
	void queriesDuringBackfillReturnUnavailableInsteadOfIncompleteResults() {
		var index = new BookSearchIndex(mongoTemplate);
		org.springframework.test.util.ReflectionTestUtils.setField(customBookRepository, "searchIndex", index);
		var search = new Search(); search.setAuthor("author");
		var error = org.junit.jupiter.api.Assertions.assertThrows(org.springframework.web.server.ResponseStatusException.class,
				() -> customBookRepository.findSummaryPage(search, 0, 20, "id", "desc"));
		assertEquals(503, error.getStatusCode().value());
		org.junit.jupiter.api.Assertions.assertThrows(org.springframework.web.server.ResponseStatusException.class,
				() -> customBookRepository.countBooks(search));
		org.mockito.Mockito.verifyNoInteractions(mongoTemplate);
	}

	@Test
	void exactAuthorBibliographyUsesStoredNamesEvenDuringSearchBackfill() {
		org.springframework.test.util.ReflectionTestUtils.setField(
				customBookRepository, "searchIndex", new BookSearchIndex(mongoTemplate));
		var search = new Search();
		search.setExactAuthor("A. A. Attanasio");
		search.setLanguages(List.of("es"));

		customBookRepository.findSummaryPage(search, 0, 24, "pubDate", "desc");

		var query = org.mockito.ArgumentCaptor.forClass(Query.class);
		verify(mongoTemplate).find(query.capture(), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class));
		var expected = new Query(new Criteria().andOperator(
				Criteria.where("authors").is("A. A. Attanasio"),
				Criteria.where("languages").in(List.of("es", "spa"))));
		assertEquals(expected.getQueryObject(), query.getValue().getQueryObject());
		assertEquals(new org.bson.Document("pubDate", -1).append("_id", -1), query.getValue().getSortObject());
		assertEquals(null, query.getValue().getHint());
	}

	@Test
	void resetLastMetadataSyncForIncompleteUnsetsColumn() {
		customBookRepository.resetLastMetadataSyncForIncomplete();
		var queryCaptor = org.mockito.ArgumentCaptor.forClass(Query.class);
		var updateCaptor = org.mockito.ArgumentCaptor.forClass(org.springframework.data.mongodb.core.query.Update.class);
		verify(mongoTemplate).updateMulti(queryCaptor.capture(), updateCaptor.capture(), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class));
		org.junit.jupiter.api.Assertions.assertNull(queryCaptor.getValue().getQueryObject().get("ratingAverage"));
		org.junit.jupiter.api.Assertions.assertTrue(updateCaptor.getValue().getUpdateObject().containsKey("$unset"));
	}

	@Test
	void resetLastMetadataSyncForAllUnsetsColumn() {
		customBookRepository.resetLastMetadataSyncForAll();
		var queryCaptor = org.mockito.ArgumentCaptor.forClass(Query.class);
		var updateCaptor = org.mockito.ArgumentCaptor.forClass(org.springframework.data.mongodb.core.query.Update.class);
		verify(mongoTemplate).updateMulti(queryCaptor.capture(), updateCaptor.capture(), org.mockito.ArgumentMatchers.eq(BookMongoEntity.class));
		org.junit.jupiter.api.Assertions.assertTrue(queryCaptor.getValue().getQueryObject().isEmpty());
		org.junit.jupiter.api.Assertions.assertTrue(updateCaptor.getValue().getUpdateObject().containsKey("$unset"));
	}

}
