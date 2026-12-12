package com.martinia.indigo.book.domain.ports.repositories;

import com.martinia.indigo.configuration.infrastructure.mongo.BookSearchIndex;
import com.martinia.indigo.book.domain.model.BookPageData;
import com.martinia.indigo.book.domain.model.Book;
import com.martinia.indigo.book.infrastructure.mongo.entities.BookMongoEntity;
import com.martinia.indigo.book.infrastructure.mongo.mappers.BookMongoMapper;
import com.martinia.indigo.common.domain.model.Search;
import com.martinia.indigo.common.util.LanguageCodeUtils;
import com.martinia.indigo.serie.domain.model.SeriePageData;
import com.mongodb.MongoClientSettings;
import com.mongodb.client.FindIterable;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.model.Filters;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.bson.Document;
import org.bson.codecs.configuration.CodecRegistry;
import org.bson.codecs.pojo.PojoCodecProvider;
import org.bson.conversions.Bson;
import org.bson.types.ObjectId;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.domain.Sort.Direction;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.aggregation.Aggregation;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.data.mongodb.core.query.TextCriteria;
import org.springframework.stereotype.Repository;
import org.springframework.util.CollectionUtils;

import jakarta.annotation.Resource;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;


@Repository
@Slf4j
public class CustomBookRepositoryImpl implements CustomBookRepository {

	@Override
	public void updateBookMetadata(BookMongoEntity book) {
		updateMetadataFields(book, List.of("ratingAverage", "ratingsCount", "ratingDistribution", "ratingProvider",
				"ratingUpdatedAt", "rating", "openLibraryWorkId", "openLibraryEditionId", "metadataMatchStatus",
				"metadataMatchConfidence", "provider", "lastMetadataSync"));
	}

	@Override
	public void updateReviewMetadata(BookMongoEntity book) {
		updateMetadataFields(book, List.of("reviews", "lastReviewsMetadataSync", "reviewsMetadataStatus", "reviewsMetadataError"));
	}

	@Override
	public void resetLastMetadataSyncForIncomplete() {
		mongoTemplate.updateMulti(
				Query.query(Criteria.where("ratingAverage").is(null)),
				new Update().unset("lastMetadataSync"),
				BookMongoEntity.class);
	}

	@Override
	public void resetLastMetadataSyncForAll() {
		mongoTemplate.updateMulti(
				new Query(),
				new Update().unset("lastMetadataSync"),
				BookMongoEntity.class);
	}

	private void updateMetadataFields(BookMongoEntity book, List<String> fields) {
		Document document = new Document();
		mongoTemplate.getConverter().write(book, document);
		Update update = new Update();
		for (String field : fields) {
			if (document.containsKey(field)) update.set(field, document.get(field));
			else update.unset(field);
		}
		mongoTemplate.updateFirst(Query.query(Criteria.where("id").is(book.getId())), update, BookMongoEntity.class);
	}

	private static final long SERIES_CACHE_TTL_MS = 10 * 60 * 1000L;
	// One aggregation feeds adjacent pages. Bound retained windows even with arbitrary filters.
	private record SeriesWindow(List<String> languages, boolean byCount, int direction, long start, int limit) {}
	private record CachedSeries(List<Document> rows, long total, long created) {}
	private final Map<SeriesWindow, CachedSeries> seriesCache = Collections.synchronizedMap(
			new LinkedHashMap<>(32, 0.75f, true) {
				@Override
				protected boolean removeEldestEntry(Map.Entry<SeriesWindow, CachedSeries> eldest) {
					return size() > 32;
				}
			});

	private static final Set<String> ALLOWED_SORT_FIELDS = new LinkedHashSet<>(Arrays.asList(
			"count", "title", "path", "pubDate", "pages", "rating", "lastModified", "_id", "id"
	));

	@Resource
	private MongoTemplate mongoTemplate;

	@Resource
	private BookMongoMapper bookMongoMapper;

	@org.springframework.beans.factory.annotation.Autowired
	private BookSearchIndex searchIndex;

	private String collectionName = BookMongoEntity.class.getAnnotation(org.springframework.data.mongodb.core.mapping.Document.class)
			.collection();


