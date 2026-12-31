import { Platform } from 'react-native';
import { UI_MESSAGES } from '../constants/uiMessages';

export interface RecordedAudioResult {
  uri: string;
  durationSec: number;
  mimeType: string;
  isTemporaryPath?: boolean;
}

export interface ActiveRecordingSession {
  stop: () => Promise<RecordedAudioResult>;
  cancel: () => void;
}

export interface AudioPlaybackCallbacks {
  onDuration?: (durationSec: number) => void;
  onProgress?: (currentSec: number, durationSec: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export interface AudioPlaybackController {
  play: () => Promise<boolean>;
  pause: () => Promise<void>;
  seekTo: (seconds: number) => Promise<void>;
  setRate: (rate: number) => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  dispose: () => void;
}

export function isValidPlayableAudioUri(uri?: string | null): boolean {
  if (!uri || typeof uri !== 'string') return false;
  return (
    uri.startsWith('data:audio/') ||
    uri.startsWith('blob:') ||
    uri.startsWith('file://') ||
    uri.startsWith('content://') ||
    uri.startsWith('http://') ||
    uri.startsWith('https://')
  );
}

export function classifyMicrophoneError(err: unknown): string {
  const e = err as { name?: string; message?: string } | null;
  const name = (e?.name || '').toLowerCase();
  const message = (e?.message || '').toLowerCase();

  if (
    name === 'notallowederror' ||
    name === 'permissiondeniederror' ||
    name === 'securityerror' ||
    message.includes('permission') ||
    message.includes('denied') ||
    message.includes('not allowed')
  ) {
    return UI_MESSAGES.AUDIO_PERMISSION_DENIED;
  }

  if (
    name === 'notfounderror' ||
    name === 'devicesnotfounderror' ||
    message.includes('requested device not found')
  ) {
    return UI_MESSAGES.AUDIO_NO_MICROPHONE;
  }

  if (e?.message && Object.values(UI_MESSAGES).includes(e.message as any)) {
    return e.message;
  }

  return UI_MESSAGES.AUDIO_RECORD_START_FAILED;
}

function stopStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // ignore individual track stop failure
      }
    });
  } catch {
    // ignore
  }
}

function pickSupportedAudioMimeType(MR: any): string | undefined {
  if (typeof MR?.isTypeSupported !== 'function') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((type) => {
    try {
      return MR.isTypeSupported(type);
    } catch {
      return false;
    }
  });
}

function blobToDurableAudioDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') {
      reject(new Error(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string' && result.startsWith('data:audio/')) {
        resolve(result);
      } else {
        reject(new Error(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED));
      }
    };
    reader.onerror = () => {
      reject(new Error(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED));
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * 실제 마이크 스트림과 MediaRecorder만 사용하여 음성을 녹음합니다.
 * 권한 거부·장치 미지원·빈 오디오·종료 실패 시 합성 WAV를 생성하지 않고 명시적으로 오류를 반환합니다.
 */
export async function startRealWebAudioRecording(
  signal?: AbortSignal
): Promise<ActiveRecordingSession> {
  const g: any = typeof globalThis !== 'undefined' ? globalThis : window;
  const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  const MR = g?.MediaRecorder;

  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function' || typeof MR === 'undefined') {
    throw new Error(UI_MESSAGES.AUDIO_UNSUPPORTED_ENV);
  }

  if (signal?.aborted) {
    throw new Error('녹음이 취소되었습니다.');
  }

  let stream: MediaStream;
  try {
    stream = await mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    throw new Error(classifyMicrophoneError(err));
  }

  if (signal?.aborted) {
    stopStreamTracks(stream);
    throw new Error('녹음이 취소되었습니다.');
  }

  const preferredMime = pickSupportedAudioMimeType(MR);
  let recorder: any;
  try {
    recorder = preferredMime ? new MR(stream, { mimeType: preferredMime }) : new MR(stream);
  } catch {
    try {
      recorder = new MR(stream);
    } catch (err) {
      stopStreamTracks(stream);
      throw new Error(classifyMicrophoneError(err));
    }
  }

  const chunks: Blob[] = [];
  const startedAt = Date.now();
  let cancelled = false;
  let stopPromise: Promise<RecordedAudioResult> | null = null;
  let recorderError: Error | null = null;

  recorder.ondataavailable = (e: any) => {
    if (!cancelled && e?.data && e.data.size > 0) {
      chunks.push(e.data);
    }
  };

  recorder.onerror = () => {
    recorderError = new Error(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED);
    stopStreamTracks(stream);
  };

  try {
    recorder.start(250);
  } catch (err) {
    stopStreamTracks(stream);
    throw new Error(classifyMicrophoneError(err));
  }

  const cancel = () => {
    cancelled = true;
    try {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state && recorder.state !== 'inactive') {
        recorder.stop();
      }
    } catch {
      // ignore
    }
    chunks.length = 0;
    stopStreamTracks(stream);
  };

  const stop = (): Promise<RecordedAudioResult> => {
    if (stopPromise) return stopPromise;
    stopPromise = new Promise<RecordedAudioResult>((resolve, reject) => {
      if (cancelled) {
        stopStreamTracks(stream);
        reject(new Error('녹음이 취소되었습니다.'));
        return;
      }
      if (recorderError) {
        stopStreamTracks(stream);
        reject(recorderError);
        return;
      }

      const finish = async () => {
        stopStreamTracks(stream);
        if (cancelled) {
          reject(new Error('녹음이 취소되었습니다.'));
          return;
        }
        if (recorderError) {
          reject(recorderError);
          return;
        }
        const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        chunks.length = 0;
        if (!blob || blob.size === 0) {
          reject(new Error(UI_MESSAGES.AUDIO_RECORD_EMPTY));
          return;
        }
        try {
          const dataUrl = await blobToDurableAudioDataUrl(blob);
          const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
          resolve({ uri: dataUrl, durationSec, mimeType });
        } catch (err) {
          reject(err instanceof Error ? err : new Error(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED));
        }
      };

      if (!recorder.state || recorder.state === 'inactive') {
        void finish();
        return;
      }

      recorder.onstop = () => {
        void finish();
      };

      try {
        recorder.stop();
      } catch {
        stopStreamTracks(stream);
        reject(new Error(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED));
      }
    });
    return stopPromise;
  };

  return { stop, cancel };
}

