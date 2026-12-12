package com.martinia.indigo.book.application.favorite;

import com.martinia.indigo.book.domain.model.Book;
import com.martinia.indigo.book.domain.ports.repositories.BookRepository;
import com.martinia.indigo.book.domain.ports.usecases.favorite.FindFavoriteBooksUseCase;
import com.martinia.indigo.book.infrastructure.mongo.entities.BookMongoEntity;
import com.martinia.indigo.book.infrastructure.mongo.mappers.BookMongoMapper;
import com.martinia.indigo.user.domain.ports.repositories.UserRepository;
import org.springframework.stereotype.Service;

import jakarta.annotation.Resource;
import org.springframework.transaction.annotation.Transactional;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
@Transactional
public class FindFavoriteBooksUseCaseImpl implements FindFavoriteBooksUseCase {

	@Resource
	private UserRepository userRepository;

	@Resource
	private BookRepository bookRepository;

	@Resource
	private BookMongoMapper bookMongoMapper;

	@Override
	public List<Book> getFavoriteBooks(String user) {
		return favorites(user, false);
	}

	@Override
	public List<Book> getFavoriteSummaries(String user) {
		return favorites(user, true);
	}

	private List<Book> favorites(String user, boolean summary) {
		List<String> paths = userRepository.findByUsername(user)
				.map(entity -> entity.getFavoriteBooks()).orElseGet(List::of);
		if (paths.isEmpty()) {
			return List.of();
		}

		Map<String, Book> booksByPath = new HashMap<>();
		List<BookMongoEntity> entities = summary ? bookRepository.findSummariesByPathIn(paths)
				: bookRepository.findByPathIn(paths);
		for (BookMongoEntity entity : entities) {
			booksByPath.put(entity.getPath(), bookMongoMapper.entity2Domain(entity));
		}
		return paths.stream().map(booksByPath::get).toList();
	}
}
