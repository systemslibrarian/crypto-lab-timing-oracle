import "crypto-lab-hidden-bit/experiments/style.css";
import { mountStudentWorkspace, type StudentExercise, type StudentWorkspace } from "crypto-lab-hidden-bit/experiments";
import macSolution from "../python/solutions/mac_recovery.py?raw";
import macStarter from "../python/starters/mac_recovery.py?raw";
import {
  BASE_TIME,
  CHECK_TIME,
  createMacRecoveryChallenge,
  INFO_LIMIT,
  MAC_BYTES,
  MAX_CALLS,
  MAX_GUESSES_PER_CALL,
  MAX_SAMPLES_PER_CALL,
  NOISE_SD,
  REQUEST_BUDGET
} from "./challenge/mac-recovery";

/** The shared panel can also run JavaScript. This lab offers Python only, so this is never shown. */
const UNUSED_JAVASCRIPT = "async function attack() { return new Uint8Array(5); }";

const BUDGET = REQUEST_BUDGET.toLocaleString("en-US");

/** One line for each thing to know. styles/main.css keeps the line breaks. */
const API = [
  "Write def recover(oracle) -> bytes.",
  "reply = oracle.time_vulnerable(guesses, samples) sends guesses to the vulnerable comparison.",
  "reply = oracle.time_constant(guesses, samples) sends them to the constant-time comparison.",
  `guesses is a list of 1 to ${MAX_GUESSES_PER_CALL} guesses, each a bytes value of ${MAC_BYTES} bytes. samples says how often each guess is sent, from 1 to ${MAX_SAMPLES_PER_CALL}.`,
  'reply["times"][i] is the list of times for guesses[i]. reply["accepted"][i] is True when guesses[i] is the MAC.',
  "oracle.info() returns the public facts: the message, the limits and the time model."
].join("\n");

export const macRecovery: StudentExercise<Uint8Array> = {
  id: "timing-oracle-mac-recovery",
  label: `Recover a ${MAC_BYTES}-byte MAC from noisy times`,
  description:
    "The service checks your guesses for the MAC of one message. It tells you whether a guess is accepted, and how long this took. Every time contains noise: a random amount, above or below zero. The noise is about as large as the difference that you are looking for.",
  inputHint: `Return the MAC as bytes, exactly ${MAC_BYTES} of them. Byte 0 comes first.`,
  apiHint: API,
  metric: {
    kind: "recovery",
    explanation: `Success is the share of fresh games that you won. A game counts as won only when all ${MAC_BYTES} bytes are right. All times come from the time model of this lab, not from a clock. The result says nothing about a real server or a real library.`
  },
  card: {
    construction: `A MAC is a check value for a message. Only someone who knows the secret key can compute it. Here the service uses HMAC-SHA-256 with a secret key on one public message, and keeps only the first ${MAC_BYTES} bytes. It compares your guess with this MAC byte by byte. The vulnerable comparison stops at the first wrong byte. The constant-time comparison always checks all ${MAC_BYTES} bytes.`,
    game: `Every request sends one guess. You learn whether it was accepted, and how long this took. The time is ${BASE_TIME} units for the request, plus ${CHECK_TIME} units for each byte check, plus random noise. Return the ${MAC_BYTES} bytes of the MAC, byte 0 first.`,
    budget: `You may send ${BUDGET} requests per game to both comparisons together, in at most ${MAX_CALLS} calls. One guess that is sent once is one request. One call takes up to ${MAX_GUESSES_PER_CALL} guesses, so put many guesses into one call. It sends each of them 1 to ${MAX_SAMPLES_PER_CALL} times. This is the number of samples. Calling oracle.info() is free, up to ${INFO_LIMIT} times. You can return one MAC per game.`,
    predict:
      "Before you run anything, decide how many samples you will take for each guess, and how many of 10 games your program will win with them.",
    notes: [
      `The noise is new for every request. It has a normal distribution with mean 0 and standard deviation ${NOISE_SD}. So the noise of one request is about as large as one byte check.`,
      `There are about 1,100 billion possible MACs of ${MAC_BYTES} bytes, so you cannot try them all.`
    ],
    links: [
      {
        href: "https://doi.org/10.17487/RFC8439",
        label: "RFC 8439, section 4: why the comparison of a MAC must take constant time"
      },
      {
        href: "https://doi.org/10.17487/RFC2104",
        label: "RFC 2104: HMAC, with advice on short MACs in section 5"
      }
    ]
  },
  starter: UNUSED_JAVASCRIPT,
  python: { starter: macStarter, apiHint: API },
  worked: {
    source: UNUSED_JAVASCRIPT,
    pythonSource: macSolution,
    title: "Keep the slowest guesses and measure them again",
    prediction:
      "Every fresh game should be won. The calculation gives at most 1 lost game in 18,000. With the constant-time comparison, the same program wins about 1 game in 4 billion.",
    explanation:
      [
        "Take 256 guesses that differ only in the next unknown byte. For the wrong ones, the vulnerable comparison stops at this byte. For the right one, it goes on to at least one more byte check, which takes 10 units more. One sample cannot show this, because the noise is just as large. The average of n samples has less noise: 10 divided by the square root of n. With 24 samples that is about 2 units.",
        "The program takes 24 samples of all 256 guesses and keeps the slowest 64. It measures those again, keeps 16, and measures again to find the slowest one. So it spends no more requests on guesses that are clearly too fast. If every guess gets the same number of samples, at most 31 samples fit into the budget, and about 2 games in 100 are lost.",
        "The time of the last byte says nothing, because no byte check comes after it. There the program tries all 256 values and looks for the accepted one. Each further byte of the MAC adds about 8,000 requests to this attack, but it makes a full search 256 times longer.",
        "The constant-time comparison makes 5 byte checks for every guess. More samples then only show more clearly that all guesses take the same time."
      ].join("\n\n")
  },
  createGame: () => createMacRecoveryChallenge()
};