/**
 * Android / iOS 네이티브 환경에서 expo-av를 사용하여 실제 마이크 권한 요청·녹음·영구 파일 저장을 수행합니다.
 */
export async function startNativeAudioRecording(
  signal?: AbortSignal
): Promise<ActiveRecordingSession> {
  let AudioMod: any = null;
  let FileSystemMod: any = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const expoAv = require('expo-av');
    AudioMod = expoAv?.Audio || expoAv?.default?.Audio;
  } catch {
    throw new Error(UI_MESSAGES.AUDIO_UNSUPPORTED_ENV);
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    FileSystemMod = require('expo-file-system/legacy');
  } catch {
    FileSystemMod = null;
  }

  if (
    !AudioMod ||
    typeof AudioMod.requestPermissionsAsync !== 'function' ||
    !AudioMod.Recording
  ) {
    throw new Error(UI_MESSAGES.AUDIO_UNSUPPORTED_ENV);
  }

  if (signal?.aborted) {
    throw new Error('녹음이 취소되었습니다.');
  }

  let permResult: { granted?: boolean; status?: string } | null = null;
  try {
    permResult = await AudioMod.requestPermissionsAsync();
  } catch (err) {
    throw new Error(classifyMicrophoneError(err));
  }

  if (!permResult?.granted && permResult?.status !== 'granted') {
    throw new Error(UI_MESSAGES.AUDIO_PERMISSION_DENIED);
  }

  if (signal?.aborted) {
    throw new Error('녹음이 취소되었습니다.');
  }

  try {
    if (typeof AudioMod.setAudioModeAsync === 'function') {
      await AudioMod.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
        shouldDuckAndroid: true,
        playThroughEarpieceAndroid: false,
      });
    }
  } catch {
    // ignore audio mode non-fatal warning on specific devices
  }

  let recording: any = null;
  try {
    const preset =
      AudioMod.RecordingOptionsPresets?.HIGH_QUALITY || {
        android: {
          extension: '.m4a',
          outputFormat: 2,
          audioEncoder: 3,
          sampleRate: 44100,
          numberOfChannels: 1,
          bitRate: 128000,
        },
        ios: {
          extension: '.m4a',
          audioQuality: 96,
          sampleRate: 44100,
          numberOfChannels: 1,
          bitRate: 128000,
          linearPCMBitDepth: 16,
          linearPCMIsBigEndian: false,
          linearPCMIsFloat: false,
        },
        web: {},
      };
    if (typeof AudioMod.Recording.createAsync === 'function') {
      const created = await AudioMod.Recording.createAsync(preset);
      recording = created?.recording;
    } else {
      const inst = new AudioMod.Recording();
      await inst.prepareToRecordAsync(preset);
      await inst.startAsync();
      recording = inst;
    }
  } catch (err) {
    throw new Error(classifyMicrophoneError(err));
  }

  if (!recording) {
    throw new Error(UI_MESSAGES.AUDIO_RECORD_START_FAILED);
  }

  if (signal?.aborted) {
    try {
      await recording.stopAndUnloadAsync();
    } catch {
      // ignore
    }
    throw new Error('녹음이 취소되었습니다.');
  }

  const startedAt = Date.now();
  let cancelled = false;
  let stopPromise: Promise<RecordedAudioResult> | null = null;

  const resetPlaybackAudioMode = async () => {
    try {
      if (typeof AudioMod.setAudioModeAsync === 'function') {
        await AudioMod.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          playThroughEarpieceAndroid: false,
        });
      }
    } catch {
      // ignore
    }
  };

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    void (async () => {
      try {
        await recording.stopAndUnloadAsync();
      } catch {
        // ignore
      }
      await resetPlaybackAudioMode();
      try {
        const tempUri = typeof recording.getURI === 'function' ? recording.getURI() : null;
        if (tempUri && FileSystemMod?.deleteAsync) {
          await FileSystemMod.deleteAsync(tempUri, { idempotent: true });
        }
      } catch {
        // ignore
      }
    })();
  };

  const stop = (): Promise<RecordedAudioResult> => {
    if (stopPromise) return stopPromise;
    stopPromise = (async () => {
      if (cancelled) {
        throw new Error('녹음이 취소되었습니다.');
      }
      let durationMillis = 0;
      try {
        if (typeof recording.getStatusAsync === 'function') {
          const stBefore = await recording.getStatusAsync();
          if (typeof stBefore?.durationMillis === 'number') {
            durationMillis = stBefore.durationMillis;
          }
        }
      } catch {
        // ignore
      }

      try {
        const unloadStatus = await recording.stopAndUnloadAsync();
        if (!durationMillis && typeof unloadStatus?.durationMillis === 'number') {
          durationMillis = unloadStatus.durationMillis;
        }
      } catch {
        await resetPlaybackAudioMode();
        throw new Error(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED);
      }

      await resetPlaybackAudioMode();

      if (cancelled) {
        throw new Error('녹음이 취소되었습니다.');
      }

      const rawUri: string | null =
        typeof recording.getURI === 'function' ? recording.getURI() : null;
      if (!rawUri || !isValidPlayableAudioUri(rawUri)) {
        throw new Error(UI_MESSAGES.AUDIO_RECORD_EMPTY);
      }

      let finalUri = rawUri;
      let isTemporaryPath = false;
      if (
        FileSystemMod?.documentDirectory &&
        typeof FileSystemMod.copyAsync === 'function' &&
        rawUri.startsWith('file://') &&
        !rawUri.startsWith(FileSystemMod.documentDirectory)
      ) {
        const extMatch = rawUri.match(/\.[a-zA-Z0-9]+$/);
        const ext = extMatch ? extMatch[0] : '.m4a';
        const destUri = `${FileSystemMod.documentDirectory}voice_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 7)}${ext}`;
        try {
          await FileSystemMod.copyAsync({ from: rawUri, to: destUri });
          finalUri = destUri;
          if (typeof FileSystemMod.deleteAsync === 'function') {
            await FileSystemMod.deleteAsync(rawUri, { idempotent: true }).catch(() => {});
          }
        } catch {
          finalUri = rawUri;
          isTemporaryPath = true;
        }
      }

      const durationSec = Math.max(
        1,
        Math.round((durationMillis || Date.now() - startedAt) / 1000)
      );
      return {
        uri: finalUri,
        durationSec,
        mimeType: 'audio/mp4',
        ...(isTemporaryPath ? { isTemporaryPath: true } : {}),
      };
    })();
    return stopPromise;
  };

  return { stop, cancel };
}

