import React, { useState, useEffect, useRef, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AudioMarker, AudioNote } from '../types/note';
import { UI_MESSAGES } from '../constants/uiMessages';
import {
  AudioPlaybackController,
  createCrossPlatformAudioPlayer,
  isValidPlayableAudioUri,
} from '../utils/audioRecorder';

const VALID_PLAYBACK_SPEEDS: ReadonlyArray<1.0 | 1.25 | 1.5 | 2.0> = [1.0, 1.25, 1.5, 2.0];

function normalizePlaybackSpeed(rate?: number): 1.0 | 1.25 | 1.5 | 2.0 {
  if (rate === 1.25 || rate === 1.5 || rate === 2.0) return rate;
  return 1.0;
}

interface AudioPlayerBarProps {
  audio: AudioNote;
  onDelete?: () => void;
  accentColor?: string;
  onUpdateTitle?: (newTitle: string) => void;
  onUpdateAudio?: (partial: Partial<AudioNote>) => void;
  onPressPageBadge?: (pageIndex: number) => void;
  onJumpToNoteLocation?: (timeSec: number, pageIndex?: number) => void;
  activePinLabel?: string;
  activePinTimeSec?: number;
  compact?: boolean;
  index?: number;
  totalCount?: number;
  isPdfNote?: boolean;
}

function parseTimestampInputSec(raw: string, maxDur: number): number | null {
  const clean = (raw || '').trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const val = Number(clean);
    return Number.isFinite(val) ? Math.max(0, Math.min(maxDur, Math.round(val))) : null;
  }
  const mmss = clean.match(/^(\d+):([0-5]?\d)$/);
  if (mmss) {
    const val = Number(mmss[1]) * 60 + Number(mmss[2]);
    return Number.isFinite(val) ? Math.max(0, Math.min(maxDur, Math.round(val))) : null;
  }
  return null;
}

function parseTimestampedTranscriptLines(
  transcript?: string
): Array<{ id: string; timeSec: number | null; timeLabel: string | null; text: string }> {
  if (!transcript || !transcript.trim()) return [];
  return transcript
    .split(/\r?\n/)
    .map((line, idx) => {
      const trimmed = line.trim();
      if (!trimmed) return null;
      const m = trimmed.match(/^\[?(\d{1,2}:[0-5]\d)\]?\s*(.*)$/);
      if (m) {
        const parts = m[1].split(':');
        const sec = Number(parts[0]) * 60 + Number(parts[1]);
        return {
          id: `tr_${idx}`,
          timeSec: Number.isFinite(sec) ? sec : null,
          timeLabel: m[1],
          text: m[2] || trimmed,
        };
      }
      return {
        id: `tr_${idx}`,
        timeSec: null,
        timeLabel: null,
        text: trimmed,
      };
    })
    .filter((v): v is NonNullable<typeof v> => Boolean(v));
}

const WAVE_BARS_COUNT = 24;

// 고유 오디오 ID/URI 기반 사실적인 음성 주파수 파형 바 높이 생성
const getWaveformHeights = (seed: string): number[] => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const heights: number[] = [];
  for (let i = 0; i < WAVE_BARS_COUNT; i++) {
    const bellFactor = Math.sin(((i + 1) / (WAVE_BARS_COUNT + 1)) * Math.PI);
    const pseudoRand = Math.abs(Math.sin((hash + i * 19) * 9999));
    const h = Math.round(6 + bellFactor * 13 + pseudoRand * 9);
    heights.push(Math.min(26, Math.max(5, h)));
  }
  return heights;
};

