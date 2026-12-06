# Deadline Lens

Deadline Lens is an offline browser tool for triaging deadline misses in instrumented QNX 8.0 tasks. It reads `slog2info` captures and shows how much of each cycle elapsed before work started and how much elapsed during work. The optional [C probe](native/probe.c) writes the required `DL1` events through QNX's native `libslog2` API.

## Run the dashboard

1. Open `index.html` in a current browser on Windows. The dashboard runs locally without a server or packages.
2. Choose **Load demo** or import [the synthetic sample](samples/demo-slog2info.txt). Expect 48 cycles and 8 misses on an 8 ms budget. Cycle 9 spends most of its response time in work. Cycle 16 spends most of its response time waiting to start.
3. Select **Misses only** and inspect a cycle. **Export CSV** saves the selected run with the current filter applied.

For your own capture, open **Import capture** and choose a text file or paste `slog2info` output. The capture needs `DL1` events from the probe or from an application instrumented with the same payload. Captures with multiple process or buffer streams can be inspected one run at a time.

## Read the timings

- **Wake delay** is start minus scheduled release. **Execution** is the elapsed time from start to finish, including any waits during work. **Response time** is finish minus release and includes both intervals.
- **Budget** is deadline minus release. **Slack** is deadline minus finish. Negative slack marks a miss. Finishing exactly at the deadline is on time.
- A missed cycle is labeled **late start** if it starts at or after the deadline, **long work** if it starts earlier but work alone exceeds the budget, or **combined** if the two intervals together exceed it. These labels describe the recorded timing pattern.
- **P95 response** uses the nearest-rank method. A missing cycle number indicates a gap in the capture.

## Capture from QNX 8.0

The producer targets QNX OS 8.0 on x86-64 QEMU. Install QNX SDP 8.0 and the QEMU Quick Start Target Image (`com.qnx.qnx800.quickstart.qemu`) through QNX Software Center. [SDP installation](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.qnxsdp.quickstart/topic/install_host.html) · [QEMU image setup](https://qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/getting_started.html)

Initialize the installed SDK with its `qnxsdp-env.bat` in Windows Command Prompt or source `qnxsdp-env.sh` on Linux. Run this from the project directory to build with the SDP's `qcc` compiler and link `libslog2`.

```sh
make -C native
```

The [Makefile](native/Makefile) selects the `gcc_ntox86_64` target. To invoke the compiler directly, run `qcc -Vgcc_ntox86_64 -std=c11 -D_QNX_SOURCE -O2 -Wall -Wextra -o native/deadline-lens native/probe.c -lslog2`. [QNX qcc reference](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html)

Transfer `native/deadline-lens` to the QNX guest. From its directory on the guest, run the probe and immediately export the log.

```sh
chmod +x deadline-lens
./deadline-lens --demo
slog2info -f -b deadline-lens -e 42 > deadline-lens.log
```

Copy `deadline-lens.log` to the host and import it. The filter captures any retained probe runs. To export a single retained process, use `slog2info -f -l deadline-lens.PID`, substituting the probe's PID. The logging service must be running. It retains exited processes' buffers until they are reclaimed, so export promptly or stream with `slog2info -W -f -b deadline-lens -e 42` in a second terminal during the run. [slog2info](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slog2info.html) · [slogger2](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slogger2.html)

The probe schedules 48 cycles by default, with a 25 ms period and an 8 ms deadline. `--demo` injects delayed starts and longer simulated work. Each event emits absolute nanoseconds from `CLOCK_MONOTONIC` in this field order.

```text
DL1 cycle=1 release_ns=91000000000 start_ns=91000193000 finish_ns=91003244000 deadline_ns=91008000000
```

## Verify locally

From the project directory, run `node --test`. The tests cover the synthetic fixture, timing calculations, and QNX text log parsing. The native binary still needs a build and smoke test with a licensed QNX SDP 8.0 and target image.

See [DEVPOST.md](DEVPOST.md) for the category and demo outline. See [LICENSE](LICENSE) for the MIT license.
