import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

/**
 * Looping background music player for /q-pi-theme-v2.mp3.
 * Attempts immediate autoplay and automatically starts on first user gesture
 * if the browser's autoplay policy blocks initial unmuted playback.
 */
export function BackgroundMusic() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = 0.28;

    let unlocked = false;
    const tryPlay = () => {
      if (!audioRef.current || muted) return;
      void audioRef.current
        .play()
        .then(() => {
          unlocked = true;
          setPlaying(true);
        })
        .catch(() => {
          setPlaying(false);
        });
    };

    tryPlay();

    const onGesture = () => {
      if (unlocked) return;
      tryPlay();
    };

    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [muted]);

  function toggleAudio() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing && !muted) {
      audio.pause();
      setMuted(true);
      setPlaying(false);
    } else {
      setMuted(false);
      audio.volume = 0.28;
      void audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    }
  }

  return (
    <>
      <audio ref={audioRef} src="/q-pi-theme-v2.mp3" loop preload="auto" playsInline />
      <button
        type="button"
        onClick={toggleAudio}
        aria-label={playing && !muted ? 'Mute background music' : 'Play background music'}
        title={playing && !muted ? 'Mute Q Pi Theme' : 'Play Q Pi Theme'}
        className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-full border border-white/[0.14] bg-[#141418]/90 px-3 py-1.5 text-[11px] font-mono text-[#D6DCF0] backdrop-blur-md transition hover:border-[#FFB05C]/50 hover:text-white"
      >
        {playing && !muted ? (
          <Volume2 className="h-3.5 w-3.5 text-[#FFB05C]" />
        ) : (
          <VolumeX className="h-3.5 w-3.5 text-white/50" />
        )}
        <span>{playing && !muted ? 'Q Pi Theme' : 'Sound Off'}</span>
      </button>
    </>
  );
}
