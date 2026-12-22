"""Recover the 5-byte MAC of a message from the time that a comparison takes."""

SAMPLES = 24  # requests for each guess in one pass
KEEP = (64, 16, 1)  # how many guesses stay after each pass


def recover(oracle) -> bytes:
    info = oracle.info()
    size = info["mac_bytes"]
    measure = oracle.time_vulnerable  # the other comparison is oracle.time_constant

    def guess(known, value):
        """The bytes that are known, one new byte, and zeros up to the full length."""
        return (known + bytes([value])).ljust(size, b"\0")

    known = b""
    while len(known) < size - 1:
        # A right byte lets the comparison go on to the next byte, so the right guess is the slowest.
        # One sample cannot show it, because the noise is as large as one byte check. A sum over many
        # samples can: the difference grows faster than the noise.
        total = [0] * 256
        values = list(range(256))
        for keep in KEEP:
            times = measure([guess(known, value) for value in values], SAMPLES)["times"]
            for value, samples in zip(values, times):
                total[value] += sum(samples)
            # Drop the fastest guesses and spend the next requests only on the slowest ones.
            values = sorted(values, key=lambda value: total[value], reverse=True)[:keep]
        known += bytes(values)

    # No byte check comes after the last byte, so its time says nothing. Here "accepted" shows the right value.
    last = [guess(known, value) for value in range(256)]
    accepted = measure(last, 1)["accepted"]
    return last[accepted.index(True)] if True in accepted else last[0]