	public long countBooks(Search search) {
		Query query = buildSearchQuery(search);
		if (query.getQueryObject().isEmpty()) query.withHint("_id_");
		return mongoTemplate.count(query, BookMongoEntity.class);
	}

	@Override
	public long countReviews() {
		List<Document> pipeline = Arrays.asList(
				new Document("$project", new Document("reviewsCount",
						new Document("$size", new Document("$ifNull", Arrays.asList("$reviews", Collections.emptyList()))))),
				new Document("$group", new Document("_id", null).append("total", new Document("$sum", "$reviewsCount")))
		);

		Document result = mongoTemplate.getCollection(collectionName).aggregate(pipeline).first();
		return result == null ? 0L : Long.parseLong(String.valueOf(result.get("total")));
	}

	public List<BookMongoEntity> findAll(Search search, int page, int size, String sort, String order) {

		Query query = buildSearchQuery(search)
				.with(PageRequest.of(page, size, Sort.by(resolveDirection(order), resolveSortField(sort))));
		excludeHeavyBookFields(query);

		return mongoTemplate.find(query, BookMongoEntity.class);

	}

	@Override
	public List<BookMongoEntity> findSummary(Search search, int page, int size, String sort, String order) {
		return summaryRows(search, page, size, sort, order, false);
	}

	@Override
	public List<BookMongoEntity> findSummarySlice(Search search, int page, int size, String sort, String order) {
		return summaryRows(search, page, size, sort, order, true);
	}

	private List<BookMongoEntity> summaryRows(Search search, int page, int size, String sort, String order, boolean lookahead) {
		Sort sorting = Sort.by(resolveDirection(order), resolveSortField(sort));
		// Adjacent pages need a unique tie breaker, including ratings and publication dates.
		if (!"_id".equals(resolveSortField(sort))) {
			sorting = sorting.and(Sort.by(resolveDirection(order), "_id"));
		}
		Query query = buildSearchQuery(search).with(PageRequest.of(page, size, sorting));
		// Keep the offset at page * size. Changing the Pageable size would skip a row per page.
		if (lookahead) query.limit(size + 1);
		query.fields().include("_id").include("title").include("path").include("serie")
				.include("pubDate").include("pages").include("rating").include("authors")
				.include("tags").include("languages");
		return mongoTemplate.find(query, BookMongoEntity.class);
	}

	@Override
	public BookPageData findSummaryPage(Search search, int page, int size, String sort, String order) {
		long started = System.nanoTime();
		List<BookMongoEntity> entities = findSummary(search, page, size, sort, order);
		long queried = System.nanoTime();
		long total = entities.size() < size && (page == 0 || !entities.isEmpty())
				? (long) page * size + entities.size() : countBooks(search);
		long counted = System.nanoTime();
		List<Book> items = entities.stream().map(this::mapEntityToDomain).toList();
		long finished = System.nanoTime();
		// No search text or book data in diagnostic logs.
		var timingLog = finished - started >= 1_000_000_000L ? log.atInfo() : log.atDebug();
		timingLog.log("Book summary page={} size={} items={} total={} queryMs={} countMs={} mappingMs={} totalMs={}",
				page, size, items.size(), total, (queried - started) / 1_000_000L,
				(counted - queried) / 1_000_000L, (finished - counted) / 1_000_000L,
				(finished - started) / 1_000_000L);
		return new BookPageData(items, total);
	}

	@Override
	public BookPageData findAllPage(Search search, int page, int size, String sort, String order) {
		// Keep sort/limit in the find query so MongoDB can use an ordered index.
		List<Book> items = findAll(search, page, size, sort, order).stream()
				.map(this::mapEntityToDomain).toList();
		return new BookPageData(items, countBooks(search));
	}

	@Override
	public List<BookMongoEntity> findCategoryBatch(String afterId) {
		return maintenanceBatch(afterId, "tags", "languages");
	}

    @Override
    public List<BookMongoEntity> findMetadataIndexBatch(String afterId) {
        return maintenanceBatch(afterId, 1_000, "title", "authors", "isbn10", "isbn13", "openLibraryWorkId");
    }

	@Override
	public List<BookMongoEntity> findAuthorNamesBatch(String afterId) {
		return maintenanceBatch(afterId, 1_000, "authors", "languages");
	}

