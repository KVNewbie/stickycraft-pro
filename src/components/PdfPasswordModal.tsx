import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Platform,
} from 'react-native';
import { AlertCircle, Check, Eye, EyeOff, Lock, X } from 'lucide-react-native';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

export interface PdfPasswordModalProps {
  visible: boolean;
  fileName: string;
  isIncorrectPassword?: boolean;
  isLoading?: boolean;
  errorMessage?: string | null;
  onSubmit: (password: string) => void;
  onCancel: () => void;
  onPickAnotherFile?: () => void;
}

export const PdfPasswordModal: React.FC<PdfPasswordModalProps> = React.memo(
  ({
    visible,
    fileName,
    isIncorrectPassword = false,
    isLoading = false,
    errorMessage,
    onSubmit,
    onCancel,
    onPickAnotherFile,
  }) => {
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const inputRef = useRef<TextInput | null>(null);

    useEffect(() => {
      if (!visible) {
        setPassword('');
        setShowPassword(false);
      }
    }, [visible]);

    useEffect(() => {
      if (visible && !isLoading && (isIncorrectPassword || Boolean(errorMessage))) {
        setPassword('');
        const timer = setTimeout(() => {
          inputRef.current?.focus();
        }, 40);
        return () => clearTimeout(timer);
      }
      return undefined;
    }, [visible, isLoading, isIncorrectPassword, errorMessage]);

    useWebEscapeKey(visible, onCancel);

    const handleConfirm = () => {
      if (!password.trim() || isLoading) return;
      onSubmit(password);
    };

    return (
      <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onCancel}>
          <View
            style={styles.card}
            accessibilityViewIsModal
            role="dialog"
            aria-modal={true}
            onStartShouldSetResponder={() => true}
            {...(Platform.OS === 'web'
              ? ({ onClick: (e: any) => e.stopPropagation() } as any)
              : {})}
          >
            <View style={styles.header}>
              <View style={styles.titleRow}>
                <Lock size={18} color="#DC2626" />
                <Text style={styles.title}>암호로 보호된 PDF 열기</Text>
              </View>
              <TouchableOpacity
                onPress={onCancel}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel="비밀번호 입력 닫기"
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.desc}>
              <Text style={styles.fileName}>{fileName}</Text> 문서를 열고 원본 내용을 표시하려면
              PDF 비밀번호를 입력해 주세요.
            </Text>

            {(errorMessage || isIncorrectPassword) && (
              <View style={styles.alertBox} accessibilityRole="alert">
                <AlertCircle size={15} color="#DC2626" />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.alertText}>
                    {errorMessage || '비밀번호가 올바르지 않습니다. 다시 확인해 주세요.'}
                  </Text>
                  <Text style={{ fontSize: 11, color: '#991B1B' }}>
                    선택한 파일({fileName})은 유지됩니다. 비밀번호만 다시 입력해 바로 재시도하세요.
                  </Text>
                </View>
              </View>
            )}

            <View style={{ gap: 6 }}>
              <Text style={styles.label}>PDF 비밀번호</Text>
              <View style={styles.inputRow}>
                <TextInput
                  ref={inputRef}
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  placeholder={
                    isIncorrectPassword
                      ? '비밀번호 재입력 (파일 유지됨)...'
                      : 'PDF 암호 입력...'
                  }
                  placeholderTextColor="#94A3B8"
                  secureTextEntry={!showPassword}
                  autoFocus
                  accessibilityLabel="PDF 비밀번호"
                  onSubmitEditing={handleConfirm}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((prev) => !prev)}
                  style={styles.eyeBtn}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                >
                  {showPassword ? (
                    <EyeOff size={15} color="#475569" />
                  ) : (
                    <Eye size={15} color="#475569" />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.footer}>
              {onPickAnotherFile && (
                <TouchableOpacity
                  onPress={onPickAnotherFile}
                  style={styles.cancelBtn}
                  accessibilityRole="button"
                  accessibilityLabel="다른 PDF 파일 선택"
                >
                  <Text style={styles.cancelBtnText}>다른 파일</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={onCancel} style={styles.cancelBtn} accessibilityRole="button">
                <Text style={styles.cancelBtnText}>취소</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirm}
                disabled={!password.trim() || isLoading}
                style={[styles.primaryBtn, (!password.trim() || isLoading) && { opacity: 0.45 }]}
                accessibilityRole="button"
                accessibilityLabel="잠금 해제하고 PDF 열기"
              >
                <Check size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  {isLoading ? '해제 중...' : '잠금 해제'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    );
  }
);

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.62)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
  },
  desc: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
  },
  fileName: {
    fontWeight: '800',
    color: '#0F172A',
  },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  alertText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#991B1B',
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  input: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    color: '#0F172A',
  },
  eyeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
