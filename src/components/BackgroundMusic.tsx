import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

/**
 * Looping background music player for /q-pi-theme-v2.mp3.
 * Attempts immediate autoplay, falls back to first user gesture,
 * and pauses automatically while the ending demo video is playing with audio.
 */
export function BackgroundMusic() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mutedRef = useRef(false);
  const videoActiveRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = 0.28;

    let unlocked = false;
    const tryPlay = () => {
      if (!audioRef.current || mutedRef.current || videoActiveRef.current) return;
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
      if (unlocked || mutedRef.current || videoActiveRef.current) return;
      tryPlay();
    };

    const onVideoAudio = (e: Event) => {
      const active = Boolean((e as CustomEvent<{ active?: boolean }>).detail?.active);
      videoActiveRef.current = active;
      const el = audioRef.current;
      if (!el) return;
      if (active) {
        el.pause();
        setPlaying(false);
      } else if (!mutedRef.current) {
        void el
          .play()
          .then(() => {
            unlocked = true;
            setPlaying(true);
          })
          .catch(() => {
            setPlaying(false);
          });
      }
    };

    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    window.addEventListener('cairn-video-audio', onVideoAudio);

    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
      window.removeEventListener('cairn-video-audio', onVideoAudio);
    };
  }, []);

  function toggleAudio() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing && !muted) {
      audio.pause();
      mutedRef.current = true;
      setMuted(true);
      setPlaying(false);
    } else {
      mutedRef.current = false;
      setMuted(false);
      if (videoActiveRef.current) return;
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