	@Override
	public List<BookMongoEntity> findReconciliationBatch(String afterId) {
		return maintenanceBatch(afterId, "path", "tags", "identifiers", "isbn10", "isbn13");
	}

	private List<BookMongoEntity> maintenanceBatch(String afterId, String... fields) {
		return maintenanceBatch(afterId, 100, fields);
	}

	private List<BookMongoEntity> maintenanceBatch(String afterId, int limit, String... fields) {
		Query query = new Query().with(Sort.by(Sort.Direction.ASC, "_id")).limit(limit);
		if (afterId != null) query.addCriteria(Criteria.where("id").gt(afterId));
		query.fields().include("_id");
		for (String field : fields) query.fields().include(field);
		return mongoTemplate.find(query, BookMongoEntity.class);
	}

	@Override
	public List<BookMongoEntity> findSimilarCandidates(Search search, int page) {
		Query query = buildSearchQuery(search).with(PageRequest.of(page, 100, Sort.by("_id")));
		query.fields().include("_id").include("authors");
		return mongoTemplate.find(query, BookMongoEntity.class);
	}

	@Override
	public void updateReconciledMetadata(BookMongoEntity book, boolean tagsChanged, boolean identifiersChanged) {
		Update update = new Update();
		if (tagsChanged) update.set("tags", book.getTags());
		if (identifiersChanged) {
			update.set("identifiers", book.getIdentifiers()).set("isbn10", book.getIsbn10())
					.set("isbn13", book.getIsbn13()).set("metadataMatchStatus", null)
					.set("metadataMatchConfidence", null);
		}
		if (tagsChanged || identifiersChanged) updateBook(book.getId(), update);
	}

	@Override
	public void updateSimilar(String bookId, List<String> similar) {
		updateBook(bookId, new Update().set("similar", similar));
	}

	@Override
	public void updateRecommendations(String bookId, List<String> recommendations) {
		updateBook(bookId, new Update().set("recommendations", recommendations));
	}

	private void updateBook(String bookId, Update update) {
		mongoTemplate.updateFirst(Query.query(Criteria.where("id").is(bookId)), update, BookMongoEntity.class);
	}

	@Override
	public List<BookMongoEntity> getRecommendationsByBook(BookMongoEntity book) {
		List<String> tags = book.getTags() == null ? List.of() : book.getTags();
		List<String> authors = book.getAuthors() == null ? List.of() : book.getAuthors();
		List<Criteria> affinities = new ArrayList<>();
		if (!tags.isEmpty()) affinities.add(Criteria.where("tags").in(tags));
		if (!authors.isEmpty()) affinities.add(Criteria.where("authors").in(authors));
		if (affinities.isEmpty()) return List.of();

		Criteria criteria = Criteria.where("id").ne(book.getId())
				.orOperator(affinities.toArray(Criteria[]::new));
		if (!CollectionUtils.isEmpty(book.getLanguages())) {
			criteria.and("languages").in(book.getLanguages().stream()
					.flatMap(language -> LanguageCodeUtils.variants(language).stream())
					.distinct().toList());
		}
		// Missing pages/dates must not exclude otherwise related books. Rank shared tags and authors.
		Document tagScore = new Document("$size", new Document("$setIntersection",
				List.of(new Document("$ifNull", List.of("$tags", List.of())), new Document("$literal", tags))));
		Document authorScore = new Document("$size", new Document("$setIntersection",
				List.of(new Document("$ifNull", List.of("$authors", List.of())), new Document("$literal", authors))));
		var aggregation = Aggregation.newAggregation(
				Aggregation.match(criteria),
				context -> new Document("$project", new Document("_id", 1).append("rating", 1).append("score",
						new Document("$add", List.of(new Document("$multiply", List.of(tagScore, 3)),
								new Document("$multiply", List.of(authorScore, 2)))))),
				Aggregation.sort(
						Sort.by(Direction.DESC, "score", "rating").and(Sort.by("_id"))),
				Aggregation.limit(200),
				Aggregation.project("_id"));
		return mongoTemplate.aggregate(aggregation, BookMongoEntity.class, BookMongoEntity.class).getMappedResults();
	}

