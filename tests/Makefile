ifeq ($(OS),Windows_NT)
    target := Windows
else
    target := Linux
endif

TS := $(sort $(wildcard *.ts) $(wildcard */*.ts))
TS := $(filter-out realworld/parseHtml.ts, $(TS)) # not passing yet

# multifile tests
TS := $(filter-out $(wildcard imports/*.ts), $(TS))
MULTIFILE_TS := $(wildcard imports/*/*.ts)
MULTIFILE_RES := $(MULTIFILE_TS:.ts=.res)

C = $(TS:.ts=.c)
ifeq ($(target), Windows)
    ELF = $(TS:.ts=.exe)
else
    ELF = $(TS:.ts=.elf)
endif
RES = $(TS:.ts=.res)
COVER = $(TS:%.ts=coverage/%)

.PHONY: all clean cover

%.c: %.ts
	node ../bin/ts2c $<

ifeq ($(target), Windows)
    %.exe: %.c
		gcc $< -ansi -pedantic -Wall -g -o $@
else
    %.elf: %.c
		gcc $< -ansi -pedantic -Wall -g -o $@
endif

ifeq ($(target), Windows)
EXE_EXT = exe
else
EXE_EXT = elf
endif

ifeq ($(VALGRIND),skip)
RUNNER = ./
else
RUNNER = valgrind --error-exitcode=99 --leak-check=yes --quiet ./
endif

%.res: %.$(EXE_EXT)
	@if [ -f "$*.stderr.expect" ]; then \
		printf '%s\n' '$(RUNNER)"$<" > "$@" 2> "$@.stderr"'; \
		$(RUNNER)"$<" > "$@" 2> "$@.stderr"; status=$$?; \
		if [ $$status -eq 0 ] || [ $$status -eq 99 ]; then echo "Unexpected test status $$status: $<" >&2; exit 1; fi; \
		printf '%s\n' 'diff --strip-trailing-cr "$@.expect" "$@"'; \
		diff --strip-trailing-cr "$@.expect" "$@" && \
		printf '%s\n' 'diff --strip-trailing-cr "$*.stderr.expect" "$@.stderr"' && \
		diff --strip-trailing-cr "$*.stderr.expect" "$@.stderr" && rm -f "$@.stderr"; \
	else \
		printf '%s\n' '$(RUNNER)"$<" > "$@"'; \
		$(RUNNER)"$<" > "$@" && \
		printf '%s\n' 'diff --strip-trailing-cr "$@.expect" "$@"' && \
		diff --strip-trailing-cr "$@.expect" "$@"; \
	fi

all: $(RES) $(ELF) $(C) $(MULTIFILE_RES)

$(MULTIFILE_RES): $(MULTIFILE_TS)
	$(MAKE) -C $(@D)

clean:
ifeq ($(target), Windows)
	del /s *.exe
	del /s *.res
	del /s *.c
else
	rm -f **/*.elf
	rm -f **/*.res
	rm -f **/*.c
endif