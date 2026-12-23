import "../styles/main.css";
import { trackExhibitStrip } from "./strip";
import { mountTimingOracleChallenge } from "./student-challenge";
import { initUi } from "./ui";

// Restore the original deep link after the 404.html SPA fallback redirect.
// The packed path is relative to the deploy base (e.g. "/crypto-lab-timing-oracle/"),
// so reconstruct against BASE_URL rather than the server root.
const redirectPath = new URLSearchParams(window.location.search).get("p");
if (redirectPath) {
	const base = import.meta.env.BASE_URL || "/";
	const clean = `${base.replace(/\/$/, "")}/${redirectPath.replace(/^\//, "")}`;
	window.history.replaceState(null, "", clean);
}

initUi();

const challenge = document.getElementById("challenge");
if (challenge) {
	mountTimingOracleChallenge(challenge);

	// Earlier Challenge links in the Crypto Lab catalog used these two names.
	const openOldLinks = (): void => {
		if (location.hash !== "#student-adversary" && location.hash !== "#attack-challenge") return;
		history.replaceState(null, "", `${location.pathname}${location.search}#challenge`);
		challenge.scrollIntoView({ block: "start" });
	};
	openOldLinks();
	window.addEventListener("hashchange", openOldLinks);
}

trackExhibitStrip();