	private Document buildSerieMatchDocument(List<String> languages) {
		Document match = new Document("serie.name", new Document("$gt", ""));
		if (languages != null && !languages.isEmpty()) {
			match.append("languages", new Document("$in", LanguageCodeUtils.expand(languages)));
		}
		return match;
	}

	@Override
	public Map<String, Long> getNumBooksBySerie(List<String> languages, int page, int size, String sort, String order) {
		return getSeriesPage(languages, page, size, sort, order).items();
	}

	@Override
	public Long getNumSeries(List<String> languages) {
		return getSeriesPage(languages, 0, 1, "name", "asc").total();
	}

	@Override
	public SeriePageData getSeriesPage(List<String> languages, int page, int size, String sort, String order) {
		if (page < 0 || size < 1) throw new IllegalArgumentException("Invalid series page");
		long offset = (long) page * size;
		int limit = size * Math.max(1, 500 / size);
		long start = offset - offset % limit;
		List<String> filters = languages == null ? List.of() : languages.stream().distinct().sorted().toList();
		SeriesWindow key = new SeriesWindow(filters, "numBooks".equals(sort),
				"asc".equalsIgnoreCase(order) ? 1 : -1, start, limit);
		CachedSeries cached = seriesCache.get(key);
		if (cached == null || System.currentTimeMillis() - cached.created() >= SERIES_CACHE_TTL_MS) {
			cached = loadSeriesWindow(key);
			if (limit <= 500) seriesCache.put(key, cached);
		}
		Map<String, Long> items = new LinkedHashMap<>();
		int from = (int) (offset - start);
		for (int i = from; i < Math.min(from + size, cached.rows().size()); i++) {
			Document row = cached.rows().get(i);
			items.put(row.getString("_id"), ((Number) row.get("count")).longValue());
		}
		return new SeriePageData(items, cached.total());
	}

	private CachedSeries loadSeriesWindow(SeriesWindow key) {
		Document sort = new Document();
		if (key.byCount()) sort.append("count", key.direction());
		sort.append("_id", key.direction());
		List<Document> pipeline = List.of(
				new Document("$match", buildSerieMatchDocument(key.languages())),
				new Document("$project", new Document("serie.name", 1).append("_id", 0)),
				new Document("$group", new Document("_id", "$serie.name").append("count", new Document("$sum", 1L))),
				new Document("$facet", new Document("items", List.of(
						new Document("$sort", sort), new Document("$skip", key.start()), new Document("$limit", key.limit())))
						.append("total", List.of(new Document("$count", "count")))));
		Document facet = mongoTemplate.getCollection(collectionName).aggregate(pipeline).first();
		if (facet == null) return new CachedSeries(List.of(), 0, System.currentTimeMillis());
		List<Document> totals = facet.getList("total", Document.class);
		long total = totals.isEmpty() ? 0 : ((Number) totals.getFirst().get("count")).longValue();
		return new CachedSeries(facet.getList("items", Document.class), total, System.currentTimeMillis());
	}

	@Override
	public Optional<String> findFirstImageBySerie(String serie) {
		if (StringUtils.isBlank(serie)) {
			return Optional.empty();
		}

		Query query = new Query()
				.addCriteria(Criteria.where("serie.name").is(serie))
				.with(Sort.by(Sort.Direction.ASC, "serie.index").and(Sort.by(Sort.Direction.ASC, "_id")))
				.limit(1);
		query.fields().include("image");

		BookMongoEntity book = mongoTemplate.findOne(query, BookMongoEntity.class);
		return Optional.ofNullable(book)
				.map(BookMongoEntity::getImage)
				.filter(StringUtils::isNotBlank);
	}

