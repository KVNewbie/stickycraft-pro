import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Platform,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AudioNote } from '../types/note';
import {
  ActiveRecordingSession,
  isValidPlayableAudioUri,
  startAudioRecording,
} from '../utils/audioRecorder';
import { UI_MESSAGES } from '../constants/uiMessages';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

interface VoiceNoteModalProps {
  visible: boolean;
  onClose: () => void;
  onSaveAudio: (audio: AudioNote) => void;
}

export const VoiceNoteModal: React.FC<VoiceNoteModalProps> = ({
  visible,
  onClose,
  onSaveAudio,
}) => {
  type VoicePhase = 'idle' | 'requesting_permission' | 'recording' | 'saving' | 'recorded' | 'error';
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [isRecording, setIsRecording] = useState(false);
  const [recordedUri, setRecordedUri] = useState<string | null>(null);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [timerSec, setTimerSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showClosePrompt, setShowClosePrompt] = useState(false);
  const timerSecRef = useRef(0);
  const recordingStartMsRef = useRef(0);

  const sessionRef = useRef<ActiveRecordingSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerIntervalRef = useRef<any>(null);

  const handleRequestCloseModal = () => {
    if (isRecording || Boolean(recordedUri) || phase === 'requesting_permission') {
      setShowClosePrompt(true);
      return;
    }
    onClose();
  };

  useWebEscapeKey(visible, handleRequestCloseModal);

  useEffect(() => {
    if (!visible) {
      handleReset();
    }
    return () => {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      abortRef.current?.abort();
      sessionRef.current?.cancel();
      sessionRef.current = null;
    };
  }, [visible]);

  const handleReset = () => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (sessionRef.current) {
      sessionRef.current.cancel();
      sessionRef.current = null;
    }
    setPhase('idle');
    setIsRecording(false);
    setRecordedUri(null);
    setRecordedDuration(0);
    setTimerSec(0);
    setErrorMsg(null);
    setShowClosePrompt(false);
    timerSecRef.current = 0;
    recordingStartMsRef.current = 0;
  };

  const startRecording = async () => {
    setErrorMsg(null);
    setRecordedUri(null);
    setShowClosePrompt(false);
    setPhase('requesting_permission');
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const session = await startAudioRecording(controller.signal);
      if (controller.signal.aborted) {
        session.cancel();
        return;
      }
      sessionRef.current = session;
      recordingStartMsRef.current = Date.now();
      setPhase('recording');
      setIsRecording(true);
      setTimerSec(0);
      timerSecRef.current = 0;

      timerIntervalRef.current = setInterval(() => {
        const elapsed = Math.max(0, Math.floor((Date.now() - recordingStartMsRef.current) / 1000));
        if (elapsed !== timerSecRef.current) {
          timerSecRef.current = elapsed;
          setTimerSec(elapsed);
        }
      }, 250);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : UI_MESSAGES.AUDIO_RECORD_START_FAILED;
      setPhase('error');
      setErrorMsg(msg);
      if (Platform.OS !== 'web') {
        Alert.alert('음성 녹음 안내', msg);
      }
    }
  };

  const stopRecording = async (): Promise<{ uri: string; duration: number } | null> => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    setIsRecording(false);
    setPhase('saving');

    const active = sessionRef.current;
    sessionRef.current = null;
    if (!active) {
      setPhase('idle');
      return null;
    }

    try {
      const res = await active.stop();
      if (!isValidPlayableAudioUri(res.uri)) {
        setPhase('error');
        setErrorMsg(UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED);
        return null;
      }
      const dur = Math.max(1, timerSecRef.current || res.durationSec);
      setRecordedUri(res.uri);
      setRecordedDuration(dur);
      setPhase('recorded');
      return { uri: res.uri, duration: dur };
    } catch (err) {
      setPhase('error');
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : UI_MESSAGES.AUDIO_RECORD_SAVE_FAILED
      );
      return null;
    }
  };

  const handleSave = () => {
    if (!recordedUri || !isValidPlayableAudioUri(recordedUri)) return;
    const finalDuration = Math.max(1, recordedDuration || timerSecRef.current);
    const nowStr = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    const audioItem: AudioNote = {
      id: 'audio_' + Date.now(),
      uri: recordedUri,
      duration: finalDuration,
      createdAt: Date.now(),
      title: `녹음 (${nowStr})`,
    };

    onSaveAudio(audioItem);
    onClose();
  };

  const handleSaveAndClose = async () => {
    setShowClosePrompt(false);
    let uriToSave = recordedUri;
    let durToSave = Math.max(1, recordedDuration || timerSecRef.current);
    if (isRecording) {
      const stopped = await stopRecording();
      if (!stopped) return;
      uriToSave = stopped.uri;
      durToSave = stopped.duration;
    }
    if (!uriToSave || !isValidPlayableAudioUri(uriToSave)) {
      onClose();
      return;
    }
    const nowStr = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    onSaveAudio({
      id: 'audio_' + Date.now(),
      uri: uriToSave,
      duration: durToSave,
      createdAt: Date.now(),
      title: `녹음 (${nowStr})`,
    });
    onClose();
  };

  const handleDiscardAndClose = () => {
    handleReset();
    onClose();
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  };

  if (!visible) return null;

  const phaseBadgeLabel =
    phase === 'requesting_permission'
      ? '권한 대기'
      : phase === 'recording'
      ? '녹음 중'
      : phase === 'saving'
      ? '저장 중'
      : phase === 'recorded'
      ? '녹음 완료'
      : phase === 'error'
      ? '오류'
      : '준비됨';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleRequestCloseModal}
    >
      <View style={styles.overlay}>
        <View style={styles.container} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.titleWrap}>
              <View style={styles.iconCircle}>
                <Ionicons name="mic" size={18} color="#2563EB" />
              </View>
              <View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.title}>Noteshelf & Jnotes 음성 녹음</Text>
                  <View
                    testID="voice-modal-phase-badge"
                    style={[
                      styles.phaseBadge,
                      phase === 'recording' && { backgroundColor: '#FEE2E2' },
                      phase === 'requesting_permission' && { backgroundColor: '#DBEAFE' },
                      phase === 'saving' && { backgroundColor: '#FEF3C7' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.phaseBadgeText,
                        phase === 'recording' && { color: '#DC2626' },
                        phase === 'requesting_permission' && { color: '#1D4ED8' },
                        phase === 'saving' && { color: '#B45309' },
                      ]}
                    >
                      {phaseBadgeLabel}
                    </Text>
                  </View>
                </View>
                <Text style={styles.subtitle}>
                  회의, 강의, 순간의 생각을 목소리로 생생하게 기록하세요!
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleRequestCloseModal}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="음성 녹음 닫기"
            >
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* Recorder Center Stage */}
          <View style={styles.stage}>
            <View
              style={[
                styles.micWaveCircle,
                isRecording && styles.micWaveCircleActive,
              ]}
            >
              <TouchableOpacity
                testID="record-button"
                disabled={phase === 'requesting_permission' || phase === 'saving'}
                style={[
                  styles.recordBtn,
                  isRecording && styles.recordBtnActive,
                  (phase === 'requesting_permission' || phase === 'saving') && { opacity: 0.65 },
                ]}
                onPress={isRecording ? () => void stopRecording() : () => void startRecording()}
                activeOpacity={0.8}
              >
                <Ionicons
                  name={isRecording ? 'stop' : 'mic'}
                  size={36}
                  color="#FFFFFF"
                />
              </TouchableOpacity>
            </View>

            {/* Timer Display (fixed-width tabular-nums) */}
            <Text
              testID="voice-modal-timer"
              style={[
                styles.timerText,
                isRecording && styles.timerTextRecording,
              ]}
            >
              {formatTimer(timerSec)}
            </Text>

            <Text style={styles.statusGuide}>
              {errorMsg
                ? `⚠️ ${errorMsg}`
                : phase === 'requesting_permission'
                ? '마이크 권한 확인 중입니다… (권한 대기)'
                : phase === 'saving'
                ? '녹음 파일을 저장하는 중입니다… (저장 중)'
                : isRecording
                ? '🔴 음성을 녹음하는 중입니다... (탭하여 정지)'
                : recordedUri
                ? '✨ 녹음이 완료되었습니다! 아래 버튼을 눌러 메모에 첨부하세요.'
                : '마이크 버튼을 탭하여 녹음을 시작하세요'}
            </Text>
          </View>

          {/* Close Confirmation Prompt */}
          {showClosePrompt && (
            <View style={styles.closeConfirmBox} testID="voice-close-confirm-modal">
              <Text style={styles.closeConfirmTitle}>
                {isRecording ? '녹음이 진행 중입니다. 닫기 전에 선택하세요.' : '저장하지 않은 녹음이 있습니다.'}
              </Text>
              <View style={styles.closeConfirmActions}>
                <TouchableOpacity
                  style={styles.closeConfirmPrimary}
                  onPress={() => void handleSaveAndClose()}
                  accessibilityRole="button"
                  accessibilityLabel="저장하고 닫기"
                >
                  <Text style={styles.closeConfirmPrimaryText}>저장하고 닫기</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeConfirmSecondary}
                  onPress={() => setShowClosePrompt(false)}
                  accessibilityRole="button"
                  accessibilityLabel="계속 녹음"
                >
                  <Text style={styles.closeConfirmSecondaryText}>계속 녹음</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.closeConfirmDanger}
                  onPress={handleDiscardAndClose}
                  accessibilityRole="button"
                  accessibilityLabel="녹음 버리기"
                >
                  <Text style={styles.closeConfirmDangerText}>녹음 버리기</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Action Buttons */}
          <View style={styles.footer}>
            <TouchableOpacity onPress={handleRequestCloseModal} style={styles.cancelBtn}>
              <Text style={styles.cancelBtnText}>취소</Text>
            </TouchableOpacity>

            <TouchableOpacity
              testID="attach-audio-button"
              onPress={handleSave}
              disabled={!recordedUri || phase === 'saving'}
              style={[
                styles.attachBtn,
                (!recordedUri || phase === 'saving') && styles.attachBtnDisabled,
              ]}
              activeOpacity={0.85}
            >
              <Ionicons name="checkmark-circle" size={17} color="#FFFFFF" />
              <Text style={styles.attachBtnText}>스티커 메모에 음성 첨부</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  stage: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  micWaveCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  micWaveCircleActive: {
    backgroundColor: '#FEE2E2',
    borderWidth: 3,
    borderColor: '#EF4444',
  },
  recordBtn: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  recordBtnActive: {
    backgroundColor: '#DC2626',
    shadowColor: '#DC2626',
  },
  timerText: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0F172A',
    fontVariant: ['tabular-nums'],
    marginBottom: 8,
  },
  timerTextRecording: {
    color: '#DC2626',
  },
  statusGuide: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 18,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  attachBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#2563EB',
  },
  attachBtnDisabled: {
    backgroundColor: '#94A3B8',
    opacity: 0.5,
  },
  attachBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  phaseBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#F1F5F9',
  },
  phaseBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#475569',
  },
  closeConfirmBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 12,
    gap: 8,
    marginBottom: 4,
  },
  closeConfirmTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeConfirmActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  closeConfirmPrimary: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#2563EB',
  },
  closeConfirmPrimaryText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  closeConfirmSecondary: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  closeConfirmSecondaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  closeConfirmDanger: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#FEE2E2',
  },
  closeConfirmDangerText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
});
