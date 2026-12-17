export function isTtsSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance === "function";
}

export function stopSpeaking() {
  if (isTtsSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakEnglish(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed || !isTtsSupported()) {
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(trimmed);
  utterance.lang = "en-US";
  utterance.rate = 0.92;
  const voices = window.speechSynthesis.getVoices?.() || [];
  const englishVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en-us"))
    || voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
  if (englishVoice) {
    utterance.voice = englishVoice;
  }
  window.speechSynthesis.speak(utterance);
  return true;
}