	private Query buildSearchQuery(Search search) {
		Query query = new Query();
		boolean substringSearch = search != null && (StringUtils.isNotBlank(search.getPath())
				|| StringUtils.isNotBlank(search.getTitle()) || StringUtils.isNotBlank(search.getAuthor()));
		if (substringSearch && searchIndex != null) searchIndex.requireReady();

		List<Criteria> criterias = new ArrayList<>();

		if (search != null && !search.isEmpty()) {
			if (StringUtils.isNotBlank(search.getPath())) {
				// The historical "path" parameter is the global title/author search from the header.
				criterias.add(BookSearchIndex.global(search.getPath()));
			}

			if (StringUtils.isNotBlank(search.getTitle())) {
				criterias.add(BookSearchIndex.title(search.getTitle()));
			}

			if (StringUtils.isNotBlank(search.getAuthor())) {
				criterias.add(BookSearchIndex.author(search.getAuthor()));
			}

			if (StringUtils.isNotBlank(search.getExactAuthor())) {
				String author = search.getExactAuthor();
				// EPUB imports historically consolidate this credit under one author record.
				criterias.add("AA. VV.".equals(author)
						? Criteria.where("authors").in(author, "VV., AA.")
						: Criteria.where("authors").is(author));
			}

			if (search.getIni() != null) {
				criterias.add(Criteria.where("pubDate").gte(search.getIni()));
			}

			if (search.getEnd() != null) {
				Calendar c = Calendar.getInstance();
				c.setTime(search.getEnd());
				c.set(Calendar.HOUR_OF_DAY, 23);
				c.set(Calendar.MINUTE, 59);
				criterias.add(Criteria.where("pubDate").lte(c.getTime()));
			}

			if (search.getMin() != null) {
				criterias.add(Criteria.where("pages").gte(search.getMin()));
			}

			if (search.getMax() != null) {
				criterias.add(Criteria.where("pages").lte(search.getMax()));
			}

			if (!CollectionUtils.isEmpty(search.getSelectedTags())) {
				criterias.add(Criteria.where("tags").in(search.getSelectedTags()));
			}

			if (StringUtils.isNotBlank(search.getSerie())) {
				criterias.add(search.isExactSerie() ? Criteria.where("serie.name").is(search.getSerie())
						: Criteria.where("serie.name").regex(Pattern.quote(search.getSerie()), "i"));
			}
		}

		if (search != null) {
			if (!CollectionUtils.isEmpty(search.getLanguages())) {
				criterias.add(Criteria.where("languages").in(LanguageCodeUtils.expand(search.getLanguages())));
			}
			if (!criterias.isEmpty()) {
				query.addCriteria(new Criteria().andOperator(criterias.toArray(new Criteria[0])));
			}
		}

		if (substringSearch) {
			// Keep the full exact predicate above to verify order, repeated grams and author boundaries.
			Optional<Set<Object>> candidates = searchIndex == null ? Optional.empty() : searchIndex.candidateIds(search);
			if (candidates.isPresent()) {
				query.addCriteria(Criteria.where("_id").in(candidates.get()));
				query.withHint("_id_");
			} else {
				query.withHint(BookSearchIndex.INDEX);
			}
		}
		return query;
	}

	private void excludeHeavyBookFields(Query query) {
		query.fields()
				.exclude("search")
				.exclude("reviews")
				.exclude("similar")
				.exclude("recommendations");
	}

	private Bson buildSearchMatchDocument(Search search) {
		Query query = buildSearchQuery(search);
		Document document = query.getQueryObject();
		return document.isEmpty() ? null : new Document("$match", document);
	}

	private Book mapEntityToDomain(BookMongoEntity entity) {
		return bookMongoMapper.entity2Domain(entity);
	}

	@Override
	public List<BookMongoEntity> getSerie(String serie, List<String> languages) {
		return mongoTemplate.find(serieQuery(serie, languages), BookMongoEntity.class);
	}

	@Override
	public List<BookMongoEntity> getSeriePreview(String serie, List<String> languages) {
		Query query = serieQuery(serie, languages).with(Sort.by("serie.index", "_id")).limit(5);
		query.fields().include("_id").include("title").include("serie");
		return mongoTemplate.find(query, BookMongoEntity.class);
	}

	private Query serieQuery(String serie, List<String> languages) {
		Query query = new Query();

		List<Criteria> criterias = new ArrayList<>();

		criterias.add(Criteria.where("serie.name").is(serie));

		if (!CollectionUtils.isEmpty(languages)) {
			criterias.add(Criteria.where("languages").in(LanguageCodeUtils.expand(languages)));
		}
		query.addCriteria(new Criteria().andOperator(criterias.toArray(new Criteria[criterias.size()])));

		return query;
	}

