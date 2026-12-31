import React from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import {
  AlertTriangle,
  FileText,
  Lock,
  Trash2,
  RotateCcw,
  X,
  ChevronRight,
} from 'lucide-react-native';
import { useNoteStore } from '../store/useNoteStore';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

export const PdfLinkIssueModal: React.FC = () => {
  const pdfLinkIssue = useNoteStore((s) => s.pdfLinkIssue);
  const clearPdfLinkIssue = useNoteStore((s) => s.clearPdfLinkIssue);
  const openPdfLinkCandidate = useNoteStore((s) => s.openPdfLinkCandidate);
  const restoreNote = useNoteStore((s) => s.restoreNote);
  const openTrashModal = useNoteStore((s) => s.openTrashModal);
  const openPdfSourceLink = useNoteStore((s) => s.openPdfSourceLink);

  useWebEscapeKey(Boolean(pdfLinkIssue), clearPdfLinkIssue);

  if (!pdfLinkIssue) return null;

  const isAmbiguous = pdfLinkIssue.status === 'ambiguous';
  const isInTrash = pdfLinkIssue.status === 'in_trash';

  return (
    <Modal
      visible={true}
      transparent
      animationType="fade"
      onRequestClose={clearPdfLinkIssue}
    >
      <View style={styles.overlay}>
        <View style={styles.card} accessibilityViewIsModal role="dialog" aria-modal={true}>
          <View style={styles.header}>
            <View
              style={[
                styles.iconCircle,
                isInTrash
                  ? { backgroundColor: '#FEF2F2' }
                  : { backgroundColor: '#FFFBEB' },
              ]}
            >
              {isInTrash ? (
                <Trash2 size={20} color="#DC2626" />
              ) : (
                <AlertTriangle size={20} color="#D97706" />
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {isAmbiguous
                  ? '같은 이름의 PDF가 여러 개 있습니다'
                  : isInTrash
                  ? '원본 PDF가 휴지통에 있습니다'
                  : '원본 PDF 연결이 끊어졌습니다'}
              </Text>
              <Text style={styles.docName} numberOfLines={1}>
                참조 문서: {pdfLinkIssue.docTitle}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={clearPdfLinkIssue}
              accessibilityRole="button"
              accessibilityLabel="원문 연결 안내 닫기"
            >
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          <Text style={styles.message}>{pdfLinkIssue.message}</Text>

          {isAmbiguous && pdfLinkIssue.candidates.length > 0 && (
            <ScrollView style={styles.candidateList} nestedScrollEnabled>
              {pdfLinkIssue.candidates.map((cand) => {
                const pageCount = cand.pdfPages?.length || cand.totalPages || 1;
                const dateLabel = new Date(cand.updatedAt).toLocaleDateString('ko-KR', {
                  month: 'short',
                  day: 'numeric',
                });
                return (
                  <TouchableOpacity
                    key={cand.id}
                    style={styles.candidateItem}
                    onPress={() => openPdfLinkCandidate(cand, pdfLinkIssue.link)}
                    accessibilityRole="button"
                    accessibilityLabel={`${cand.title || cand.pdfName || 'PDF 문서'} 열기`}
                  >
                    <View style={styles.candidateIcon}>
                      {cand.isLocked ? (
                        <Lock size={15} color="#EF4444" />
                      ) : (
                        <FileText size={15} color="#2563EB" />
                      )}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.candidateTitle} numberOfLines={1}>
                        {cand.title || cand.pdfName || 'PDF 문서'}
                      </Text>
                      <Text style={styles.candidateMeta}>
                        {pageCount}쪽 · 최근 수정 {dateLabel}
                        {cand.isLocked ? ' · 🔒 잠금' : ''}
                      </Text>
                    </View>
                    <ChevronRight size={16} color="#94A3B8" />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <View style={styles.footer}>
            {isInTrash && pdfLinkIssue.trashedNote && (
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => {
                  const target = pdfLinkIssue.trashedNote!;
                  const link = pdfLinkIssue.link;
                  restoreNote(target.id);
                  clearPdfLinkIssue();
                  openPdfSourceLink(link);
                }}
                accessibilityRole="button"
                accessibilityLabel="원본 PDF 복원 후 열기"
              >
                <RotateCcw size={14} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>복원 후 원문 열기</Text>
              </TouchableOpacity>
            )}
            {isInTrash && (
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => {
                  clearPdfLinkIssue();
                  openTrashModal('trash');
                }}
                accessibilityRole="button"
                accessibilityLabel="휴지통 열기"
              >
                <Text style={styles.secondaryBtnText}>휴지통 보기</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={clearPdfLinkIssue}
              accessibilityRole="button"
              accessibilityLabel="확인"
            >
              <Text style={styles.secondaryBtnText}>확인</Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 18,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
  },
  docName: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    color: '#334155',
  },
  candidateList: {
    maxHeight: 220,
  },
  candidateItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    marginBottom: 8,
  },
  candidateIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  candidateTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0F172A',
  },
  candidateMeta: {
    fontSize: 11.5,
    color: '#64748B',
    marginTop: 2,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#2563EB',
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
});
