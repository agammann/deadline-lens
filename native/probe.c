#define _POSIX_C_SOURCE 200809L

#include <errno.h>
#include <inttypes.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/slog2.h>
#include <time.h>

#define NS_PER_MS UINT64_C(1000000)
#define NS_PER_S UINT64_C(1000000000)

enum {
    PERIOD_MS = 25,
    DEADLINE_MS = 8,
    BASE_WORK_MS = 3,
    DEFAULT_CYCLES = 48,
    MAX_CYCLES = 500,
    CYCLE_EVENT_CODE = 42
};

static void print_usage(FILE *stream, const char *program)
{
    fprintf(stream, "Usage: %s [--demo] [--cycles 1-%d]\n", program, MAX_CYCLES);
    fprintf(stream, "Logs %d cycles by default, with a %d ms period and %d ms deadline.\n",
            DEFAULT_CYCLES, PERIOD_MS, DEADLINE_MS);
    fprintf(stream, "--demo adds delayed starts and longer simulated work.\n");
}

static int read_monotonic(uint64_t *ns)
{
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now) == -1) {
        return -1;
    }
    *ns = (uint64_t)now.tv_sec * NS_PER_S + (uint64_t)now.tv_nsec;
    return 0;
}

static int sleep_until(uint64_t ns)
{
    const struct timespec target = {
        .tv_sec = (time_t)(ns / NS_PER_S),
        .tv_nsec = (long)(ns % NS_PER_S)
    };
    int error;
    do {
        error = clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &target, NULL);
    } while (error == EINTR);
    if (error != 0) {
        errno = error;
        return -1;
    }
    return 0;
}

static int record_cycles(slog2_buffer_t log, unsigned count, bool demo)
{
    uint64_t release_ns;
    if (read_monotonic(&release_ns) == -1) {
        perror("clock_gettime");
        return -1;
    }

    for (unsigned cycle = 1; cycle <= count; ++cycle) {
        unsigned start_delay_ms = 0;
        unsigned work_ms = BASE_WORK_MS;
        if (demo) {
            switch (cycle % 24) {
            case 8:
                work_ms += 9;
                break;
            case 9:
                work_ms += 12;
                break;
            case 16:
                start_delay_ms = 10;
                break;
            case 17:
                start_delay_ms = 8;
                break;
            }
        }

        // Keep releases on a fixed grid, even when a cycle finishes late.
        release_ns += PERIOD_MS * NS_PER_MS;
        const uint64_t deadline_ns = release_ns + DEADLINE_MS * NS_PER_MS;
        if (sleep_until(release_ns + start_delay_ms * NS_PER_MS) == -1) {
            perror("clock_nanosleep (start)");
            return -1;
        }

        uint64_t start_ns;
        if (read_monotonic(&start_ns) == -1) {
            perror("clock_gettime (start)");
            return -1;
        }

        // A timed pause stands in for application work in this probe.
        if (sleep_until(start_ns + work_ms * NS_PER_MS) == -1) {
            perror("clock_nanosleep (work)");
            return -1;
        }

        uint64_t finish_ns;
        if (read_monotonic(&finish_ns) == -1) {
            perror("clock_gettime (finish)");
            return -1;
        }

        const uint8_t severity = finish_ns > deadline_ns ? SLOG2_WARNING : SLOG2_INFO;
        if (slog2f(log, CYCLE_EVENT_CODE, severity,
                   "DL1 cycle=%u release_ns=%" PRIu64 " start_ns=%" PRIu64
                   " finish_ns=%" PRIu64 " deadline_ns=%" PRIu64,
                   cycle, release_ns, start_ns, finish_ns, deadline_ns) == -1) {
            perror("slog2f");
            return -1;
        }
    }
    return 0;
}

int main(int argc, char **argv)
{
    unsigned count = DEFAULT_CYCLES;
    bool demo = false;
    for (int arg = 1; arg < argc; ++arg) {
        if (strcmp(argv[arg], "--help") == 0) {
            print_usage(stdout, argv[0]);
            return EXIT_SUCCESS;
        }
        if (strcmp(argv[arg], "--demo") == 0) {
            demo = true;
            continue;
        }
        if (strcmp(argv[arg], "--cycles") == 0 && arg + 1 < argc) {
            const char *value = argv[++arg];
            if (*value != '\0' && value[strspn(value, "0123456789")] == '\0') {
                const unsigned long parsed = strtoul(value, NULL, 10);
                if (parsed >= 1 && parsed <= MAX_CYCLES) {
                    count = (unsigned)parsed;
                    continue;
                }
            }
        }
        print_usage(stderr, argv[0]);
        return EXIT_FAILURE;
    }

    slog2_buffer_set_config_t config = {
        .num_buffers = 1,
        .buffer_set_name = "deadline-lens",
        .verbosity_level = SLOG2_INFO,
        .buffer_config = {{ .buffer_name = "cycles", .num_pages = 32 }},
        .max_retries = 8
    };
    slog2_buffer_t buffers[1];
    if (slog2_register(&config, buffers, SLOG2_LIMIT_RETRIES) == -1) {
        perror("slog2_register");
        return EXIT_FAILURE;
    }

    // slogger2 normally retains completed buffer sets for post-run capture.
    return record_cycles(buffers[0], count, demo) == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