	@Override
	public List<BookMongoEntity> getSimilar(List<String> similar, List<String> languages) {
		if (CollectionUtils.isEmpty(similar)) {
			return Collections.emptyList();
		}

		List<ObjectId> ids = similar.stream()
				.filter(id -> id != null && ObjectId.isValid(id))
				.distinct()
				.map(ObjectId::new)
				.collect(Collectors.toList());

		if (ids.isEmpty()) {
			return Collections.emptyList();
		}

		Bson idFilter = Filters.in("_id", ids);
		Bson filter = CollectionUtils.isEmpty(languages)
				? idFilter
				: Filters.and(idFilter, Filters.in("languages", LanguageCodeUtils.expand(languages)));

		CodecRegistry pojoCodecRegistry = org.bson.codecs.configuration.CodecRegistries.fromRegistries(
				MongoClientSettings.getDefaultCodecRegistry(),
				org.bson.codecs.configuration.CodecRegistries.fromProviders(PojoCodecProvider.builder().automatic(true).build()));

		List<BookMongoEntity> result = new ArrayList<>(ids.size());
		FindIterable<BookMongoEntity> data = mongoTemplate.getCollection(collectionName)
				.withCodecRegistry(pojoCodecRegistry)
				.find(filter, BookMongoEntity.class);

		data.iterator().forEachRemaining(result::add);
		Collections.shuffle(result);
		return result;
	}

	@Override
	public List<BookMongoEntity> getRecommendationsByBook(List<String> recommendations, List<String> languages, int num) {
		if (CollectionUtils.isEmpty(recommendations) || num <= 0) {
			return Collections.emptyList();
		}

		List<ObjectId> ids = recommendations.stream()
				.filter(Objects::nonNull)
				.map(ObjectId::new)
				.collect(Collectors.toList());

		if (ids.isEmpty()) {
			return Collections.emptyList();
		}

		Bson idFilter = Filters.in("_id", ids);
		Bson filter = CollectionUtils.isEmpty(languages)
				? idFilter
				: Filters.and(idFilter, Filters.in("languages", LanguageCodeUtils.expand(languages)));

		CodecRegistry pojoCodecRegistry = org.bson.codecs.configuration.CodecRegistries.fromRegistries(
				MongoClientSettings.getDefaultCodecRegistry(),
				org.bson.codecs.configuration.CodecRegistries.fromProviders(PojoCodecProvider.builder().automatic(true).build()));

		List<BookMongoEntity> result = new ArrayList<>(Math.min(ids.size(), num));
		FindIterable<BookMongoEntity> books = mongoTemplate.getCollection(collectionName)
				.withCodecRegistry(pojoCodecRegistry)
				.find(filter, BookMongoEntity.class);

		books.iterator().forEachRemaining(result::add);
		Collections.shuffle(result);
		if (result.size() > num) {
			return new ArrayList<>(result.subList(0, num));
		}
		return result;
	}

	@Resource
	private UserRecommendationQuery userRecommendationQuery;

	@Override
	public long countRecommendationsByUser(String user) {
		return userRecommendationQuery.count(user);
	}

	@Override
	public List<BookMongoEntity> getRecommendationsByUser(String user, int page, int size, String sort, String order) {
		return userRecommendationQuery.page(user, page, size, sort, order, false).items();
	}

	@Override
	public BookPageData getRecommendationSummaryPage(String user, int page, int size, String sort, String order) {
		var result = userRecommendationQuery.page(user, page, size, sort, order, true);
		return new BookPageData(bookMongoMapper.entities2Domains(result.items()), result.total());
	}

	private String resolveSortField(String sort) {
		if (!ALLOWED_SORT_FIELDS.contains(sort)) {
			return "title";
		}
		return "id".equals(sort) ? "_id" : sort;
	}

	private Direction resolveDirection(String order) {
		return "desc".equalsIgnoreCase(order) ? Direction.DESC : Direction.ASC;
	}

	@Override
	public List<String> getBookLanguages() {
		return LanguageCodeUtils.normalizeAll(mongoTemplate.findDistinct(new Query(), "languages", BookMongoEntity.class, String.class));
	}

	@Override
	public void clearCache() {
		seriesCache.clear();
	}

	@Override
	public List<BookMongoEntity> getRankedSlice(String user, int page, int size, String order) {
		return userRecommendationQuery.rankedSlice(user, page, size, order);
	}
}
