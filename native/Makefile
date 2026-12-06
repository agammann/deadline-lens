QCC ?= qcc
TARGET ?= gcc_ntox86_64
CFLAGS ?= -O2 -Wall -Wextra

.PHONY: all clean
all: deadline-lens

deadline-lens: probe.c
	$(QCC) -V$(TARGET) -std=c11 -D_QNX_SOURCE $(CPPFLAGS) $(CFLAGS) $(LDFLAGS) -o $@ $< -lslog2

clean:
	$(RM) deadline-lens
