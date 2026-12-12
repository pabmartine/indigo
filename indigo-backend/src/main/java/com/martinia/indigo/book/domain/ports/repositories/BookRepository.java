package com.martinia.indigo.book.domain.ports.repositories;

import com.martinia.indigo.book.infrastructure.mongo.entities.BookMongoEntity;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.data.mongodb.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BookRepository extends MongoRepository<BookMongoEntity, String>, CustomBookRepository {
    String INCOMPLETE_METADATA_QUERY = "{ 'ratingAverage': null, 'lastMetadataSync': null }";
    String ALL_UNMARKED_METADATA_QUERY = "{ 'lastMetadataSync': null }";

	@Query(value = "{ '_id': ?0 }", fields = "{ 'image': 1 }")
	Optional<BookMongoEntity> findCoverById(String id);

	@Query(value = "{ '_id': ?0 }", fields = "{ 'title': 1, 'tags': 1, 'authors': 1, 'languages': 1 }")
	Optional<BookMongoEntity> findRecommendationSource(String id);

	@Query("{ 'serie.name' : ?0 }")
	List<BookMongoEntity> findBooksBySerie(String serie);

	@Query("{ 'tags' : ?0 }")
	List<BookMongoEntity> findByTag(String name);

	@Query("{ 'title' : ?0 }")
	Optional<BookMongoEntity> findByTitle(String title);

	@Query("{ 'path' : ?0 }")
	Optional<BookMongoEntity> findByPath(String path);

	@Query("{ '$or': [ { 'isbn10': { '$in': ?0 } }, { 'isbn13': { '$in': ?0 } } ] }")
	List<BookMongoEntity> findByAnyIsbn(java.util.Collection<String> isbn);

	@Query(value = "{ '$or': [ { 'isbn10': { '$in': ?0 } }, { 'isbn13': { '$in': ?0 } } ] }",
			fields = "{ '_id': 1, 'title': 1, 'authors': 1, 'isbn10': 1, 'isbn13': 1, 'openLibraryWorkId': 1 }")
	List<BookMongoEntity> findCandidatesByAnyIsbn(java.util.Collection<String> isbn);

	@Query(value = "{ 'openLibraryWorkId': { '$in': ?0 } }",
			fields = "{ '_id': 1, 'title': 1, 'authors': 1, 'isbn10': 1, 'isbn13': 1, 'openLibraryWorkId': 1 }")
	List<BookMongoEntity> findCandidatesByOpenLibraryWorkIdIn(java.util.Collection<String> workIds);

	@Query(value = "{ 'title': { '$in': ?0 } }", collation = "{ 'locale': 'en', 'strength': 2 }",
			fields = "{ '_id': 1, 'title': 1, 'authors': 1, 'isbn10': 1, 'isbn13': 1, 'openLibraryWorkId': 1 }")
	List<BookMongoEntity> findCandidatesByTitleIn(java.util.Collection<String> titles);

	@Query(value = "{ 'title': ?0 }", collation = "{ 'locale': 'en', 'strength': 2 }")
	List<BookMongoEntity> findByTitleIgnoreCase(String title);

	@Query("{ 'path' : { $in: ?0 } }")
	List<BookMongoEntity> findByPathIn(List<String> paths);

	@Query(value = "{ 'path': { '$in': ?0 } }",
			fields = "{ '_id': 1, 'path': 1, 'title': 1, 'authors': 1, 'tags': 1, 'rating': 1, 'serie': 1, 'languages': 1, 'pages': 1, 'pubDate': 1 }")
	List<BookMongoEntity> findSummariesByPathIn(List<String> paths);

	@Query(value = INCOMPLETE_METADATA_QUERY, fields = "{ '_id': 1 }")
	List<BookMongoEntity> findBooksWithIncompleteMetadata();

	@Query(value = ALL_UNMARKED_METADATA_QUERY, fields = "{ '_id': 1 }")
	List<BookMongoEntity> findAllBookIds();

	long countByRatingAverageIsNull();

	@Query(value = "{ '$or': [ { 'isbn10.0': { '$exists': true } }, { 'isbn13.0': { '$exists': true } } ] }",
			fields = "{ 'isbn10': 1, 'isbn13': 1 }")
	List<BookMongoEntity> findBooksWithIsbn();

}
