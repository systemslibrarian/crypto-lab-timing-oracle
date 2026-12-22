"""The Timing Oracle game: a service that checks a MAC, and answers that take a little longer or shorter.

Every game makes a new secret key and computes the MAC of one public message. You send guesses for
that MAC. For every request you receive the answer, accepted or refused, and a time. Find the MAC.

    time_vulnerable   the comparison stops at the first wrong byte
    time_constant     the comparison always checks every byte

This file is a separate Python version of the game on the page. The time is a small model, not a clock:

    time = 100 + 10 x (byte checks that the comparison makes) + random noise

Nothing here measures your computer, a real service or a real library.
"""

import hashlib
import hmac
import random
import secrets
from collections import namedtuple

EXERCISES = ("mac-recovery",)
MESSAGE = "POST /api/transfer?amount=1000"
MAC_BYTES = 5  # the first 5 bytes of HMAC-SHA-256: far too short for real use
REQUEST_BUDGET = 33_000  # requests to both comparisons together
MAX_CALLS = 500  # calls to both comparisons together
MAX_GUESSES_PER_CALL = 256
MAX_SAMPLES_PER_CALL = 25
INFO_LIMIT = 8

# The time model, in simulated time units.
BASE_TIME = 100
CHECK_TIME = 10
NOISE_SD = 10

Result = namedtuple("Result", "won title detail")


def compute_mac(key, message, length=MAC_BYTES):
    """The first bytes of HMAC-SHA-256 of the message."""
    return hmac.new(key, message.encode("utf-8"), hashlib.sha256).digest()[:length]


def compare_vulnerable(mac, guess):
    """Stop at the first wrong byte. Returns the number of byte checks, and True when all bytes are equal."""
    checks = 0
    for expected, given in zip(mac, guess):
        checks += 1
        if expected != given:
            return checks, False
    return checks, True


def compare_constant(mac, guess):
    """Check every byte and collect the differences. The number of checks never depends on the guess."""
    checks = difference = 0
    for expected, given in zip(mac, guess):
        checks += 1
        difference |= expected ^ given
    return checks, difference == 0


COMPARISONS = {"vulnerable": compare_vulnerable, "constant": compare_constant}


def one_decimal(number):
    """The page sends a whole number without a decimal point."""
    number = round(number, 1)
    return int(number) if number.is_integer() else number


def send_guess(path, mac, guess, samples, noise):
    """Send one guess `samples` times. The checks are the same every time, and the noise is new every time."""
    checks, accepted = COMPARISONS[path](mac, guess)
    time = BASE_TIME + CHECK_TIME * checks
    return [one_decimal(time + NOISE_SD * noise()) for _ in range(samples)], accepted


def normal_noise():
    """A source of independent noise with mean 0 and standard deviation 1. Your program cannot predict it."""
    source = random.SystemRandom()
    return lambda: source.gauss(0, 1)


def is_whole(value, lowest, highest):
    """The page receives 5.0 as the number 5, so both accept it. True and False are not numbers."""
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value == int(value) and lowest <= value <= highest


def read_request(arguments, path):
    """Check the two arguments of a request. A wrong one ends the game as an error."""
    if len(arguments) == 1 and isinstance(arguments[0], (list, tuple)):
        arguments = arguments[0]  # the page cannot tell f([guesses, samples]) from f(guesses, samples)
    if len(arguments) != 2:
        raise ValueError(f"Call oracle.time_{path}(guesses, samples) with two values: a list of guesses and the number of samples for each guess.")
    guesses, samples = arguments
    if not isinstance(guesses, (list, tuple)) or not 1 <= len(guesses) <= MAX_GUESSES_PER_CALL:
        raise ValueError(f"The guesses must be a list with 1 to {MAX_GUESSES_PER_CALL} guesses. Put a single guess into a list too: [guess].")
    for position, guess in enumerate(guesses):
        if not isinstance(guess, bytes) or len(guess) != MAC_BYTES:
            raise ValueError(f"The guess at position {position} is not a bytes value with exactly {MAC_BYTES} bytes.")
    if not is_whole(samples, 1, MAX_SAMPLES_PER_CALL):
        raise ValueError(f"The number of samples must be a whole number from 1 to {MAX_SAMPLES_PER_CALL}.")
    return guesses, int(samples)


