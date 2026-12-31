import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Platform,
  ActivityIndicator,
} from 'react-native';
import {
  Square,
  Play,
  Pause,
  Trash2,
  X,
  AlertCircle,
  RotateCcw,
} from 'lucide-react-native';
import { AudioNote } from '../types/note';
import { UI_MESSAGES } from '../constants/uiMessages';
import {
  ActiveRecordingSession,
  AudioPlaybackController,
  createCrossPlatformAudioPlayer,
  isValidPlayableAudioUri,
  startAudioRecording,
} from '../utils/audioRecorder';

interface AudioRecordingStudioProps {
  isRecording: boolean;
  stopRequestCount?: number;
  onStopRecording: (audioNote: AudioNote) => void;
  onCancelRecording: () => void;
  audioNotes?: AudioNote[];
  onDeleteAudio?: (id: string) => void;
}

type RecorderStatus = 'idle' | 'initializing' | 'recording' | 'saving' | 'error';

export const AudioRecordingStudio: React.FC<AudioRecordingStudioProps> = ({
  isRecording,
  stopRequestCount = 0,
  onStopRecording,
  onCancelRecording,
  audioNotes = [],
  onDeleteAudio,
}) => {
  const [recorderStatus, setRecorderStatus] = useState<RecorderStatus>('idle');
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [showCancelPrompt, setShowCancelPrompt] = useState(false);
  const secondsRef = useRef(0);
  const recordingStartMsRef = useRef<number>(0);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const sessionRef = useRef<ActiveRecordingSession | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // 실제 오디오 재생 상태 (Web HTMLAudioElement + Android/iOS expo-av 공용)
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playProgress, setPlayProgress] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const playerRef = useRef<AudioPlaybackController | null>(null);
  const activePlayingAudio = playingId
    ? audioNotes.find((a) => a.id === playingId) || null
    : null;
  const activePlayingUri = activePlayingAudio?.uri || '';
  const activePlayingDurationRef = useRef<number>(1);
  activePlayingDurationRef.current = activePlayingAudio?.duration || 1;

  const cleanupSession = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (sessionRef.current) {
      sessionRef.current.cancel();
      sessionRef.current = null;
    }
  };

  // 녹음 시작: Web(MediaRecorder) 및 Android/iOS(expo-av) 마이크 권한·세션 확보 후 타이머 시작
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    let pulseLoop: Animated.CompositeAnimation | null = null;
    let isMounted = true;

    if (!isRecording) {
      cleanupSession();
      setRecorderStatus('idle');
      setRecorderError(null);
      setShowCancelPrompt(false);
      setSeconds(0);
      secondsRef.current = 0;
      recordingStartMsRef.current = 0;
      pulseAnim.setValue(1);
      return;
    }

    setSeconds(0);
    secondsRef.current = 0;
    recordingStartMsRef.current = 0;
    setRecorderError(null);
    setShowCancelPrompt(false);

    setRecorderStatus('initializing');
    const controller = new AbortController();
    abortControllerRef.current = controller;

    startAudioRecording(controller.signal)
      .then((session) => {
        if (!isMounted || controller.signal.aborted) {
          session.cancel();
          return;
        }
        sessionRef.current = session;
        recordingStartMsRef.current = Date.now();
        setRecorderStatus('recording');

        interval = setInterval(() => {
          const elapsed = Math.max(
            0,
            Math.floor((Date.now() - recordingStartMsRef.current) / 1000)
          );
          if (elapsed !== secondsRef.current) {
            secondsRef.current = elapsed;
            setSeconds(elapsed);
          }
        }, 250);

        pulseLoop = Animated.loop(
          Animated.sequence([
            Animated.timing(pulseAnim, {
              toValue: 1.3,
              duration: 600,
              useNativeDriver: true,
            }),
            Animated.timing(pulseAnim, {
              toValue: 1,
              duration: 600,
              useNativeDriver: true,
            }),
          ])
        );
        pulseLoop.start();
      })
      .catch((err) => {
        if (!isMounted || controller.signal.aborted) return;
        setRecorderStatus('error');
        setRecorderError(
          err instanceof Error && err.message
            ? err.message
            : UI_MESSAGES.AUDIO_RECORD_START_FAILED
        );
      });

    return () => {
      isMounted = false;
      if (interval) clearInterval(interval);
      if (pulseLoop) pulseLoop.stop();
      cleanupSession();
    };
  }, [isRecording, retryCount]);

  // 실제 오디오 재생 (Web HTMLAudioElement & Android/iOS expo-av Audio.Sound 공용)
  // 주의: 부모가 자동저장 등으로 새 audioNotes 배열을 넘겨주어도 현재 재생 중인 id/uri가 그대로면 재생을 끊지 않습니다.
  useEffect(() => {
    if (playerRef.current) {
      playerRef.current.dispose();
      playerRef.current = null;
    }
    setPlaybackError(null);

    if (!playingId) {
      setPlayProgress(0);
      return;
    }

    if (!activePlayingUri || !isValidPlayableAudioUri(activePlayingUri)) {
      setPlaybackError(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
      setPlayingId(null);
      setPlayProgress(0);
      return;
    }

    let cancelled = false;
    const controller = createCrossPlatformAudioPlayer(activePlayingUri, {
      initialRate: playbackSpeed,
      fallbackDurationSec: activePlayingDurationRef.current || 1,
      onProgress: (curSec, totalSec) => {
        if (cancelled) return;
        setPlayProgress(Math.min(1, curSec / Math.max(0.1, totalSec)));
      },
      onEnded: () => {
        if (cancelled) return;
        setPlayingId(null);
        setPlayProgress(0);
      },
      onError: (msg) => {
        if (cancelled) return;
        setPlaybackError(msg || UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
        setPlayingId(null);
        setPlayProgress(0);
      },
    });
    playerRef.current = controller;

    void controller.play().then((started) => {
      if (!started && !cancelled) {
        setPlaybackError(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
        setPlayingId(null);
        setPlayProgress(0);
      }
    });

    return () => {
      cancelled = true;
      controller.dispose();
      if (playerRef.current === controller) {
        playerRef.current = null;
      }
    };
  }, [playingId, activePlayingUri]);

  useEffect(() => {
    if (playerRef.current) {
      void playerRef.current.setRate(playbackSpeed);
    }
  }, [playbackSpeed]);

  const formatTime = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleDoneRecording = async () => {
    if (recorderStatus !== 'recording' || !sessionRef.current) {
      setRecorderStatus('error');
      setRecorderError(UI_MESSAGES.AUDIO_RECORD_EMPTY);
      return;
    }

    const activeSession = sessionRef.current;
    setRecorderStatus('saving');

    try {
      const result = await activeSession.stop();
      sessionRef.current = null;
      if (!isValidPlayableAudioUri(result.uri)) {
        setRecorderStatus('error');
        setRecorderError(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED);
        return;
      }

      const seq = (audioNotes?.length || 0) + 1;
      // 실제 오디오 파일이 보고하는 길이를 우선 사용 (#141)
      const measuredDurationSec = Math.max(1, result.durationSec || secondsRef.current);
      const newAudio: AudioNote = {
        id: 'audio_' + Date.now(),
        uri: result.uri,
        duration: measuredDurationSec,
        createdAt: Date.now(),
        title: result.isTemporaryPath ? `녹음 ${seq} (임시 경로)` : `녹음 ${seq}`,
      };
      if (result.isTemporaryPath) {
        setRecorderStatus('error');
        setRecorderError(
          '녹음 파일을 영구 저장소로 복사하지 못해 임시 경로로 첨부되었습니다. 앱 정리 전에 외부 백업으로 보관하세요.'
        );
      } else {
        setRecorderStatus('idle');
        setRecorderError(null);
      }
      onStopRecording(newAudio);
    } catch (err) {
      sessionRef.current = null;
      setRecorderStatus('error');
      setRecorderError(
        err instanceof Error && err.message
          ? err.message
          : UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED
      );
    }
  };

  const handleDoneRecordingRef = useRef(handleDoneRecording);
  handleDoneRecordingRef.current = handleDoneRecording;
  const lastHandledStopRequestRef = useRef(stopRequestCount);
  useEffect(() => {
    if (stopRequestCount === lastHandledStopRequestRef.current) return;
    lastHandledStopRequestRef.current = stopRequestCount;
    if (!isRecording) return;
    if (recorderStatus === 'recording') {
      void handleDoneRecordingRef.current();
    } else if (recorderStatus === 'initializing') {
      cleanupSession();
      setRecorderStatus('idle');
      setRecorderError(null);
      onCancelRecording();
    }
  }, [stopRequestCount, isRecording, recorderStatus, onCancelRecording]);

  const handleCancel = () => {
    if (recorderStatus === 'recording' && !showCancelPrompt) {
      setShowCancelPrompt(true);
      return;
    }
    cleanupSession();
    setShowCancelPrompt(false);
    setRecorderStatus('idle');
    setRecorderError(null);
    onCancelRecording();
  };

  const handleDiscardRecording = () => {
    cleanupSession();
    setShowCancelPrompt(false);
    setRecorderStatus('idle');
    setRecorderError(null);
    onCancelRecording();
  };

  const togglePlaybackSpeed = () => {
    setPlaybackSpeed((prev) =>
      prev === 1.0 ? 1.25 : prev === 1.25 ? 1.5 : prev === 1.5 ? 2.0 : 1.0
    );
  };

  return (
    <View style={styles.container}>
      {/* 1. 활성 녹음 중 / 권한 대기 / 저장 중 / 오류 안내 바 */}
      {isRecording && recorderStatus === 'initializing' && (
        <View style={styles.statusInfoPill} accessibilityLiveRegion="polite">
          <View style={styles.recordingLeft}>
            <ActivityIndicator size="small" color="#2563EB" />
            <View style={styles.stateChipWait}>
              <Text style={styles.stateChipWaitText}>권한 대기</Text>
            </View>
            <Text style={styles.statusInfoText}>{UI_MESSAGES.AUDIO_MIC_REQUESTING}</Text>
          </View>
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={handleDiscardRecording}
            accessibilityRole="button"
            accessibilityLabel="녹음 취소"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <X size={16} color="#64748B" />
          </TouchableOpacity>
        </View>
      )}

      {isRecording && (recorderStatus === 'recording' || recorderStatus === 'saving') && (
        <View style={{ gap: 6 }}>
          <View style={styles.floatingRecordingPill}>
            <View style={styles.recordingLeft}>
              <Animated.View
                style={[styles.recDot, { transform: [{ scale: pulseAnim }] }]}
              />
              <Text style={styles.recLabel}>
                {recorderStatus === 'saving' ? '저장 중' : '녹음 중'}
              </Text>
              <Text style={styles.recTimer} testID="studio-recording-timer">
                {formatTime(seconds)}
              </Text>

              <View style={styles.waveformContainer}>
                {[10, 18, 14, 20, 12, 16, 11, 19, 13].map((h, i) => (
                  <View
                    key={i}
                    style={[
                      styles.waveBar,
                      {
                        height: h,
                        backgroundColor: '#EF4444',
                      },
                    ]}
                  />
                ))}
              </View>
            </View>

            <View style={styles.recordingActions}>
              <TouchableOpacity
                style={[
                  styles.stopBtn,
                  recorderStatus === 'saving' && { opacity: 0.6 },
                ]}
                disabled={recorderStatus === 'saving'}
                onPress={() => {
                  setShowCancelPrompt(false);
                  void handleDoneRecording();
                }}
                accessibilityRole="button"
                accessibilityLabel="녹음 완료 및 저장"
                activeOpacity={0.8}
              >
                <Square size={13} color="#FFFFFF" fill="#FFFFFF" />
                <Text style={styles.stopBtnText}>
                  {recorderStatus === 'saving' ? '저장 중' : '완료'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={handleCancel}
                accessibilityRole="button"
                accessibilityLabel="녹음 취소"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={16} color="#64748B" />
              </TouchableOpacity>
            </View>
          </View>

          {showCancelPrompt && recorderStatus === 'recording' && (
            <View style={styles.closeConfirmBanner} testID="studio-close-confirm-prompt">
              <Text style={styles.closeConfirmTitle}>녹음을 어떻게 처리할까요?</Text>
              <View style={styles.closeConfirmBtns}>
                <TouchableOpacity
                  style={styles.closeConfirmSaveBtn}
                  onPress={() => {
                    setShowCancelPrompt(false);
                    void handleDoneRecording();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="저장하고 닫기"
                >
                  <Text style={styles.closeConfirmSaveText}>저장하고 닫기</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeConfirmKeepBtn}
                  onPress={() => setShowCancelPrompt(false)}
                  accessibilityRole="button"
                  accessibilityLabel="계속 녹음"
                >
                  <Text style={styles.closeConfirmKeepText}>계속 녹음</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeConfirmDiscardBtn}
                  onPress={handleDiscardRecording}
                  accessibilityRole="button"
                  accessibilityLabel="녹음 버리기"
                >
                  <Text style={styles.closeConfirmDiscardText}>녹음 버리기</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      )}

      {isRecording && recorderStatus === 'error' && (
        <View style={styles.errorBannerCard} accessibilityRole="alert">
          <View style={styles.errorBannerTop}>
            <AlertCircle size={17} color="#DC2626" />
            <Text style={styles.errorBannerTitle}>음성 녹음을 진행할 수 없습니다</Text>
          </View>
          <Text style={styles.errorBannerDesc}>
            {recorderError || UI_MESSAGES.AUDIO_RECORD_START_FAILED}
          </Text>
          <View style={styles.errorBannerActions}>
            {Platform.OS === 'web' && (
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => setRetryCount((c) => c + 1)}
                accessibilityRole="button"
                accessibilityLabel="마이크 녹음 다시 시도"
              >
                <RotateCcw size={13} color="#1D4ED8" />
                <Text style={styles.retryBtnText}>다시 시도</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.dismissErrorBtn}
              onPress={handleCancel}
              accessibilityRole="button"
              accessibilityLabel="녹음 오류 닫기"
            >
              <Text style={styles.dismissErrorBtnText}>닫기</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* 재생 오류 안내 */}
      {playbackError && (
        <View style={styles.playbackErrorRow} accessibilityRole="alert">
          <AlertCircle size={13} color="#DC2626" />
          <Text style={styles.playbackErrorText}>{playbackError}</Text>
          <TouchableOpacity
            onPress={() => setPlaybackError(null)}
            accessibilityRole="button"
            accessibilityLabel="재생 오류 닫기"
          >
            <X size={13} color="#DC2626" />
          </TouchableOpacity>
        </View>
      )}

      {/* 2. 녹음 완료된 오디오 플레이어 목록 (실제 저장된 오디오만 표시) */}
      {audioNotes && audioNotes.length > 0 && (
        <View style={styles.playerListContainer}>
          {audioNotes.map((audio) => {
            const isPlaying = playingId === audio.id;
            const currentSec = Math.floor(
              (audio.duration || 1) * (isPlaying ? playProgress : 0)
            );
            const totalSec = audio.duration || 1;

            return (
              <View key={audio.id} style={styles.audioPlayerTrack}>
                <TouchableOpacity
                  style={[styles.playPauseBtn, isPlaying && styles.playPauseBtnActive]}
                  onPress={() => setPlayingId(isPlaying ? null : audio.id)}
                  accessibilityRole="button"
                  accessibilityLabel={isPlaying ? '음성 일시정지' : '음성 재생'}
                  activeOpacity={0.8}
                >
                  {isPlaying ? (
                    <Pause size={14} color="#FFFFFF" fill="#FFFFFF" />
                  ) : (
                    <Play
                      size={14}
                      color="#2563EB"
                      fill="#2563EB"
                      style={{ marginLeft: 2 }}
                    />
                  )}
                </TouchableOpacity>

                <View style={styles.trackInfoArea}>
                  <View style={styles.trackTimeRow}>
                    <Text style={styles.trackTimerText}>
                      {audio.title ? `${audio.title} · ` : ''}
                      {formatTime(currentSec)} / {formatTime(totalSec)}
                    </Text>
                    <TouchableOpacity
                      style={styles.speedPill}
                      onPress={togglePlaybackSpeed}
                      accessibilityRole="button"
                      accessibilityLabel={`재생 속도 변경 현재 ${playbackSpeed}배속`}
                    >
                      <Text style={styles.speedText}>{playbackSpeed}x</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.trackWaveform}>
                    {Array.from({ length: 28 }).map((_, idx) => {
                      const isActive = idx / 28 <= (isPlaying ? playProgress : 0);
                      const height = 4 + (Math.sin(idx * 0.7) + 1) * 7;
                      return (
                        <View
                          key={idx}
                          style={[
                            styles.trackWaveBar,
                            {
                              height,
                              backgroundColor: isActive ? '#2563EB' : '#CBD5E1',
                            },
                          ]}
                        />
                      );
                    })}
                  </View>
                </View>

                {onDeleteAudio && (
                  <TouchableOpacity
                    style={styles.deleteAudioBtn}
                    onPress={() => {
                      if (playingId === audio.id) setPlayingId(null);
                      onDeleteAudio(audio.id);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="녹음 항목 삭제"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Trash2 size={14} color="#94A3B8" />
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  statusInfoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#EFF6FF',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  statusInfoText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#1E40AF',
  },
  floatingRecordingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginVertical: 8,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
  },
  errorBannerCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginVertical: 8,
    gap: 6,
  },
  errorBannerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorBannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#991B1B',
  },
  errorBannerDesc: {
    fontSize: 12,
    lineHeight: 17,
    color: '#7F1D1D',
  },
  errorBannerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  dismissErrorBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  dismissErrorBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  playbackErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 4,
  },
  playbackErrorText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    color: '#991B1B',
  },
  recordingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#EF4444',
  },
  recLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#EF4444',
    letterSpacing: 0.5,
  },
  recTimer: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
  },
  stateChipWait: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#DBEAFE',
  },
  stateChipWaitText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  closeConfirmBanner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    gap: 8,
  },
  closeConfirmTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeConfirmBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  closeConfirmSaveBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#2563EB',
  },
  closeConfirmSaveText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  closeConfirmKeepBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  closeConfirmKeepText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  closeConfirmDiscardBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FEE2E2',
  },
  closeConfirmDiscardText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#DC2626',
  },
  waveformContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginLeft: 6,
    height: 24,
  },
  waveBar: {
    width: 2.5,
    borderRadius: 1.5,
  },
  recordingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EF4444',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
  },
  stopBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  cancelBtn: {
    padding: 5,
  },
  playerListContainer: {
    gap: 8,
    marginVertical: 6,
  },
  audioPlayerTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 10,
  },
  playPauseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPauseBtnActive: {
    backgroundColor: '#2563EB',
  },
  trackInfoArea: {
    flex: 1,
  },
  trackTimeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  trackTimerText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    fontVariant: ['tabular-nums'],
  },
  speedPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: '#F1F5F9',
  },
  speedText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
  trackWaveform: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 16,
  },
  trackWaveBar: {
    width: 2.5,
    borderRadius: 1,
  },
  deleteAudioBtn: {
    padding: 6,
  },
});