export const AudioPlayerBar: React.FC<AudioPlayerBarProps> = ({
  audio,
  onDelete,
  accentColor = '#2563EB',
  onUpdateTitle,
  onUpdateAudio,
  onPressPageBadge,
  onJumpToNoteLocation,
  activePinLabel,
  activePinTimeSec,
  compact = false,
  index,
  totalCount,
  isPdfNote = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(!compact);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(audio.duration || 10);
  const [playbackSpeed, setPlaybackSpeed] = useState<1.0 | 1.25 | 1.5 | 2.0>(() =>
    normalizePlaybackSpeed(audio.playbackRate)
  );
  const [isMuted, setIsMuted] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [loopA, setLoopA] = useState<number | null>(audio.loopStartSec ?? null);
  const [loopB, setLoopB] = useState<number | null>(audio.loopEndSec ?? null);
  const [isLoopActive, setIsLoopActive] = useState<boolean>(
    () =>
      audio.loopEnabled !== false &&
      typeof audio.loopStartSec === 'number' &&
      typeof audio.loopEndSec === 'number' &&
      audio.loopEndSec > audio.loopStartSec
  );
  const [isEditingLoopTimes, setIsEditingLoopTimes] = useState(false);
  const [loopADraft, setLoopADraft] = useState('');
  const [loopBDraft, setLoopBDraft] = useState('');
  const [loopEditError, setLoopEditError] = useState<string | null>(null);

  const [audioMarkers, setAudioMarkers] = useState<AudioMarker[]>(
    () => audio.markers || []
  );
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [markerLabelDraft, setMarkerLabelDraft] = useState('');

  const [isTranscriptOpen, setIsTranscriptOpen] = useState(false);
  const [isEditingTranscript, setIsEditingTranscript] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState(audio.transcript || '');

  const loopStateRef = useRef({ a: loopA, b: loopB, active: isLoopActive });
  loopStateRef.current = { a: loopA, b: loopB, active: isLoopActive };

  // 외부 audio 속성(배속·A-B 구간·마커) 변경 및 메모 재열기 동기화
  useEffect(() => {
    setPlaybackSpeed(normalizePlaybackSpeed(audio.playbackRate));
  }, [audio.id, audio.playbackRate]);

  useEffect(() => {
    setLoopA(audio.loopStartSec ?? null);
    setLoopB(audio.loopEndSec ?? null);
    setIsLoopActive(
      audio.loopEnabled !== false &&
        typeof audio.loopStartSec === 'number' &&
        typeof audio.loopEndSec === 'number' &&
        audio.loopEndSec > audio.loopStartSec
    );
  }, [audio.id, audio.loopStartSec, audio.loopEndSec, audio.loopEnabled]);

  useEffect(() => {
    setAudioMarkers(audio.markers || []);
  }, [audio.id, audio.markers]);

  useEffect(() => {
    setTranscriptDraft(audio.transcript || '');
  }, [audio.id, audio.transcript]);

  // PDF 문서인 경우 pageIndex 기본값 1 적용
  const resolvedPageIndex = audio.pageIndex !== undefined ? audio.pageIndex : (isPdfNote ? 1 : undefined);

  // 스마트 기본 타이틀 계산:
  // 1. audio.title이 유효하게 설정되어 있고 generic "음성 메모"가 아니면 그대로 사용
  // 2. pageIndex가 있거나 PDF 문서인 경우 -> "P.1 음성 메모" (여러 개면 "P.1 녹음 1")
  // 3. 일반 메모(텍스트, 체크리스트, 캔버스)인 경우 -> "녹음 1", "녹음 2" (Samsung Notes 표준)
  const defaultTitle = useMemo(() => {
    if (audio.title && audio.title.trim() !== '' && audio.title !== '음성 메모') {
      return audio.title;
    }
    if (resolvedPageIndex !== undefined) {
      return (totalCount && totalCount > 1)
        ? `P.${resolvedPageIndex} 녹음 ${index !== undefined ? index + 1 : ''}`.trim()
        : `P.${resolvedPageIndex} 음성 메모`;
    }
    return `녹음 ${(index !== undefined ? index + 1 : 1)}`;
  }, [audio.title, resolvedPageIndex, index, totalCount]);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState(audio.title || defaultTitle);

  // audio.title / defaultTitle 변경 시 동기화
  useEffect(() => {
    setTempTitle(audio.title || defaultTitle);
  }, [audio.title, defaultTitle]);

  const playerRef = useRef<AudioPlaybackController | null>(null);
  const trackLayoutWidthRef = useRef<number>(180);

  // 녹음 생성 일시 포맷 (예: 오전 10:24)
  const formattedTime = useMemo(() => {
    if (!audio.createdAt) return '';
    try {
      const d = new Date(audio.createdAt);
      const now = new Date();
      const isToday = d.toDateString() === now.toDateString();
      const timeStr = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: true });
      if (isToday) return timeStr;
      return `${d.getMonth() + 1}/${d.getDate()} ${timeStr}`;
    } catch {
      return '';
    }
  }, [audio.createdAt]);

  // 음성 파형 고유 높이 배열
  const waveformHeights = useMemo(() => {
    return getWaveformHeights(audio.id || audio.uri || 'audio-sample');
  }, [audio.id, audio.uri]);

  // Web HTMLAudioElement & Android/iOS expo-av Audio.Sound 공용 초기화
  useEffect(() => {
    setPlaybackError(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(audio.duration || 10);

    if (playerRef.current) {
      playerRef.current.dispose();
      playerRef.current = null;
    }

    if (!audio.uri || !isValidPlayableAudioUri(audio.uri)) {
      return;
    }

    const controller = createCrossPlatformAudioPlayer(audio.uri, {
      initialRate: playbackSpeed,
      initialMuted: isMuted,
      fallbackDurationSec: audio.duration || 10,
      onDuration: (durSec) => {
        setDuration(Math.max(1, Math.round(durSec)));
      },
      onProgress: (curSec, totalSec) => {
        if (totalSec > 0) {
          setDuration((prev) => Math.max(prev, Math.round(totalSec)));
        }
        const rounded = Math.round(curSec);
        const lp = loopStateRef.current;
        if (
          lp.active &&
          lp.a !== null &&
          lp.b !== null &&
          lp.b > lp.a &&
          rounded >= lp.b &&
          playerRef.current
        ) {
          setCurrentTime(lp.a);
          void playerRef.current.seekTo(lp.a);
          return;
        }
        setCurrentTime(rounded);
      },
      onEnded: () => {
        setIsPlaying(false);
        setCurrentTime(0);
      },
      onError: (msg) => {
        setIsPlaying(false);
        setPlaybackError(msg || UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
      },
    });
    playerRef.current = controller;

    return () => {
      controller.dispose();
      if (playerRef.current === controller) {
        playerRef.current = null;
      }
    };
  }, [audio.uri]);

  // 배속 및 음소거 변경 반영
  useEffect(() => {
    if (playerRef.current) {
      void playerRef.current.setRate(playbackSpeed);
      void playerRef.current.setMuted(isMuted);
    }
  }, [playbackSpeed, isMuted]);

  const togglePlay = () => {
    setPlaybackError(null);
    const controller = playerRef.current;
    if (!controller) {
      setIsPlaying(false);
      setPlaybackError(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
      return;
    }
    if (isPlaying) {
      void controller.pause();
      setIsPlaying(false);
    } else {
      void controller.play().then((ok) => {
        if (ok) {
          setIsPlaying(true);
        } else {
          setIsPlaying(false);
          setPlaybackError(UI_MESSAGES.AUDIO_PLAYBACK_FAILED);
        }
      });
    }
  };

  // 특정 시간대로 시크 (Seek)
  const seekTo = (targetSec: number) => {
    const clamped = Math.max(0, Math.min(duration, Math.round(targetSec)));
    setCurrentTime(clamped);
    if (playerRef.current) {
      void playerRef.current.seekTo(clamped);
    }
  };

  // 상대 시간 점프 (±5초 탐색)
  const seekRelative = (deltaSec: number) => {
    seekTo(currentTime + deltaSec);
  };

  // 배속 순환 (1.0x -> 1.25x -> 1.5x -> 2.0x)
  const cycleSpeed = () => {
    const nextIdx = (VALID_PLAYBACK_SPEEDS.indexOf(playbackSpeed) + 1) % VALID_PLAYBACK_SPEEDS.length;
    const nextSpeed = VALID_PLAYBACK_SPEEDS[nextIdx];
    setPlaybackSpeed(nextSpeed);
    onUpdateAudio?.({ playbackRate: nextSpeed });
  };

  // 음소거 토글
  const toggleMute = () => {
    setIsMuted((prev) => !prev);
  };

  // 제목 저장 및 취소 핸들러
  const handleSaveTitle = () => {
    const trimmed = tempTitle.trim();
    if (onUpdateTitle) {
      onUpdateTitle(trimmed || defaultTitle);
    }
    setIsEditingTitle(false);
  };

  const handleCancelTitle = () => {
    setTempTitle(audio.title || defaultTitle);
    setIsEditingTitle(false);
  };

  // 파형 클릭/터치 시 해당 위치로 시크
  const handleWaveformPress = (e: any) => {
    let clickX = e.nativeEvent?.locationX;
    const width = trackLayoutWidthRef.current || 180;
    if (clickX === undefined && Platform.OS === 'web') {
      const rect = e.currentTarget?.getBoundingClientRect?.();
      if (rect) {
        clickX = e.nativeEvent?.clientX - rect.left;
      }
    }
    if (clickX !== undefined && width > 0) {
      const ratio = Math.max(0, Math.min(1, clickX / width));
      seekTo(ratio * duration);
    }
  };

  const formatSec = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const progressRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;
  const activeBarIndex = Math.floor(progressRatio * WAVE_BARS_COUNT);
  const loopRegionLeftPct =
    loopA !== null && duration > 0 ? Math.max(0, Math.min(100, (loopA / duration) * 100)) : null;
  const loopRegionRightPct =
    loopB !== null && duration > 0 ? Math.max(0, Math.min(100, (loopB / duration) * 100)) : null;
  const hasLoopRegionVisual =
    loopRegionLeftPct !== null &&
    loopRegionRightPct !== null &&
    loopRegionRightPct > loopRegionLeftPct;

  const parsedTranscriptLines = useMemo(
    () => parseTimestampedTranscriptLines(audio.transcript),
    [audio.transcript]
  );

  const handleApplyEditableLoopTimes = () => {
    const parsedA = parseTimestampInputSec(loopADraft, duration);
    const parsedB = parseTimestampInputSec(loopBDraft, duration);
    if (parsedA === null || parsedB === null) {
      setLoopEditError('시작(A)·끝(B) 시간을 00:05 또는 초 단위로 입력하세요.');
      return;
    }
    if (parsedB <= parsedA) {
      setLoopEditError('종료(B) 시간은 시작(A) 시간보다 커야 합니다.');
      return;
    }
    setLoopEditError(null);
    setLoopA(parsedA);
    setLoopB(parsedB);
    setIsLoopActive(true);
    setIsEditingLoopTimes(false);
    onUpdateAudio?.({ loopStartSec: parsedA, loopEndSec: parsedB, loopEnabled: true });
  };

  return (
    <View style={styles.container}>
      {/* 1. 영구 미니 플레이어 헤더: 제목 · 진행시간 · 재생/일시정지 · 축소/확장 토글 */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          {resolvedPageIndex !== undefined ? (
            <TouchableOpacity
              activeOpacity={onPressPageBadge ? 0.75 : 1}
              onPress={() => {
                if (onJumpToNoteLocation) {
                  onJumpToNoteLocation(currentTime, resolvedPageIndex);
                } else {
                  onPressPageBadge?.(resolvedPageIndex);
                }
              }}
              style={styles.pageBadge}
              accessibilityRole="button"
              accessibilityLabel={`노트 P.${resolvedPageIndex} 위치로 이동`}
            >
              <Text style={styles.pageBadgeText}>P.{resolvedPageIndex}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.recordSeqBadge}>
              <Text style={styles.recordSeqBadgeText}>녹음 {index !== undefined ? index + 1 : 1}</Text>
            </View>
          )}

          {isEditingTitle ? (
            <View style={styles.inlineEditRow}>
              <TextInput
                value={tempTitle}
                onChangeText={setTempTitle}
                style={styles.inlineTitleInput}
                placeholder="제목 입력..."
                placeholderTextColor="#94A3B8"
                autoFocus
                onSubmitEditing={handleSaveTitle}
              />
              <TouchableOpacity onPress={handleSaveTitle} style={styles.editActionBtn} hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}>
                <Ionicons name="checkmark" size={13} color="#16A34A" />
              </TouchableOpacity>
              <TouchableOpacity onPress={handleCancelTitle} style={styles.editActionBtn} hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}>
                <Ionicons name="close" size={13} color="#64748B" />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => {
                if (onUpdateTitle) {
                  setTempTitle(audio.title || defaultTitle);
                  setIsEditingTitle(true);
                }
              }}
              disabled={!onUpdateTitle}
              style={styles.titleTouch}
              activeOpacity={0.7}
            >
              <Ionicons name="mic" size={11} color={accentColor || '#2563EB'} style={{ marginRight: 3 }} />
              <Text style={styles.audioTitleText} numberOfLines={1}>
                {audio.title || defaultTitle}
              </Text>
              {onUpdateTitle && (
                <Ionicons name="pencil-outline" size={10} color="#94A3B8" style={{ marginLeft: 4 }} />
              )}
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.headerRight}>
          <Text style={[styles.timeText, { flexShrink: 0 }]} testID="audio-mini-time" numberOfLines={1}>
            {formatSec(currentTime)} / {formatSec(duration)}
          </Text>
          {!isExpanded && (
            <TouchableOpacity
              style={[styles.miniPlayBtn, { backgroundColor: accentColor || '#2563EB' }]}
              onPress={togglePlay}
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? '음성 일시정지' : '음성 재생'}
            >
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={11}
                color="#FFFFFF"
              />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            testID="audio-expand-toggle-btn"
            style={styles.expandToggleBtn}
            onPress={() => setIsExpanded((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={isExpanded ? '플레이어 최소화' : '플레이어 확장'}
          >
            <Text style={styles.expandToggleText}>{isExpanded ? '미니' : '상세'}</Text>
          </TouchableOpacity>
          {formattedTime ? (
            <Text style={styles.createdAtText}>{formattedTime}</Text>
          ) : null}
          {onDelete && (
            <TouchableOpacity
              onPress={onDelete}
              style={styles.deleteBtn}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="trash-outline" size={12} color="#94A3B8" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* 연결된 오디오 핀 정보 & 양방향 점프 배지 */}
      {(activePinLabel || typeof activePinTimeSec === 'number') && (
        <View style={styles.pinJumpRow} testID="audio-pin-jump-row">
          <TouchableOpacity
            style={styles.pinJumpChip}
            onPress={() => {
              if (typeof activePinTimeSec === 'number') seekTo(activePinTimeSec);
            }}
            accessibilityRole="button"
            accessibilityLabel="오디오 핀 시점으로 이동"
          >
            <Text style={styles.pinJumpChipText}>
              📌 {activePinLabel || '오디오 핀'} · {formatSec(activePinTimeSec ?? 0)} 재생
            </Text>
          </TouchableOpacity>
          {(onJumpToNoteLocation || onPressPageBadge) && (
            <TouchableOpacity
              style={styles.pinReturnChip}
              onPress={() => {
                if (onJumpToNoteLocation) {
                  onJumpToNoteLocation(activePinTimeSec ?? currentTime, resolvedPageIndex);
                } else if (resolvedPageIndex !== undefined) {
                  onPressPageBadge?.(resolvedPageIndex);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel="노트 핀 위치로 돌아가기"
            >
              <Text style={styles.pinReturnChipText}>노트 위치로 ↗</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* 2. 확장된 메인 플레이어 데크: [재생 버튼] + [24-바 파형 + A-B 구간 시각화 + 마커 점] + [배속 칩] */}
      {playbackError ? (
        <Text style={{ fontSize: 11, color: '#DC2626', fontWeight: '600', marginBottom: 4 }}>
          {playbackError}
        </Text>
      ) : null}
      {isExpanded && (
        <>
          <View style={styles.topPlayerRow}>
            <TouchableOpacity
              style={[styles.playBtn, { backgroundColor: accentColor || '#2563EB' }]}
              onPress={togglePlay}
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? '음성 일시정지' : '음성 재생'}
              activeOpacity={0.82}
              hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            >
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={13}
                color="#FFFFFF"
                style={{ marginLeft: isPlaying ? 0 : 2 }}
              />
            </TouchableOpacity>

            {/* Interactive Sound Waveform Scrubber + Visual A-B Loop Region */}
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={handleWaveformPress}
              onLayout={(e) => {
                trackLayoutWidthRef.current = e.nativeEvent.layout.width;
              }}
              accessibilityRole="adjustable"
              accessibilityLabel="오디오 재생 위치 탐색"
              accessibilityValue={{
                min: 0,
                max: Math.max(1, Math.round(duration)),
                now: Math.round(currentTime),
                text: `${formatSec(currentTime)} / ${formatSec(duration)}`,
              }}
              accessibilityActions={[
                { name: 'increment', label: '5초 앞으로' },
                { name: 'decrement', label: '5초 뒤로' },
              ]}
              onAccessibilityAction={(e) => {
                if (e.nativeEvent.actionName === 'increment') {
                  seekTo(Math.min(duration, currentTime + 5));
                } else if (e.nativeEvent.actionName === 'decrement') {
                  seekTo(Math.max(0, currentTime - 5));
                }
              }}
              {...(Platform.OS === 'web'
                ? ({
                    role: 'slider',
                    tabIndex: 0,
                    'aria-valuemin': 0,
                    'aria-valuemax': Math.max(1, Math.round(duration)),
                    'aria-valuenow': Math.round(currentTime),
                    'aria-valuetext': `${formatSec(currentTime)} / ${formatSec(duration)}`,
                    onKeyDown: (e: any) => {
                      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        seekTo(Math.min(duration, currentTime + 5));
                      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        seekTo(Math.max(0, currentTime - 5));
                      } else if (e.key === 'Home') {
                        e.preventDefault();
                        seekTo(0);
                      } else if (e.key === 'End') {
                        e.preventDefault();
                        seekTo(duration);
                      }
                    },
                  } as any)
                : {})}
              style={styles.waveformContainer}
            >
              {hasLoopRegionVisual && (
                <View
                  testID="audio-ab-loop-region"
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: `${loopRegionLeftPct}%` as any,
                    width: `${Math.max(2, loopRegionRightPct! - loopRegionLeftPct!)}%` as any,
                    top: 0,
                    bottom: 0,
                    backgroundColor: isLoopActive
                      ? 'rgba(16, 185, 129, 0.22)'
                      : 'rgba(59, 130, 246, 0.16)',
                    borderLeftWidth: 1.5,
                    borderRightWidth: 1.5,
                    borderColor: isLoopActive ? '#059669' : '#3B82F6',
                    borderRadius: 3,
                  }}
                />
              )}
              {audioMarkers.map((mk) => {
                const pct = duration > 0 ? Math.max(0, Math.min(100, (mk.timeSec / duration) * 100)) : 0;
                return (
                  <View
                    key={`tl_${mk.id}`}
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: `${pct}%` as any,
                      top: 0,
                      width: 3,
                      height: 6,
                      borderRadius: 1.5,
                      backgroundColor: '#F59E0B',
                    }}
                  />
                );
              })}
              {waveformHeights.map((h, idx) => {
                const isPast = idx <= activeBarIndex;
                return (
                  <View
                    key={idx}
                    style={[
                      styles.waveformBar,
                      {
                        height: h,
                        backgroundColor: isPast ? (accentColor || '#2563EB') : '#CBD5E1',
                        opacity: isPast ? 1 : 0.65,
                      },
                    ]}
                  />
                );
              })}
            </TouchableOpacity>

            {/* Speed Cycler Chip */}
            <TouchableOpacity
              style={[
                styles.speedBtn,
                playbackSpeed !== 1.0 && styles.speedBtnActive,
              ]}
              onPress={cycleSpeed}
              accessibilityRole="button"
              accessibilityLabel={`재생 속도 ${playbackSpeed}배`}
              activeOpacity={0.75}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Text
                style={[
                  styles.speedBtnText,
                  playbackSpeed !== 1.0 && styles.speedBtnTextActive,
                ]}
              >
                {playbackSpeed}x
              </Text>
            </TouchableOpacity>
          </View>

          {/* 3. 하단 퀵 컨트롤 & 타임라인 바: [진행 시간] + [-15/-5/+5/+15/처음] + [A-B 구간] + [+마커] + [음소거] + [전사] */}
          <View style={[styles.quickControlsBar, { flexWrap: 'wrap', gap: 6 }]}>
            <Text style={[styles.timeText, { flexShrink: 0 }]} numberOfLines={1}>
              {formatSec(currentTime)} / {formatSec(duration)}
            </Text>

            <View style={[styles.quickSeekGroup, { flexWrap: 'wrap' }]}>
              <TouchableOpacity
                style={styles.quickActionBtn}
                onPress={() => seekRelative(-15)}
                activeOpacity={0.7}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Text style={styles.quickActionText}>-15초</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.quickActionBtn}
                onPress={() => seekRelative(-5)}
                activeOpacity={0.7}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Ionicons name="play-back" size={10} color="#475569" />
                <Text style={styles.quickActionText}>-5초</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.quickActionBtn}
                onPress={() => seekRelative(5)}
                activeOpacity={0.7}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Ionicons name="play-forward" size={10} color="#475569" />
                <Text style={styles.quickActionText}>+5초</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.quickActionBtn}
                onPress={() => seekRelative(15)}
                activeOpacity={0.7}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Text style={styles.quickActionText}>+15초</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.quickActionBtn}
                onPress={() => seekTo(0)}
                activeOpacity={0.7}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
              >
                <Ionicons name="reload-outline" size={10} color="#475569" />
                <Text style={styles.quickActionText}>처음</Text>
              </TouchableOpacity>

              {/* A-B 구간 반복 */}
              <TouchableOpacity
                style={[styles.quickActionBtn, loopA !== null && { backgroundColor: '#DBEAFE' }]}
                onPress={() => {
                  setLoopA(currentTime);
                  const enabled = loopB !== null && loopB > currentTime && isLoopActive;
                  setIsLoopActive(enabled);
                  onUpdateAudio?.({ loopStartSec: currentTime, loopEnabled: enabled });
                }}
                accessibilityRole="button"
                accessibilityLabel="구간 반복 A지점 설정"
              >
                <Text style={styles.quickActionText}>A{loopA !== null ? `:${formatSec(loopA)}` : ''}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.quickActionBtn, loopB !== null && { backgroundColor: '#DBEAFE' }]}
                onPress={() => {
                  setLoopB(currentTime);
                  const enabled = loopA !== null && currentTime > loopA && isLoopActive;
                  setIsLoopActive(enabled);
                  onUpdateAudio?.({ loopEndSec: currentTime, loopEnabled: enabled });
                }}
                accessibilityRole="button"
                accessibilityLabel="구간 반복 B지점 설정"
              >
                <Text style={styles.quickActionText}>B{loopB !== null ? `:${formatSec(loopB)}` : ''}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="audio-ab-edit-btn"
                style={[styles.quickActionBtn, isEditingLoopTimes && { backgroundColor: '#DBEAFE' }]}
                onPress={() => {
                  setLoopADraft(formatSec(loopA ?? 0));
                  setLoopBDraft(formatSec(loopB ?? duration));
                  setLoopEditError(null);
                  setIsEditingLoopTimes((v) => !v);
                }}
                accessibilityRole="button"
                accessibilityLabel="A B 구간 시간 직접 수정"
              >
                <Text style={styles.quickActionText}>A·B수정</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.quickActionBtn, isLoopActive && { backgroundColor: '#059669' }]}
                disabled={!hasLoopRegionVisual}
                onPress={() => {
                  const enabled = !isLoopActive;
                  setIsLoopActive(enabled);
                  onUpdateAudio?.({ loopEnabled: enabled });
                }}
                accessibilityRole="button"
                accessibilityLabel="구간 반복 토글"
                accessibilityState={{ checked: isLoopActive, disabled: !hasLoopRegionVisual }}
              >
                <Text style={[styles.quickActionText, isLoopActive && { color: '#FFFFFF' }]}>
                  {isLoopActive ? '반복ON' : '반복'}
                </Text>
              </TouchableOpacity>
              {(loopA !== null || loopB !== null) && (
                <TouchableOpacity
                  style={styles.quickActionBtn}
                  onPress={() => {
                    setLoopA(null);
                    setLoopB(null);
                    setIsLoopActive(false);
                    setIsEditingLoopTimes(false);
                    onUpdateAudio?.({ loopStartSec: undefined, loopEndSec: undefined, loopEnabled: false });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="구간 반복 초기화"
                >
                  <Text style={styles.quickActionText}>구간해제</Text>
                </TouchableOpacity>
              )}

              {/* 오디오 마커 추가 */}
              <TouchableOpacity
                style={styles.quickActionBtn}
                onPress={() => {
                  const newMarker: AudioMarker = {
                    id: `am_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                    timeSec: currentTime,
                    label: `M${audioMarkers.length + 1}`,
                  };
                  const nextMarkers = [...audioMarkers, newMarker];
                  setAudioMarkers(nextMarkers);
                  onUpdateAudio?.({ markers: nextMarkers });
                }}
                accessibilityRole="button"
                accessibilityLabel="현재 위치 오디오 마커 추가"
              >
                <Text style={styles.quickActionText}>+마커</Text>
              </TouchableOpacity>

              {/* 음성 전사 토글 */}
              <TouchableOpacity
                testID="audio-transcript-toggle-btn"
                style={[styles.quickActionBtn, isTranscriptOpen && { backgroundColor: '#EDE9FE', borderColor: '#C4B5FD' }]}
                onPress={() => setIsTranscriptOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="음성 전사 보기 또는 편집"
              >
                <Text style={[styles.quickActionText, isTranscriptOpen && { color: '#6D28D9' }]}>
                  전사{parsedTranscriptLines.length > 0 ? `(${parsedTranscriptLines.length})` : ''}
                </Text>
              </TouchableOpacity>

              {/* Mute Toggle */}
              <TouchableOpacity
                style={[styles.muteBtn, isMuted && styles.muteBtnActive]}
                onPress={toggleMute}
                activeOpacity={0.7}
                hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                accessibilityRole="button"
                accessibilityLabel={isMuted ? '음소거 해제' : '음소거'}
              >
                <Ionicons
                  name={isMuted ? 'volume-mute' : 'volume-medium'}
                  size={12}
                  color={isMuted ? '#EF4444' : '#64748B'}
                />
              </TouchableOpacity>
            </View>
          </View>

          {/* A-B 타임스탬프 직접 편집 행 */}
          {isEditingLoopTimes && (
            <View style={styles.loopEditRow} testID="audio-ab-edit-panel">
              <Text style={styles.loopEditLabel}>A:</Text>
              <TextInput
                testID="audio-loop-a-input"
                value={loopADraft}
                onChangeText={setLoopADraft}
                placeholder="0:00"
                style={styles.loopEditInput}
                accessibilityLabel="구간 시작 A 시간 입력"
              />
              <Text style={styles.loopEditLabel}>B:</Text>
              <TextInput
                testID="audio-loop-b-input"
                value={loopBDraft}
                onChangeText={setLoopBDraft}
                placeholder="0:10"
                style={styles.loopEditInput}
                accessibilityLabel="구간 종료 B 시간 입력"
              />
              <TouchableOpacity
                testID="audio-loop-apply-btn"
                onPress={handleApplyEditableLoopTimes}
                style={styles.loopApplyBtn}
                accessibilityRole="button"
                accessibilityLabel="A B 구간 시간 적용"
              >
                <Text style={styles.loopApplyText}>적용</Text>
              </TouchableOpacity>
              {loopEditError && (
                <Text style={{ fontSize: 10, color: '#DC2626', fontWeight: '700' }}>
                  {loopEditError}
                </Text>
              )}
            </View>
          )}

          {/* 오디오 마커 목록 (이름 편집 + 양방향 시점 점프 + 삭제) */}
          {audioMarkers.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
              {audioMarkers.map((m) => (
                <View
                  key={m.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingLeft: 6,
                    paddingRight: 4,
                    paddingVertical: 2,
                    borderRadius: 5,
                    backgroundColor: '#EFF6FF',
                    borderWidth: 1,
                    borderColor: '#BFDBFE',
                  }}
                >
                  {editingMarkerId === m.id ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                      <TextInput
                        testID={`audio-marker-input-${m.id}`}
                        value={markerLabelDraft}
                        onChangeText={setMarkerLabelDraft}
                        style={styles.markerRenameInput}
                        autoFocus
                        onSubmitEditing={() => {
                          const nextName = markerLabelDraft.trim() || m.label;
                          const nextMarkers = audioMarkers.map((it) =>
                            it.id === m.id ? { ...it, label: nextName } : it
                          );
                          setAudioMarkers(nextMarkers);
                          onUpdateAudio?.({ markers: nextMarkers });
                          setEditingMarkerId(null);
                        }}
                      />
                      <TouchableOpacity
                        onPress={() => {
                          const nextName = markerLabelDraft.trim() || m.label;
                          const nextMarkers = audioMarkers.map((it) =>
                            it.id === m.id ? { ...it, label: nextName } : it
                          );
                          setAudioMarkers(nextMarkers);
                          onUpdateAudio?.({ markers: nextMarkers });
                          setEditingMarkerId(null);
                        }}
                      >
                        <Ionicons name="checkmark" size={11} color="#16A34A" />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <>
                      <TouchableOpacity
                        onPress={() => seekTo(m.timeSec)}
                        accessibilityRole="button"
                        accessibilityLabel={`${m.label} (${formatSec(m.timeSec)}) 위치로 이동`}
                      >
                        <Text style={{ fontSize: 10, fontWeight: '700', color: '#1D4ED8' }}>
                          📍 {m.label} ({formatSec(m.timeSec)})
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        testID={`audio-marker-rename-${m.id}`}
                        onPress={() => {
                          setEditingMarkerId(m.id);
                          setMarkerLabelDraft(m.label);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${m.label} 마커 이름 변경`}
                        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                      >
                        <Ionicons name="pencil-outline" size={10} color="#475569" />
                      </TouchableOpacity>
                      {(onJumpToNoteLocation || (onPressPageBadge && resolvedPageIndex !== undefined)) && (
                        <TouchableOpacity
                          onPress={() => {
                            if (onJumpToNoteLocation) {
                              onJumpToNoteLocation(m.timeSec, resolvedPageIndex);
                            } else if (resolvedPageIndex !== undefined) {
                              onPressPageBadge?.(resolvedPageIndex);
                            }
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`${m.label} 연결 노트 위치로 이동`}
                        >
                          <Text style={{ fontSize: 9.5, fontWeight: '700', color: '#0F766E' }}>↗</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => {
                          const nextMarkers = audioMarkers.filter((item) => item.id !== m.id);
                          setAudioMarkers(nextMarkers);
                          onUpdateAudio?.({ markers: nextMarkers });
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${m.label} 마커 삭제`}
                        hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
                      >
                        <Ionicons name="close" size={11} color="#64748B" />
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              ))}
            </View>
          )}

          {/* 타임스탬프 전사 본문 */}
          {isTranscriptOpen && (
            <View style={styles.transcriptPanel} testID="audio-transcript-panel">
              <View style={styles.transcriptHeader}>
                <View style={styles.transcriptSupportBadge}>
                  <Text style={styles.transcriptSupportText}>
                    {audio.transcript?.trim() ? '전사 저장됨' : '타임스탬프 전사 직접 입력'}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity
                    style={styles.quickActionBtn}
                    onPress={() => setIsEditingTranscript((v) => !v)}
                    accessibilityRole="button"
                    accessibilityLabel="전사 텍스트 직접 편집"
                  >
                    <Text style={styles.quickActionText}>
                      {isEditingTranscript ? '보기' : '편집'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {isEditingTranscript ? (
                <View style={{ gap: 4 }}>
                  <TextInput
                    testID="audio-transcript-input"
                    multiline
                    value={transcriptDraft}
                    onChangeText={setTranscriptDraft}
                    placeholder="[00:05] 핵심 발표 내용을 입력하세요..."
                    placeholderTextColor="#94A3B8"
                    style={styles.transcriptInput}
                  />
                  <TouchableOpacity
                    style={styles.loopApplyBtn}
                    onPress={() => {
                      onUpdateAudio?.({ transcript: transcriptDraft });
                      setIsEditingTranscript(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="전사 내용 저장"
                  >
                    <Text style={styles.loopApplyText}>전사 저장</Text>
                  </TouchableOpacity>
                </View>
              ) : parsedTranscriptLines.length > 0 ? (
                <View style={{ gap: 3 }}>
                  {parsedTranscriptLines.map((line) => (
                    <View key={line.id} style={styles.transcriptLineRow}>
                      {line.timeSec !== null && line.timeLabel ? (
                        <TouchableOpacity
                          onPress={() => seekTo(line.timeSec!)}
                          style={styles.transcriptTimeChip}
                          accessibilityRole="button"
                          accessibilityLabel={`${line.timeLabel} 구간으로 이동`}
                        >
                          <Text style={styles.transcriptTimeText}>{line.timeLabel}</Text>
                        </TouchableOpacity>
                      ) : null}
                      <Text style={styles.transcriptLineText}>{line.text}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={{ fontSize: 10.5, color: '#64748B' }}>
                  저장된 전사가 없습니다. [편집]을 눌러 `[00:10] 메모` 형식으로 기록하세요.
                </Text>
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 6,
    marginVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.08)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
    gap: 5,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 4,
    borderBottomWidth: 0.6,
    borderBottomColor: '#F1F5F9',
    gap: 6,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 5,
    overflow: 'hidden',
  },
  pageBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 0.8,
    borderColor: '#BFDBFE',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  pageBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  recordSeqBadge: {
    backgroundColor: '#F1F5F9',
    borderWidth: 0.8,
    borderColor: '#CBD5E1',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  recordSeqBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#475569',
  },
  titleTouch: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  audioTitleText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E293B',
    flexShrink: 1,
  },
  inlineEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 3,
  },
  inlineTitleInput: {
    flex: 1,
    fontSize: 10.5,
    fontWeight: '600',
    color: '#0F172A',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#3B82F6',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    height: 22,
  },
  editActionBtn: {
    padding: 2.5,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  createdAtText: {
    fontSize: 9,
    color: '#94A3B8',
    fontWeight: '500',
  },
  topPlayerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  playBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 2,
    elevation: 2,
  },
  waveformContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 26,
    paddingVertical: 2,
  },
  waveformBar: {
    width: 2.5,
    borderRadius: 1.5,
  },
  speedBtn: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 0.8,
    borderColor: '#E2E8F0',
  },
  speedBtnActive: {
    backgroundColor: '#EFF6FF',
    borderColor: '#93C5FD',
  },
  speedBtnText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#64748B',
  },
  speedBtnTextActive: {
    color: '#2563EB',
  },
  deleteBtn: {
    padding: 2,
  },
  quickControlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 3,
    borderTopWidth: 0.6,
    borderTopColor: '#F8FAFC',
  },
  timeText: {
    fontSize: 9,
    color: '#64748B',
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  quickSeekGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  quickActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2.5,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 0.6,
    borderColor: '#E2E8F0',
  },
  quickActionText: {
    fontSize: 8.5,
    fontWeight: '600',
    color: '#475569',
  },
  muteBtn: {
    padding: 2.5,
    borderRadius: 4,
  },
  muteBtnActive: {
    backgroundColor: '#FEE2E2',
  },
  miniPlayBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandToggleBtn: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: '#F1F5F9',
    borderWidth: 0.6,
    borderColor: '#CBD5E1',
  },
  expandToggleText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#475569',
  },
  pinJumpRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  pinJumpChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#FEF3C7',
    borderWidth: 0.8,
    borderColor: '#FCD34D',
  },
  pinJumpChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#92400E',
  },
  pinReturnChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 0.8,
    borderColor: '#A7F3D0',
  },
  pinReturnChipText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#047857',
  },
  loopEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 6,
    backgroundColor: '#F8FAFC',
    borderRadius: 6,
    borderWidth: 0.8,
    borderColor: '#CBD5E1',
  },
  loopEditLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#334155',
  },
  loopEditInput: {
    width: 48,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#93C5FD',
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    fontSize: 10.5,
    color: '#0F172A',
    textAlign: 'center',
  },
  loopApplyBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    backgroundColor: '#2563EB',
  },
  loopApplyText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  markerRenameInput: {
    width: 68,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderWidth: 1,
    borderColor: '#3B82F6',
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
    fontSize: 10,
    color: '#0F172A',
  },
  transcriptPanel: {
    marginTop: 4,
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  transcriptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  transcriptSupportBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: '#EDE9FE',
  },
  transcriptSupportText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#5B21B6',
  },
  transcriptInput: {
    minHeight: 54,
    padding: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    fontSize: 11,
    color: '#0F172A',
    textAlignVertical: 'top',
  },
  transcriptLineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  transcriptTimeChip: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: '#DBEAFE',
  },
  transcriptTimeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#1D4ED8',
    fontVariant: ['tabular-nums'],
  },
  transcriptLineText: {
    flex: 1,
    fontSize: 11,
    color: '#334155',
    lineHeight: 16,
  },
});
