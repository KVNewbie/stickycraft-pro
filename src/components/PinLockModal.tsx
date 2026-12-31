import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNoteStore } from '../store/useNoteStore';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

const PIN_MAX_ATTEMPTS = 5;
const PIN_COOLDOWN_MS = 15_000;

export const PinLockModal: React.FC = () => {
  const isLockModalOpen = useNoteStore((s) => s.isLockModalOpen);
  const lockTargetNote = useNoteStore((s) => s.lockTargetNote);
  const masterPin = useNoteStore((s) => s.masterPin);
  const { closeLockModal, setMasterPin } = useNoteStore.getState();

  const [inputPin, setInputPin] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [setupStep, setSetupStep] = useState<'enter' | 'create' | 'confirm'>('enter');
  const [tempFirstPin, setTempFirstPin] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntilMs, setCooldownUntilMs] = useState<number | null>(null);
  const [cooldownRemainingSec, setCooldownRemainingSec] = useState(0);

  const isLockedOut = cooldownRemainingSec > 0;
  const cooldownUntilRef = useRef<number | null>(null);
  cooldownUntilRef.current = cooldownUntilMs;

  useEffect(() => {
    if (cooldownUntilMs === null) {
      setCooldownRemainingSec(0);
      return;
    }
    const updateCountdown = () => {
      const remainingMs = cooldownUntilMs - Date.now();
      if (remainingMs <= 0) {
        setCooldownUntilMs(null);
        setCooldownRemainingSec(0);
        setFailedAttempts(0);
        setErrorMessage('');
        return false;
      }
      const secs = Math.ceil(remainingMs / 1000);
      setCooldownRemainingSec(secs);
      setErrorMessage(`비밀번호를 ${PIN_MAX_ATTEMPTS}회 잘못 입력했습니다. ${secs}초 후 다시 시도해주세요.`);
      return true;
    };
    if (!updateCountdown()) return;
    const timer = setInterval(updateCountdown, 500);
    return () => clearInterval(timer);
  }, [cooldownUntilMs]);

  // 예약된 PIN 검증 타이머 및 세션 관리 (창 닫기·대상 메모 변경·백스페이스 시 지연 검증 즉시 무효화)
  const verifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionIdRef = useRef(0);
  const targetNoteId = lockTargetNote?.id ?? null;

  const cancelScheduledVerification = useCallback(() => {
    if (verifyTimerRef.current !== null) {
      clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }
  }, []);

  const handleCloseModal = useCallback(() => {
    sessionIdRef.current += 1;
    cancelScheduledVerification();
    setInputPin('');
    setErrorMessage('');
    setTempFirstPin('');
    closeLockModal();
  }, [cancelScheduledVerification, closeLockModal]);

  // Reset state and cancel any pending verification on open/close or target note change
  useEffect(() => {
    sessionIdRef.current += 1;
    cancelScheduledVerification();
    const activeCooldown =
      cooldownUntilRef.current !== null && cooldownUntilRef.current > Date.now();

    if (isLockModalOpen) {
      setInputPin('');
      if (!activeCooldown) {
        setErrorMessage('');
      }
      setTempFirstPin('');
      if (!masterPin && (!lockTargetNote || !lockTargetNote.lockPin)) {
        setSetupStep('create');
      } else {
        setSetupStep('enter');
      }
    } else {
      setInputPin('');
      if (!activeCooldown) {
        setErrorMessage('');
      }
      setTempFirstPin('');
    }

    return () => {
      cancelScheduledVerification();
    };
  }, [isLockModalOpen, targetNoteId, masterPin, cancelScheduledVerification]);

  const targetPin = lockTargetNote?.lockPin || masterPin;

  const handleCompletePin = useCallback(
    (pin: string, expectedSession: number, expectedTargetId: string | null) => {
      const liveState = useNoteStore.getState();
      if (!liveState.isLockModalOpen) return;
      if (sessionIdRef.current !== expectedSession) return;
      if ((liveState.lockTargetNote?.id ?? null) !== expectedTargetId) return;
      if (cooldownUntilRef.current !== null && cooldownUntilRef.current > Date.now()) {
        setInputPin('');
        return;
      }

      if (setupStep === 'create') {
        setTempFirstPin(pin);
        setInputPin('');
        setSetupStep('confirm');
      } else if (setupStep === 'confirm') {
        if (pin === tempFirstPin) {
          setMasterPin(pin);
          setFailedAttempts(0);
          setCooldownUntilMs(null);
          const cb = useNoteStore.getState().lockCallback;
          sessionIdRef.current += 1;
          cancelScheduledVerification();
          closeLockModal();
          if (cb) cb();
        } else {
          setErrorMessage('비밀번호가 일치하지 않습니다. 다시 입력해주세요.');
          setInputPin('');
          setSetupStep('create');
        }
      } else {
        // 'enter' mode
        const effectiveTargetPin =
          liveState.lockTargetNote?.lockPin || liveState.masterPin || targetPin;
        if (pin === effectiveTargetPin) {
          setFailedAttempts(0);
          setCooldownUntilMs(null);
          const cb = liveState.lockCallback;
          sessionIdRef.current += 1;
          cancelScheduledVerification();
          closeLockModal();
          if (cb) cb();
        } else {
          setFailedAttempts((prev) => {
            const nextAttempts = prev + 1;
            if (nextAttempts >= PIN_MAX_ATTEMPTS) {
              const until = Date.now() + PIN_COOLDOWN_MS;
              const secs = Math.ceil(PIN_COOLDOWN_MS / 1000);
              setCooldownUntilMs(until);
              setCooldownRemainingSec(secs);
              setErrorMessage(
                `비밀번호를 ${PIN_MAX_ATTEMPTS}회 잘못 입력했습니다. ${secs}초 후 다시 시도해주세요.`
              );
              return nextAttempts;
            }
            setErrorMessage(
              `비밀번호가 틀렸습니다. (${nextAttempts}/${PIN_MAX_ATTEMPTS}회 오류)`
            );
            return nextAttempts;
          });
          setInputPin('');
        }
      }
    },
    [setupStep, tempFirstPin, targetPin, setMasterPin, cancelScheduledVerification, closeLockModal]
  );

  const handleCompletePinRef = useRef(handleCompletePin);
  handleCompletePinRef.current = handleCompletePin;

  const schedulePinVerification = useCallback(
    (pin: string, delayMs: number) => {
      cancelScheduledVerification();
      const expectedSession = sessionIdRef.current;
      const expectedTargetId = useNoteStore.getState().lockTargetNote?.id ?? null;
      verifyTimerRef.current = setTimeout(() => {
        verifyTimerRef.current = null;
        handleCompletePinRef.current(pin, expectedSession, expectedTargetId);
      }, delayMs);
    },
    [cancelScheduledVerification]
  );

  useWebEscapeKey(isLockModalOpen, handleCloseModal);

  // 데스크톱/웹 물리 키보드 숫자(0~9), Backspace 지원 (Escape는 공통 스택으로 최상단 우선 처리)
  useEffect(() => {
    if (!isLockModalOpen || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (cooldownUntilRef.current !== null && cooldownUntilRef.current > Date.now()) {
        if (e.key === 'Backspace' || /^[0-9]$/.test(e.key)) {
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        sessionIdRef.current += 1;
        cancelScheduledVerification();
        setInputPin((prev) => prev.slice(0, -1));
        setErrorMessage('');
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setInputPin((prev) => {
          if (prev.length >= 4) return prev;
          const next = prev + e.key;
          setErrorMessage('');
          if (next.length === 4) {
            schedulePinVerification(next, 120);
          }
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLockModalOpen, handleCloseModal, cancelScheduledVerification, schedulePinVerification]);

  if (!isLockModalOpen) {
    return null;
  }

  const handleKeyPress = (num: string) => {
    if (isLockedOut || (cooldownUntilRef.current !== null && cooldownUntilRef.current > Date.now())) {
      return;
    }
    if (inputPin.length >= 4) return;
    const nextPin = inputPin + num;
    setInputPin(nextPin);
    setErrorMessage('');

    if (nextPin.length === 4) {
      schedulePinVerification(nextPin, 150);
    }
  };

  const handleDelete = () => {
    if (isLockedOut) return;
    sessionIdRef.current += 1;
    cancelScheduledVerification();
    if (inputPin.length > 0) {
      setInputPin(inputPin.slice(0, -1));
      setErrorMessage('');
    }
  };

  const handleClear = () => {
    if (isLockedOut) return;
    sessionIdRef.current += 1;
    cancelScheduledVerification();
    setInputPin('');
    setErrorMessage('');
  };

  const getTitle = () => {
    if (setupStep === 'create') return '마스터 PIN 4자리 설정';
    if (setupStep === 'confirm') return 'PIN 번호 재입력 확인';
    return '비밀번호를 입력하세요';
  };

  const getSubDesc = () => {
    if (setupStep === 'create') return '잠긴 메모를 안전하게 보관할 4자리 비밀번호를 입력해주세요.';
    if (setupStep === 'confirm') return '확인을 위해 동일한 번호를 한 번 더 입력해주세요.';
    return '비밀번호로 보호된 메모의 잠금을 해제합니다.';
  };

  return (
    <Modal
      visible={isLockModalOpen}
      transparent
      animationType="fade"
      onRequestClose={handleCloseModal}
    >
      <View style={styles.overlay}>
        <View
          style={styles.card}
          accessibilityViewIsModal
          accessibilityLabel={getTitle()}
          role="dialog"
          aria-modal={true}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.lockIconWrap}>
              <Ionicons name="lock-closed" size={28} color="#2563EB" />
            </View>
            <TouchableOpacity
              onPress={handleCloseModal}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="잠금 해제 취소"
            >
              <Ionicons name="close" size={22} color="#64748B" />
            </TouchableOpacity>
          </View>

          <Text style={styles.title}>{getTitle()}</Text>
          <Text style={styles.subtitle}>{getSubDesc()}</Text>

          {/* Dots Display */}
          <View
            style={styles.dotsRow}
            accessible
            accessibilityRole="text"
            accessibilityLiveRegion="polite"
            accessibilityLabel={`PIN 4자리 중 ${inputPin.length}자리 입력됨`}
          >
            {[0, 1, 2, 3].map((idx) => {
              const isFilled = inputPin.length > idx;
              return (
                <View
                  key={idx}
                  style={[
                    styles.dot,
                    isFilled && styles.dotFilled,
                    errorMessage ? styles.dotError : null,
                  ]}
                />
              );
            })}
          </View>

          {/* Error Message */}
          {errorMessage ? (
            <Text style={styles.errorText} accessibilityRole="alert">
              {errorMessage}
            </Text>
          ) : (
            <View style={{ height: 20 }} />
          )}

          {/* Keypad */}
          <View style={styles.keypad}>
            {[
              ['1', '2', '3'],
              ['4', '5', '6'],
              ['7', '8', '9'],
              ['C', '0', '⌫'],
            ].map((row, rowIdx) => (
              <View key={rowIdx} style={styles.keypadRow}>
                {row.map((btn) => {
                  const isSpecial = btn === 'C' || btn === '⌫';
                  const keyA11yLabel =
                    btn === 'C' ? '전체 지우기' : btn === '⌫' ? '한 글자 지우기' : `${btn}`;
                  return (
                    <TouchableOpacity
                      key={btn}
                      style={[
                        styles.keyBtn,
                        isSpecial && styles.specialKeyBtn,
                        isLockedOut && { opacity: 0.45 },
                      ]}
                      disabled={isLockedOut}
                      onPress={() => {
                        if (btn === 'C') handleClear();
                        else if (btn === '⌫') handleDelete();
                        else handleKeyPress(btn);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={keyA11yLabel}
                      accessibilityState={{ disabled: isLockedOut }}
                      activeOpacity={0.7}
                    >
                      {btn === '⌫' ? (
                        <Ionicons name="backspace-outline" size={24} color="#64748B" />
                      ) : (
                        <Text style={[styles.keyText, isSpecial && styles.specialKeyText]}>
                          {btn}
                        </Text>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
          </View>

          {/* Lock Scope Policy Summary */}
          <View style={styles.scopeCard}>
            <Text style={styles.scopeHeading}>잠금 보호 적용 범위</Text>
            <View style={styles.scopeRow}>
              <Text style={styles.scopeBadge}>화면 접근 제한</Text>
              <Text style={styles.scopeDesc}>
                홈·검색·달력·위젯·공유·복원 미리보기에서 잠긴 메모와 연결된 발췌 제목·본문을 가리고 열람·공유 시 PIN을 확인합니다.
              </Text>
            </View>
            <View style={styles.scopeRow}>
              <Text style={styles.scopeBadge}>기기 저장 데이터</Text>
              <Text style={styles.scopeDesc}>
                마스터 PIN은 일반 앱 저장소에 기록되어 화면 접근을 제한하며, 기기 내부 파일 자체를 별도 암호화하지는 않습니다.
              </Text>
            </View>
            <View style={styles.scopeRow}>
              <Text style={styles.scopeBadge}>알림 미리보기 숨김</Text>
              <Text style={styles.scopeDesc}>
                리마인더·상단 배너·OS 알림에 잠긴 메모 제목과 본문 미리보기를 표시하지 않습니다.
              </Text>
            </View>
            <View style={styles.scopeRow}>
              <Text style={styles.scopeBadge}>내보낸 백업 보호</Text>
              <Text style={styles.scopeDesc}>
                내보내기·자동 백업에서 PIN 평문(lockPin)을 제외하고 잠금 상태와 로컬 마스터 PIN을 유지합니다.
              </Text>
            </View>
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
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '92%',
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 20,
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  lockIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 6,
  },
  subtitle: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 12,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 16,
    marginVertical: 8,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    backgroundColor: 'transparent',
  },
  dotFilled: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  dotError: {
    borderColor: '#EF4444',
    backgroundColor: '#EF4444',
  },
  errorText: {
    fontSize: 12,
    color: '#EF4444',
    fontWeight: '600',
    height: 20,
    marginTop: 2,
    textAlign: 'center',
  },
  keypad: {
    width: '100%',
    gap: 10,
    marginTop: 10,
  },
  keypadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  keyBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  specialKeyBtn: {
    backgroundColor: '#F1F5F9',
  },
  keyText: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1E293B',
  },
  specialKeyText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#64748B',
  },
  scopeCard: {
    width: '100%',
    marginTop: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 5,
  },
  scopeHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 2,
  },
  scopeRow: {
    gap: 2,
  },
  scopeBadge: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1D4ED8',
  },
  scopeDesc: {
    fontSize: 10.5,
    lineHeight: 14,
    color: '#475569',
  },
});