/**
 * 플랫폼(Web / Android / iOS)에 맞는 실제 오디오 녹음 세션을 시작합니다.
 */
export async function startAudioRecording(
  signal?: AbortSignal
): Promise<ActiveRecordingSession> {
  if (Platform.OS === 'web') {
    return startRealWebAudioRecording(signal);
  }
  return startNativeAudioRecording(signal);
}

async function resolveNativePlayableUri(uri: string): Promise<{ uri: string; tempFile?: string }> {
  if (!uri.startsWith('data:audio/')) {
    return { uri };
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const FileSystemMod = require('expo-file-system/legacy');
    const cacheDir = FileSystemMod?.cacheDirectory || FileSystemMod?.documentDirectory;
    if (!cacheDir || typeof FileSystemMod?.writeAsStringAsync !== 'function') {
      return { uri };
    }
    const commaIdx = uri.indexOf(',');
    if (commaIdx < 0) return { uri };
    const header = uri.slice(0, commaIdx).toLowerCase();
    const b64 = uri.slice(commaIdx + 1);
    const ext = header.includes('webm')
      ? '.webm'
      : header.includes('ogg')
      ? '.ogg'
      : header.includes('wav')
      ? '.wav'
      : header.includes('mpeg') || header.includes('mp3')
      ? '.mp3'
      : '.m4a';
    const tempFile = `${cacheDir}audio_play_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 7)}${ext}`;
    await FileSystemMod.writeAsStringAsync(tempFile, b64, {
      encoding: FileSystemMod.EncodingType?.Base64 || 'base64',
    });
    return { uri: tempFile, tempFile };
  } catch {
    return { uri };
  }
}

