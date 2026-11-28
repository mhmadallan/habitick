import { fetchEncouragements } from "./api.js";
import { pickForDay } from "./daily-pick.js";

const encDate = document.getElementById("encDate");
const encText = document.getElementById("encText");
const encMeta = document.getElementById("encMeta");
const encError = document.getElementById("encError");

function formatToday(d) {
  const weekday = d.toLocaleDateString("en-US", { weekday: "long" });
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${weekday} ${dd}.${mm}.${d.getFullYear()}`;
}

function showError(message) {
  encText.textContent = "Keep going. You are doing great.";
  encMeta.textContent = "";
  encError.textContent = message;
  encError.classList.remove("hidden");
}

async function load() {
  const today = new Date();
  encDate.textContent = formatToday(today);

  try {
    const phrases = await fetchEncouragements();
    if (!phrases.length) {
      showError("No encouragement phrases found. Run supabase/encouragement_phrases.sql in the Supabase SQL Editor to add them.");
      return;
    }

    const { item, dayInCycle, cycleLength } = pickForDay(phrases, today);
    encText.textContent = item.text;
    encMeta.textContent = `Phrase ${dayInCycle} of ${cycleLength} · a new one tomorrow`;
  } catch (err) {
    console.error(err);
    showError("Encouragements aren't set up yet. Run supabase/encouragement_phrases.sql in the Supabase SQL Editor.");
  }
}

load();
