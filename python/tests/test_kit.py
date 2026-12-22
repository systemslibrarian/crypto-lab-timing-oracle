"""Checks for the take-home kit. Run from this folder's parent: python3 -m unittest discover -s tests"""

import json
import statistics
import subprocess
import sys
import unittest
from itertools import cycle
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.dont_write_bytecode = True

import oracle  # noqa: E402
import run_game  # noqa: E402

FIXTURE = json.loads((ROOT / "fixtures" / "mac-recovery.json").read_text(encoding="utf-8"))
MAC = bytes.fromhex(FIXTURE["mac"])
SOLUTION = ROOT / "solutions" / "mac_recovery.py"
STARTER = ROOT / "starters" / "mac_recovery.py"
EXERCISE = "mac-recovery"


def new_game(**options):
    return oracle.Game(EXERCISE, **{"mac": MAC, **options})


class ModelTests(unittest.TestCase):
    def test_published_hmac_values_and_the_openssl_mac_are_reproduced(self):
        for case in FIXTURE["rfc4231"]:
            expected = bytes.fromhex(case["mac"])
            self.assertEqual(oracle.compute_mac(bytes.fromhex(case["key"]), case["message"], len(expected)), expected)
        self.assertEqual(oracle.MESSAGE, FIXTURE["message"])
        key = bytes.fromhex(FIXTURE["key"])
        self.assertEqual(oracle.compute_mac(key, FIXTURE["message"]), MAC)
        self.assertEqual(oracle.compute_mac(key, FIXTURE["message"], 32).hex(), FIXTURE["full_mac"])

    def test_the_separately_computed_checks_times_and_answers_are_reproduced(self):
        guesses = [bytes.fromhex(row["guess"]) for row in FIXTURE["guesses"]]
        for path in ("vulnerable", "constant"):
            for guess, row in zip(guesses, FIXTURE["guesses"]):
                self.assertEqual(oracle.COMPARISONS[path](MAC, guess), (row[f"{path}_checks"], row["accepted"]), row["name"])
            draws = cycle(FIXTURE["noise"])
            reply = getattr(new_game(noise=lambda: next(draws)), f"time_{path}")(guesses, len(FIXTURE["noise"]))
            self.assertEqual(reply["times"], [row[f"{path}_times"] for row in FIXTURE["guesses"]])
            self.assertEqual(reply["accepted"], [row["accepted"] for row in FIXTURE["guesses"]])
        self.assertEqual(repr(oracle.one_decimal(110.04)), "110")  # as the page sends it

    def test_every_request_gets_new_noise_of_the_stated_size(self):
        times = [time for _ in range(3) for samples in new_game().time_constant([MAC] * 256, 25)["times"] for time in samples]
        # 19,200 times around 150 with a deviation of 10. Each bound is more than five standard errors wide.
        self.assertLess(abs(statistics.fmean(times) - 150), 0.4)
        self.assertLess(abs(statistics.pstdev(times) - 10), 0.3)
        self.assertLess(abs(sum(abs(time - 150) > 20 for time in times) / len(times) - 0.0455), 0.012)
        self.assertGreater(len(set(times[:50])), 25)