/**
 * 웹(HTMLAudioElement)과 Android/iOS(expo-av Audio.Sound) 공용 오디오 재생 컨트롤러
 */
export function createCrossPlatformAudioPlayer(
  uri: string,
  options: {
    initialRate?: number;
    initialMuted?: boolean;
    fallbackDurationSec?: number;
  } & AudioPlaybackCallbacks = {}
): AudioPlaybackController {
  let disposed = false;
  let rate = options.initialRate || 1.0;
  let muted = Boolean(options.initialMuted);
  let fallbackDuration = Math.max(1, options.fallbackDurationSec || 1);

  if (!isValidPlayableAudioUri(uri)) {
    return {
      play: async () => {
        options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
        return false;
      },
      pause: async () => {},
      seekTo: async () => {},
      setRate: async () => {},
      setMuted: async () => {},
      dispose: () => {},
    };
  }

  if (Platform.OS === 'web') {
    let htmlAudio: HTMLAudioElement | null = null;
    try {
      if (typeof Audio !== 'undefined') {
        const a = new Audio(uri);
        a.playbackRate = rate;
        a.muted = muted;
        a.onloadedmetadata = () => {
          if (disposed) return;
          if (a.duration && !isNaN(a.duration) && isFinite(a.duration)) {
            fallbackDuration = Math.max(1, a.duration);
            options.onDuration?.(fallbackDuration);
          }
        };
        a.ontimeupdate = () => {
          if (disposed) return;
          const total =
            a.duration && !isNaN(a.duration) && isFinite(a.duration)
              ? a.duration
              : fallbackDuration;
          options.onProgress?.(a.currentTime || 0, Math.max(0.1, total));
        };
        a.onended = () => {
          if (disposed) return;
          options.onEnded?.();
        };
        a.onerror = () => {
          if (disposed) return;
          options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
        };
        htmlAudio = a;
      }
    } catch {
      htmlAudio = null;
    }

    return {
      play: async () => {
        if (disposed || !htmlAudio) {
          options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
          return false;
        }
        try {
          htmlAudio.playbackRate = rate;
          htmlAudio.muted = muted;
          await htmlAudio.play();
          return true;
        } catch {
          options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
          return false;
        }
      },
      pause: async () => {
        if (!htmlAudio) return;
        try {
          htmlAudio.pause();
        } catch {
          // ignore
        }
      },
      seekTo: async (seconds: number) => {
        if (!htmlAudio) return;
        try {
          htmlAudio.currentTime = Math.max(0, seconds);
        } catch {
          // ignore
        }
      },
      setRate: async (nextRate: number) => {
        rate = nextRate;
        if (htmlAudio) {
          try {
            htmlAudio.playbackRate = nextRate;
          } catch {
            // ignore
          }
        }
      },
      setMuted: async (nextMuted: boolean) => {
        muted = nextMuted;
        if (htmlAudio) {
          htmlAudio.muted = nextMuted;
        }
      },
      dispose: () => {
        disposed = true;
        if (htmlAudio) {
          try {
            htmlAudio.pause();
            htmlAudio.src = '';
          } catch {
            // ignore
          }
          htmlAudio = null;
        }
      },
    };
  }

  // Native (Android / iOS) via expo-av Audio.Sound
  let soundObj: any = null;
  let loadPromise: Promise<any | null> | null = null;
  let tempCacheFile: string | undefined;

  const cleanupTempCacheFile = async () => {
    const fileToDelete = tempCacheFile;
    tempCacheFile = undefined;
    if (!fileToDelete) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const FileSystemMod = require('expo-file-system/legacy');
      await FileSystemMod?.deleteAsync?.(fileToDelete, { idempotent: true });
    } catch {
      // ignore
    }
  };

  const ensureSoundLoaded = async (): Promise<any | null> => {
    if (disposed) return null;
    if (soundObj) return soundObj;
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const expoAv = require('expo-av');
        const AudioMod = expoAv?.Audio || expoAv?.default?.Audio;
        if (!AudioMod?.Sound?.createAsync) {
          options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
          return null;
        }
        if (typeof AudioMod.setAudioModeAsync === 'function') {
          await AudioMod.setAudioModeAsync({
            allowsRecordingIOS: false,
            playsInSilentModeIOS: true,
            shouldDuckAndroid: true,
            playThroughEarpieceAndroid: false,
          }).catch(() => {});
        }
        const resolved = await resolveNativePlayableUri(uri);
        tempCacheFile = resolved.tempFile;
        if (disposed) {
          await cleanupTempCacheFile();
          return null;
        }

        const created = await AudioMod.Sound.createAsync(
          { uri: resolved.uri },
          {
            shouldPlay: false,
            rate,
            shouldCorrectPitch: true,
            isMuted: muted,
            progressUpdateIntervalMillis: 250,
          },
          (status: any) => {
            if (disposed || !status) return;
            if (!status.isLoaded) {
              if (status.error) {
                options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
              }
              return;
            }
            const totalSec =
              typeof status.durationMillis === 'number' && status.durationMillis > 0
                ? status.durationMillis / 1000
                : fallbackDuration;
            if (typeof status.durationMillis === 'number' && status.durationMillis > 0) {
              fallbackDuration = totalSec;
              options.onDuration?.(totalSec);
            }
            const posSec =
              typeof status.positionMillis === 'number' ? status.positionMillis / 1000 : 0;
            options.onProgress?.(posSec, Math.max(0.1, totalSec));
            if (status.didJustFinish) {
              options.onEnded?.();
            }
          }
        );
        if (disposed) {
          await created?.sound?.unloadAsync?.().catch(() => {});
          await cleanupTempCacheFile();
          return null;
        }
        soundObj = created?.sound || null;
        return soundObj;
      } catch {
        loadPromise = null;
        await cleanupTempCacheFile();
        if (!disposed) {
          options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
        }
        return null;
      }
    })();

    return loadPromise;
  };

  return {
    play: async () => {
      const s = await ensureSoundLoaded();
      if (!s || disposed) return false;
      try {
        const st = typeof s.getStatusAsync === 'function' ? await s.getStatusAsync() : null;
        if (
          st?.isLoaded &&
          typeof st.durationMillis === 'number' &&
          st.durationMillis > 0 &&
          st.positionMillis >= st.durationMillis - 80
        ) {
          await s.setPositionAsync(0);
        }
        await s.playAsync();
        return true;
      } catch {
        options.onError?.(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
        return false;
      }
    },
    pause: async () => {
      if (!soundObj) return;
      try {
        await soundObj.pauseAsync();
      } catch {
        // ignore
      }
    },
    seekTo: async (seconds: number) => {
      const s = await ensureSoundLoaded();
      if (!s || disposed) return;
      try {
        await s.setPositionAsync(Math.max(0, Math.round(seconds * 1000)));
      } catch {
        // ignore
      }
    },
    setRate: async (nextRate: number) => {
      rate = nextRate;
      if (soundObj && typeof soundObj.setRateAsync === 'function') {
        try {
          await soundObj.setRateAsync(nextRate, true);
        } catch {
          // ignore
        }
      }
    },
    setMuted: async (nextMuted: boolean) => {
      muted = nextMuted;
      if (soundObj && typeof soundObj.setIsMutedAsync === 'function') {
        try {
          await soundObj.setIsMutedAsync(nextMuted);
        } catch {
          // ignore
        }
      }
    },
    dispose: () => {
      disposed = true;
      const toUnload = soundObj;
      soundObj = null;
      loadPromise = null;
      if (toUnload && typeof toUnload.unloadAsync === 'function') {
        void toUnload
          .unloadAsync()
          .catch(() => {})
          .finally(() => {
            void cleanupTempCacheFile();
          });
      } else {
        void cleanupTempCacheFile();
      }
    },
  };
}
