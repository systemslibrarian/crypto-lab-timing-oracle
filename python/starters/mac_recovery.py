"""Recover the 5-byte MAC of a message from the time that a comparison takes."""


def recover(oracle) -> bytes:
    info = oracle.info()
    size = info["mac_bytes"]
    print("public facts:", info)

    # One call: a list of guesses, and how many times (samples) the service gets each guess.
    # Every guess is a bytes value with exactly 5 bytes.
    guesses = [bytes([0, 0, 0, 0, 0]), bytes([1, 0, 0, 0, 0])]
    reply = oracle.time_vulnerable(guesses, 3)
    for guess, times, accepted in zip(guesses, reply["times"], reply["accepted"]):
        print(guess.hex(), "times:", times, "accepted:", accepted)

    # TODO: find the MAC. Decide which guesses to send and how many samples you need for each.
    # For now this returns five zero bytes, so it does not win.
    return bytes(size)
