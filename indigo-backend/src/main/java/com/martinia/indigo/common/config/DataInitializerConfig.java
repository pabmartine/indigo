package com.martinia.indigo.common.config;

import com.martinia.indigo.configuration.domain.ports.repositories.ConfigurationRepository;
import com.martinia.indigo.configuration.infrastructure.mongo.entities.ConfigurationMongoEntity;
import com.martinia.indigo.user.domain.model.RolesEnum;
import com.martinia.indigo.user.domain.ports.repositories.UserRepository;
import com.martinia.indigo.user.infrastructure.mongo.entities.UserMongoEntity;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.Resource;
import java.util.Arrays;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

@Slf4j
@Component
class DataInitializerConfig {

	@Resource
	private ConfigurationRepository configurationRepository;

	@Autowired
	private UserRepository userRepository;

	@Value("${data.initializer.user.admin.username}")
	private String username;

	@Value("${data.initializer.user.admin.password}")
	private String password;

	@Value("${data.initializer.books.recommendations}")
	private String recommendations;

	@PostConstruct
	private void init() {
		long started = System.nanoTime();
		log.info("Checking default administrator and settings");

		if (userRepository.findByUsername(username).isEmpty()) {
			UserMongoEntity user = UserMongoEntity.builder()
					.username(username)
					.password(password)
					.role(RolesEnum.ADMIN.name())
					.language(Locale.ENGLISH.getLanguage())
					.languageBooks(Arrays.asList("spa", "eng"))
					.build();
			userRepository.save(user);
		}

		if (configurationRepository.findByKey("books.recommendations").isEmpty()) {
			configurationRepository.save(ConfigurationMongoEntity.builder().key("books.recommendations").value(recommendations).build());
		}

		log.info("Default administrator and settings check finished: elapsedMs={}",
				TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
	}

}
