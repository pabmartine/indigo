package com.martinia.indigo.file.application;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.martinia.indigo.book.domain.ports.repositories.BookRepository;
import jakarta.annotation.Resource;
import java.nio.file.*;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Service;
import lombok.extern.slf4j.Slf4j;

/** A journal lives on the same persistent volume as the EPUB and its recovery copy. */
@Service
@Slf4j
public class ImportRecoveryJournal {
    @Resource private BookRepository books;
    @Value("${book.library.path}") private String library;
    @Value("${book.library.uploads}") private String uploads;
    private final ObjectMapper mapper = new ObjectMapper();
    private volatile boolean recoveryFinished;
    public record Entry(String bookId, float version, String source, String target, String backup) { }

    public void prepare(String id, float version, Path source, Path target, Path backup) throws IOException {
        Path journal = marker(backup);
        Path temporary = Files.createTempFile(backup.getParent(), ".journal-", ".tmp");
        try {
            mapper.writeValue(temporary.toFile(), new Entry(id, version, source.toAbsolutePath().toString(),
                    target.toAbsolutePath().toString(), backup.toAbsolutePath().toString()));
            Files.move(temporary, journal, StandardCopyOption.ATOMIC_MOVE);
        } finally { Files.deleteIfExists(temporary); }
    }
    public static Path marker(Path backup) { return Path.of(backup + ".json"); }

    // Start the HTTP server first, then recover before the pending-import startup listener.
    @EventListener(ApplicationReadyEvent.class)
    @Order(0)
    public void recover() {
        try {
            scanLibrary();
        } finally {
            recoveryFinished = true;
        }
    }

    public boolean isRecoveryFinished() {
        return recoveryFinished;
    }

    private void scanLibrary() {
        Path root = Path.of(library).toAbsolutePath().normalize();
        if (root.getParent() == null || root.equals(Path.of(System.getProperty("java.io.tmpdir")).toAbsolutePath().normalize())
                || root.equals(Path.of(System.getProperty("user.home")).toAbsolutePath().normalize())) {
            log.warn("Automatic recovery requires a dedicated library directory; broad root rejected");
            return;
        }
        if (!Files.isDirectory(root)) return;
        long started = System.nanoTime();
        int markers = 0;
        log.info("Checking library for interrupted imports");
        try (var files = Files.find(root, Integer.MAX_VALUE, (path, attributes) -> {
            if (!attributes.isRegularFile()) return false;
            String name = path.getFileName().toString();
            return name.startsWith(".import-") && name.endsWith(".bak.json");
        })) {
            var journals = files.toList();
            markers = journals.size();
            journals.forEach(this::recoverEntry);
        } catch (IOException | java.io.UncheckedIOException exception) {
            log.error("Import recovery scan failed", exception);
        } finally {
            log.info("Import recovery check finished: markers={} elapsedMs={}", markers,
                    TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
        }
    }

    private void recoverEntry(Path journal) {
        try {
            Entry entry = mapper.readValue(journal.toFile(), Entry.class);

            Path backup = Path.of(entry.backup()).toAbsolutePath().normalize();
            Path target = Path.of(entry.target()).toAbsolutePath().normalize();
            Path source = Path.of(entry.source()).toAbsolutePath().normalize();
            ImportPaths.upload(source, Path.of(uploads), Path.of(library));
            ImportPaths.libraryDirectory(target.getParent(), Path.of(uploads), Path.of(library));
            if (!marker(backup).equals(journal.toAbsolutePath().normalize())
                    || !backup.getParent().equals(target.getParent())
                    || Files.isSymbolicLink(target) || Files.isSymbolicLink(backup)
                    || Files.isSymbolicLink(source)) throw new IOException("Unsafe recovery paths");
            var book = books.findById(entry.bookId()).orElse(null);
            if (book != null && Float.compare(book.getVersion(), entry.version()) >= 0) {
                // Database commit completed before the crash. Keep the installed EPUB.
                if (!Files.isRegularFile(target)) throw new IOException("Committed EPUB is missing");
                Files.deleteIfExists(source);
            } else {
                Files.copy(backup, target, StandardCopyOption.REPLACE_EXISTING);
            }
            Files.deleteIfExists(backup);
            Files.delete(journal);
            log.info("Recovered interrupted import for {}", entry.bookId());
        } catch (Exception exception) { log.error("Recovery requires attention; files retained at {}", journal, exception); }
    }
}