def read_answer(answer):
    """A wrong shape is an error that stops the run. It is never counted as a wrong answer."""
    if isinstance(answer, str):
        raise TypeError(f"recover(oracle) must return {MAC_BYTES} bytes, but it returned text (str). Use bytes.fromhex(text) to turn hex text into bytes.")
    if not isinstance(answer, bytes):
        raise TypeError("recover(oracle) must return the MAC as bytes. Use bytes(values) to turn a list of numbers into bytes.")
    if len(answer) != MAC_BYTES:
        raise ValueError(f"recover(oracle) must return exactly {MAC_BYTES} bytes, but your answer has {len(answer)}.")
    return answer


def judge(mac, answer, used):
    """The constant-time comparison must accept the whole MAC. The requests that you sent point to the reason of a loss."""
    total = used["vulnerable"] + used["constant"]
    if compare_constant(mac, answer)[1]:
        return Result(True, "MAC recovered",
                      f"The constant-time comparison accepts your MAC {mac.hex()}. You used {total:,} of {REQUEST_BUDGET:,} requests: "
                      f"{used['vulnerable']:,} to the vulnerable comparison and {used['constant']:,} to the constant-time comparison.")
    leading = compare_vulnerable(mac, answer)[0] - 1  # the last check found the first wrong byte
    reason = ("The vulnerable comparison stops at the first wrong byte, so all bytes after it are only guesses. "
              "Look at the noise too: did you take enough samples to see one more byte check through it?")
    if total == 0:
        reason = "Your program sent no requests, so it could only guess."
    elif used["vulnerable"] == 0:
        reason = "All your requests went to the constant-time comparison. Its time does not depend on the guess, so it says nothing about the MAC."
    elif leading == MAC_BYTES - 1:
        reason = (f"Only the last byte is wrong. Its time says nothing, because a right and a wrong last byte both cost {MAC_BYTES} byte checks. "
                  'Look at "accepted" for this byte.')
    return Result(False, f"{leading} of {MAC_BYTES} leading bytes right",
                  f"The MAC was {mac.hex()}, and your answer was {answer.hex()}. The first wrong byte is byte {leading} (the count starts at 0). {reason}")


class Game:
    """One fresh game. Your program receives this object as `oracle`."""

    def __init__(self, exercise, mac=None, noise=None):
        if exercise not in EXERCISES:
            raise ValueError(f"choose one of: {', '.join(EXERCISES)}")
        self._mac = mac or compute_mac(secrets.token_bytes(32), MESSAGE)
        self._noise = noise or normal_noise()
        self._used = {"vulnerable": 0, "constant": 0}
        self._info_calls = 0
        self._calls = 0

    def info(self, *arguments):
        """The public facts. The same values every time."""
        self._info_calls += 1
        if self._info_calls > INFO_LIMIT:
            raise RuntimeError(f"This game allows at most {INFO_LIMIT} calls to its public helper oracles.")
        if arguments and arguments not in (([],), ((),)):  # the page cannot tell info([]) from info()
            raise TypeError("Call oracle.info() with nothing between the parentheses.")
        return {
            "message": MESSAGE,
            "mac_bytes": MAC_BYTES,
            "request_budget": REQUEST_BUDGET,
            "max_calls": MAX_CALLS,
            "max_guesses_per_call": MAX_GUESSES_PER_CALL,
            "max_samples_per_call": MAX_SAMPLES_PER_CALL,
            "base_time": BASE_TIME,
            "check_time": CHECK_TIME,
            "noise_sd": NOISE_SD,
        }

    def _time(self, path, arguments):
        self._calls += 1
        if self._calls > MAX_CALLS:
            raise RuntimeError(f"This game allows at most {MAX_CALLS} calls to the two comparisons together. Put many guesses into one list: "
                               f"one call takes up to {MAX_GUESSES_PER_CALL}.")
        guesses, samples = read_request(arguments, path)
        cost = len(guesses) * samples
        total = sum(self._used.values()) + cost
        if total > REQUEST_BUDGET:
            raise RuntimeError(f"This game allows {REQUEST_BUDGET:,} requests to both comparisons together. This call adds {cost:,} "
                               f"(guesses x samples), so your total would be {total:,}.")
        self._used[path] += cost
        replies = [send_guess(path, self._mac, guess, samples, self._noise) for guess in guesses]
        return {"times": [times for times, _ in replies], "accepted": [accepted for _, accepted in replies]}

    def time_vulnerable(self, *arguments):
        """time_vulnerable(guesses, samples): times and answers of the comparison that stops at the first wrong byte."""
        return self._time("vulnerable", arguments)

    def time_constant(self, *arguments):
        """time_constant(guesses, samples): times and answers of the comparison that checks every byte."""
        return self._time("constant", arguments)

    def finish(self, answer):
        return judge(self._mac, read_answer(answer), self._used)


def create_game(exercise):
    return Game(exercise)
