import { useCallback, useEffect, useState } from 'react';

// Read text aloud in Telugu when the phone has a Telugu voice (most Android phones do). Never read Telugu with an English voice.
export function useSpeaker(lang) {
  const [voice, setVoice] = useState(null);
  useEffect(() => {
    if (!window.speechSynthesis) return undefined;
    const pick = () => {
      const want = lang === 'te' ? 'te' : 'en';
      const vs = window.speechSynthesis.getVoices();
      setVoice(vs.find((v) => v.lang?.toLowerCase().startsWith(`${want}-in`)) || vs.find((v) => v.lang?.toLowerCase().startsWith(want)) || null);
    };
    pick();
    window.speechSynthesis.addEventListener?.('voiceschanged', pick);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', pick);
  }, [lang]);
  return useCallback((text) => {
    if (!voice || !text) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice; u.lang = voice.lang; u.rate = 0.9;
    window.speechSynthesis.speak(u);
  }, [voice]);
}