class GameTests(unittest.TestCase):
    def test_info_gives_the_public_facts_and_nothing_else(self):
        self.assertEqual(new_game().info(), {
            "message": "POST /api/transfer?amount=1000", "mac_bytes": 5, "request_budget": 33_000, "max_calls": 500, "max_guesses_per_call": 256,
            "max_samples_per_call": 25, "base_time": 100, "check_time": 10, "noise_sd": 10,
        })

    def test_every_game_has_a_new_mac(self):
        with mock.patch.object(oracle.secrets, "token_bytes", wraps=oracle.secrets.token_bytes) as new_key:
            details = {oracle.create_game(EXERCISE).finish(bytes(5)).detail for _ in range(12)}
        # A short key could be found by trying every key.
        self.assertEqual(new_key.call_args_list, [mock.call(32)] * 12)
        self.assertEqual(len(details), 12)
        macs = [bytes.fromhex(detail.removeprefix("The MAC was ")[:10]) for detail in details]
        self.assertTrue(all(len(set(column)) > 1 for column in zip(*macs)))

    def test_all_five_bytes_must_be_right(self):
        self.assertEqual(new_game().finish(MAC)[:2], (True, "MAC recovered"))
        for position in range(5):
            wrong = bytes(byte ^ (index == position) for index, byte in enumerate(MAC))
            self.assertEqual(new_game().finish(wrong)[:2], (False, f"{position} of 5 leading bytes right"))

    def test_the_result_explains_a_win_and_every_kind_of_loss(self):
        def detail(answer, vulnerable, constant):
            return oracle.judge(MAC, bytes.fromhex(answer), {"vulnerable": vulnerable, "constant": constant}).detail

        self.assertEqual(detail(FIXTURE["mac"], 32_512, 256),
                         "The constant-time comparison accepts your MAC 16ae59f551. You used 32,768 of 33,000 requests: "
                         "32,512 to the vulnerable comparison and 256 to the constant-time comparison.")
        self.assertRegex(detail("16ae000000", 500, 1), r"^The MAC was 16ae59f551, and your answer was 16ae000000\. The first wrong byte is byte 2 "
                                                       r"\(the count starts at 0\)\. .*did you take enough samples")
        self.assertIn("sent no requests", detail("0000000000", 0, 0))
        self.assertIn("went to the constant-time comparison", detail("0000000000", 0, 1))
        self.assertIn('both cost 5 byte checks. Look at "accepted"', detail("16ae59f500", 1, 0))
        self.assertIn("went to the constant-time comparison", detail("16ae59f500", 0, 1))

    def test_wrong_requests_stop_the_game(self):
        ok = [MAC]
        rows = [(arguments, "two values") for arguments in ((), (None,), (ok,), (ok, 1, 1))]
        rows += [((guesses, 1), "list with 1 to 256 guesses") for guesses in (MAC, MAC.hex(), None, [], ok * 257)]
        rows += [(([MAC, guess], 1), "guess at position 1 is not a bytes value with exactly 5 bytes") for guess in (MAC.hex(), list(MAC), MAC[1:], bytes(6), 7)]
        rows += [((ok, samples), "whole number from 1 to 25") for samples in (0, -1, 26, 1.5, "1", True, None)]
        for arguments, says in rows:
            for path in ("vulnerable", "constant"):
                with self.assertRaisesRegex(ValueError, says):
                    getattr(new_game(), f"time_{path}")(*arguments)
        with self.assertRaisesRegex(TypeError, "nothing between the parentheses"):
            new_game().info(1)
        # The page receives these as ordinary requests, so the kit accepts them too.
        self.assertEqual(len(new_game().time_vulnerable([ok, 2])["times"][0]), 2)
        self.assertEqual(len(new_game().time_vulnerable((MAC,) * 256, 25.0)["times"][255]), 25)

    def test_answers_that_are_not_five_bytes_stop_the_game(self):
        with self.assertRaisesRegex(TypeError, r"returned text.*bytes\.fromhex"):
            new_game().finish(FIXTURE["mac"])
        for wrong in (None, 7, list(MAC), {"mac": MAC}):
            with self.assertRaisesRegex(TypeError, "must return the MAC as bytes"):
                new_game().finish(wrong)
        for length in (0, 4, 6, 32):
            with self.assertRaisesRegex(ValueError, f"exactly 5 bytes, but your answer has {length}"):
                new_game().finish(bytes(length))

    def test_the_budget_covers_both_comparisons_and_info_is_free_eight_times(self):
        for path in ("vulnerable", "constant"):
            game = new_game(noise=lambda: 0)
            for _ in range(oracle.INFO_LIMIT):
                game.info()
            for call in range(5):
                getattr(game, ("time_vulnerable", "time_constant")[call % 2])([MAC] * 240, 25)
            game.time_constant([MAC] * 120, 25)
            self.assertTrue(game.finish(MAC).won)
            self.assertTrue(new_game().finish(MAC).won)
            with self.assertRaisesRegex(RuntimeError, "allows 33,000 requests to both.*This call adds 1 .*would be 33,001"):
                getattr(game, f"time_{path}")([MAC], 1)
            with self.assertRaisesRegex(RuntimeError, "at most 8 calls"):
                game.info()
        # A call counts with all its guesses and samples, before any of them is sent.
        large = new_game(noise=lambda: 0)
        for _ in range(5):
            large.time_vulnerable([MAC] * 240, 25)
        with self.assertRaisesRegex(RuntimeError, "This call adds 3,120 .*would be 33,120"):
            large.time_vulnerable([MAC] * 240, 13)

    def test_a_game_allows_500_calls_to_both_comparisons_together(self):
        for path in ("vulnerable", "constant"):
            game = new_game()
            for call in range(500):
                getattr(game, ("time_vulnerable", "time_constant")[call % 2])([MAC], 1)
            self.assertTrue(game.finish(MAC).won)
            with self.assertRaisesRegex(RuntimeError, "at most 500 calls to the two comparisons.*takes up to 256"):
                getattr(game, f"time_{path}")([MAC], 1)


class ProgramTests(unittest.TestCase):
    def test_the_solution_wins_and_loses_against_the_constant_time_comparison(self):
        source = SOLUTION.read_text(encoding="utf-8")
        control = source.replace("measure = oracle.time_vulnerable", "measure = oracle.time_constant")
        self.assertNotEqual(control, source)
        start = run_game.load_program(SOLUTION)
        for _ in range(3):
            result = run_game.play(start(), EXERCISE)
            self.assertTrue(result.won, result.detail)
        self.assertIn("32,512 of 33,000 requests", result.detail)

        namespace = {}
        exec(control, namespace)
        for _ in range(2):
            result = run_game.play(namespace["recover"], EXERCISE)
            self.assertFalse(result.won)
            self.assertIn("All your requests went to the constant-time comparison", result.detail)

    def test_one_sample_for_each_guess_is_not_enough(self):
        source = SOLUTION.read_text(encoding="utf-8").replace("SAMPLES = 24", "SAMPLES = 1").replace("KEEP = (64, 16, 1)", "KEEP = (1,)")
        namespace = {}
        exec(source, namespace)
        # By numeric integration, about 1 game in 277,000 is won.
        self.assertEqual([run_game.play(namespace["recover"], EXERCISE).won for _ in range(5)], [False] * 5)

    def test_the_program_sees_only_the_public_methods(self):
        game, errors = run_game.open_oracle(new_game())
        self.assertEqual(repr(game), "<oracle: info, time_constant, time_vulnerable>")
        self.assertEqual(errors, [])

    def test_the_command_line_picks_the_exercise_and_counts(self):
        for path, line in ((SOLUTION, "mac-recovery: 1/1 wins"), (STARTER, "mac-recovery: 0/1 wins")):
            command = [sys.executable, "-B", str(ROOT / "run_game.py"), str(path), "--trials", "1"]
            done = subprocess.run(command, capture_output=True, text=True, check=True)
            self.assertIn(line, done.stdout)


if __name__ == "__main__":
    unittest.main()
