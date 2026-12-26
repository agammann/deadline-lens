# Deadline Lens

Deadline Lens is an offline browser tool for triaging deadline misses in instrumented QNX 8.0 tasks. It reads `slog2info` captures and shows how much of each cycle elapsed before work started and how much elapsed during work. The optional [C probe](native/probe.c) writes the required `DL1` events through QNX's native `libslog2` API.

The [44-second Windows demo](https://www.youtube.com/watch?v=hBDFp7wloaE) shows Deadline Lens importing the [native `slog2info` capture](samples/qnx-8-guest-slog2info.txt) from the probe's `--demo` run on QNX OS 8.0.0 in x86-64 QEMU. Eight of the 48 cycles missed an 8 ms deadline. The demo compares cycle 9, where execution exceeded the budget, with cycle 16, which started after the deadline, then exports the eight filtered misses to CSV.

## Run the dashboard

**[Open Deadline Lens in your browser](https://project-demos.alx21.chatgpt.site/deadline-lens/)**. Load the recorded QNX capture and select **Misses only** to see the eight late cycles.

![Deadline Lens shows 8 misses among 48 recorded cycles and separates wake delay from execution time.](docs/missed-cycles.jpg)

[Download the source ZIP](https://github.com/agammann/deadline-lens/archive/refs/heads/main.zip) and extract the whole folder so the scripts, styles and samples stay together. If you already have a checkout, use it directly.

1. Open `index.html` in a current browser on Windows. The dashboard runs locally without a server or packages.
2. Choose **Load demo** or import [the synthetic sample](samples/demo-slog2info.txt). Expect 48 cycles and 8 misses on an 8 ms budget. Cycle 9 spends most of its response time in work. Cycle 16 spends most of its response time waiting to start.
3. Select **Misses only** and inspect a cycle. **Export CSV** saves the selected run with the current filter applied.

For your own capture, open **Import capture** and choose a text file or paste `slog2info` output. The capture needs `DL1` events from the probe or from an application instrumented with the same payload. Captures with multiple process or buffer streams can be inspected one run at a time.

### Supported input formats

Use one record per line, with spaces or tabs between fields. The dashboard accepts either of these formats.

- A raw `DL1` payload in the field order shown [below](#capture-from-qnx-80).
- A `slog2info` line such as `1764950400.029 deadline-lens.104 cycles* 42` followed by the payload. The timestamp can also look like `Dec  5 12:00:00.029`. After the timestamp, use `set.PID`, the buffer name (optional trailing `*`), one or two numeric columns and an optional severity (`0`–`7` or a name such as `SLOG2_WARNING`).

If an unsupported prefix precedes `DL1 cycle=`, the dashboard skips that line and shows its line number in **Capture notes**. Valid records still contribute to the metrics and CSV. If no records load, the import dialog shows the first issue.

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
slog2info -f -b deadline_lens -e 42 > deadline-lens.log
```

Copy `deadline-lens.log` to the host and import it. On the tested QNX 8.0 image the `deadline-lens` executable's buffer set appears as `deadline_lens`. The filter captures retained probe runs, which the dashboard can select by process and run. Keep `slogger2` running and export promptly before the exited process's buffers are reclaimed. You can also stream new events with `slog2info -W -f -b deadline_lens -e 42` in a second terminal during the run. [slog2info](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slog2info.html) · [slogger2](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/slogger2.html)

The probe schedules 48 cycles by default, with a 25 ms period and an 8 ms deadline. `--demo` injects delayed starts and longer simulated work. Each event emits absolute nanoseconds from `CLOCK_MONOTONIC` in this field order.

```text
DL1 cycle=1 release_ns=91000000000 start_ns=91000193000 finish_ns=91003244000 deadline_ns=91008000000
```

## Verify locally

From the project directory, run `node --test`. The tests cover the synthetic fixture, timing calculations, and QNX text log parsing.

The probe was built with QNX SDP 8.0 and ran successfully in a QNX OS 8.0.0 x86-64 QEMU guest. In that `--demo` run, the command above exported 48 cycles. Deadline Lens found eight misses against the 8 ms deadline, split evenly between long execution and late starts. Import the [native `slog2info` capture](samples/qnx-8-guest-slog2info.txt) to inspect that run in the dashboard.

See [DEVPOST.md](DEVPOST.md) for the category and demo outline. See [LICENSE](LICENSE) for the MIT license.
