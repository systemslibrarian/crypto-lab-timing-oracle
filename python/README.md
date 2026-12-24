# Timing Oracle Python kit

This kit plays the same game as the
[Challenge on the page](https://systemslibrarian.github.io/crypto-lab-timing-oracle/#challenge),
on your own computer. You need Python 3.10 or newer. There is nothing to install.

## Start here

1. Open `starters/mac_recovery.py` and read it. It already reads the public facts and sends two
   guesses.
2. Run it. It returns five zero bytes, so it wins no games yet.

   ```sh
   python3 run_game.py starters/mac_recovery.py
   ```

3. Change the program until it wins.
4. In your winning program, replace `time_vulnerable` with `time_constant`, and run it again.

On Windows, type `py` instead of `python3`.

## The exercise

A MAC is a check value for a message. Only someone who knows the secret key can compute it. Here the
service uses HMAC-SHA-256 with a secret key on one public message, and keeps only the first 5 bytes.
You do not know the key. You send guesses for the MAC, and the service compares each guess with the
MAC byte by byte.

| Call | What you get |
| --- | --- |
| `oracle.info()` | the public facts: the message, the limits and the time model. Free, up to 8 times. |
| `oracle.time_vulnerable(guesses, samples)` | times and answers of the comparison that stops at the first wrong byte |
| `oracle.time_constant(guesses, samples)` | times and answers of the comparison that always checks all 5 bytes |

`guesses` is a list of 1 to 256 guesses, each a `bytes` value with exactly 5 bytes. `samples` is a
whole number from 1 to 25. It says how often each guess is sent. The two `time_` methods return a
dictionary:

- `reply["times"][i]` is the list of times for `guesses[i]`, one time for each sample.
- `reply["accepted"][i]` is `True` when `guesses[i]` is the MAC, and `False` when it is not.

One time is 100 units for the request, plus 10 units for each byte check, plus noise: a random amount,
above or below zero. The noise is new for every request. It has a normal distribution with mean 0 and
standard deviation 10, so the noise of one request is about as large as one byte check.

One guess that is sent once is one request. You may send 33,000 requests per game to both comparisons
together, in at most 500 calls. So put many guesses into one call.

Your function `recover(oracle)` returns the MAC as 5 bytes, byte 0 first. You win when all 5 bytes are
right. Every game makes a new key, and so a new MAC.

An exception, a wrong request, too many requests or calls, or a wrong return type stops the run as an
error. It is never counted as a win.

`run_game.py` prints what happened in each game, then your success rate with a 95% interval.
Add `--trials 20` to play more games.

As on the page, your program runs in its own Python process and gets only the methods of the oracle.
The secret values stay in the other process. Your program may use 4 seconds for each game. An error, a
broken rule or more time than that ends the whole run, and the stopped game is not a win and not a loss.

## What is in the kit

- `starters/`: the program for you to finish.
- `solutions/`: one worked answer. Try it yourself first.
- `oracle.py`: the service, its two comparisons, the time model and the rules of the game.
- `run_game.py`: plays the games and counts the wins.
- `labkit/separate_process.py`: runs your program in its own process.
- `labkit/`: small helper functions. You do not need to read it.
- `tests/` and `fixtures/`: checks for the kit itself. Run them with
  `python3 -m unittest discover -s tests`.

All times come from a small model, in simulated time units. The kit does not measure your computer, a
real server or a real library, and a result here says nothing about them. In real programs, compare
secret values with `hmac.compare_digest`.