export function mountTimingOracleChallenge(panel: HTMLElement): StudentWorkspace {
  panel.classList.add("student-workspace");
  return mountStudentWorkspace(panel, {
    exercises: [macRecovery],
    kind: "Recover",
    level: "Advanced",
    heading: "Challenge",
    kicker: "STUDENT-WRITTEN PYTHON",
    goal: "Recover the MAC of a message from the time that the service needs to check your guesses, although every time contains noise.",
    intro:
      "Panel 2 shows that the time of a MAC check can depend on how many bytes at the start are right. It knows the MAC and only measures. Here you do not know the MAC, and you write the attack that finds it. You decide which guesses to send and how often to repeat them, and then you run the same program against the constant-time comparison. This game uses a time model with random noise and no clock, so it works the same way on every computer.",
    rules: `Every game makes a new secret key, and so a new MAC. You win a game when the lab’s constant-time comparison accepts the ${MAC_BYTES} bytes that you return. One wrong byte loses the game. An exception, a wrong request, more than ${BUDGET} requests or ${MAX_CALLS} calls, a wrong return type or a timeout stops the run as an error. It is never counted as a win.`,
    runtimeHint:
      "Every game starts your program again from the beginning, with a new MAC. Your Python runs inside this page, in a separate worker. A program that needs more than 4 seconds for one game is stopped, and the next run starts clean.",
    traceHint:
      "This shows the guesses that your program sent, the times that it received, and how many bytes at the start of your answer are right.",
    languages: ["python"],
    classroom: {
      title: "A classroom experiment",
      steps: [
        "Write down how many byte checks the vulnerable comparison makes for a guess with 0, 1, 2, 3, 4 and 5 right bytes at the start. Explain why the last byte needs a different method.",
        "Send one guess 25 times and print the times. How far apart are the smallest and the largest time? Compare this with the 10 units of one byte check.",
        "Write the attack with the same number of samples for every guess. Play 20 games with 9, with 16 and with 25 samples. The theory predicts that you win 10%, 55% and 91% of all games.",
        "In your winning program, replace time_vulnerable with time_constant. Predict the result before you run it.",
        "A full HMAC-SHA-256 value has 32 bytes. Estimate how many requests your program would need for it, and compare this with a full search."
      ],
      handIn: "Hand in your program, the exported results for both comparisons and your answers to the first and the last step."
    },
    defaultTrials: 10,
    maxTrials: 20,
    pythonKit: { href: "timing-oracle-python-kit.zip", label: "Download the Python kit" },
    exportFilename: "timing-oracle-challenge.json",
    onMount: (mounted) => {
      // The section and the box inside it carry the same name. A screen reader needs two different names.
      const printed = mounted.querySelector("#student-output");
      printed?.removeAttribute("aria-labelledby");
      printed?.setAttribute("aria-label", "Printed text");
      // One game can make hundreds of calls. Their list scrolls inside its own box (styles/main.css), so that the
      // solution and the kit below it stay near. The attributes make the box work with a keyboard.
      const calls = mounted.querySelector("#student-trace");
      calls?.setAttribute("tabindex", "0");
      calls?.setAttribute("role", "region");
      calls?.setAttribute("aria-label", "Calls in the last game");
    }
  });
}
