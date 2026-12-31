import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
} from 'react-native';
import {
  FileText,
  X,
  Check,
  Info,
  Calendar,
  Layers,
  ShieldCheck,
  Hash,
} from 'lucide-react-native';
import { useWebEscapeKey } from '../utils/useWebEscapeKey';

export interface DocumentMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

interface PdfDocumentPropertiesModalProps {
  visible: boolean;
  onClose: () => void;
  metadata: DocumentMetadata;
  onSaveMetadata: (next: DocumentMetadata) => void;
  totalPages: number;
  pdfName?: string;
  strokesCount: number;
  textBoxesCount: number;
  overlaysCount: number;
}

export const PdfDocumentPropertiesModal: React.FC<PdfDocumentPropertiesModalProps> = ({
  visible,
  onClose,
  metadata: initialMetadata,
  onSaveMetadata,
  totalPages,
  pdfName,
  strokesCount,
  textBoxesCount,
  overlaysCount,
}) => {
  const [title, setTitle] = useState(initialMetadata.title || '');
  const [author, setAuthor] = useState(initialMetadata.author || '');
  const [subject, setSubject] = useState(initialMetadata.subject || '');
  const [keywords, setKeywords] = useState(initialMetadata.keywords || '');

  useEffect(() => {
    if (visible) {
      setTitle(initialMetadata.title || '');
      setAuthor(initialMetadata.author || '');
      setSubject(initialMetadata.subject || '');
      setKeywords(initialMetadata.keywords || '');
    }
  }, [
    visible,
    initialMetadata.title,
    initialMetadata.author,
    initialMetadata.subject,
    initialMetadata.keywords,
  ]);

  useWebEscapeKey(visible, onClose);

  if (!visible) return null;

  const handleSave = () => {
    onSaveMetadata({
      title: title.trim(),
      author: author.trim(),
      subject: subject.trim(),
      keywords: keywords.trim(),
    });
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.container} accessibilityViewIsModal role="dialog" aria-modal={true}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <View style={styles.iconBadge}>
                <Info size={18} color="#0284C7" />
              </View>
              <View>
                <Text style={styles.title}>PdfCraft 문서 속성 (Document Properties)</Text>
                <Text style={styles.subtitle}>
                  PDF 메타데이터, 작성자 정보 및 페이지 구성을 조회하고 수정합니다
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="문서 속성 닫기"
            >
              <X size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
            {/* Metadata Editable Fields */}
            <Text style={styles.sectionHeader}>문서 설명 (Description)</Text>

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>문서 제목</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="문서 제목을 입력하세요"
                placeholderTextColor="#94A3B8"
                value={title}
                onChangeText={setTitle}
              />
            </View>

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>작성자 (Author)</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="작성자 성명 / 팀명"
                placeholderTextColor="#94A3B8"
                value={author}
                onChangeText={setAuthor}
              />
            </View>

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>주제 (Subject)</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="문서의 주요 주제"
                placeholderTextColor="#94A3B8"
                value={subject}
                onChangeText={setSubject}
              />
            </View>

            <View style={styles.fieldRow}>
              <Text style={styles.fieldLabel}>키워드 (Keywords)</Text>
              <TextInput
                style={styles.fieldInput}
                placeholder="쉼표로 구분 (예: 기획서, 2026, 로드맵)"
                placeholderTextColor="#94A3B8"
                value={keywords}
                onChangeText={setKeywords}
              />
            </View>

            {/* Read-Only Document Specifications */}
            <Text style={[styles.sectionHeader, { marginTop: 18 }]}>문서 규격 및 통계</Text>

            <View style={styles.specsGrid}>
              <View style={styles.specCard}>
                <Layers size={15} color="#2563EB" />
                <View>
                  <Text style={styles.specLabel}>총 페이지</Text>
                  <Text style={styles.specVal}>{totalPages} 페이지</Text>
                </View>
              </View>

              <View style={styles.specCard}>
                <FileText size={15} color="#059669" />
                <View>
                  <Text style={styles.specLabel}>용지 판형</Text>
                  <Text style={styles.specVal}>A4 (680 × 860 pt)</Text>
                </View>
              </View>

              <View style={styles.specCard}>
                <Hash size={15} color="#7C3AED" />
                <View>
                  <Text style={styles.specLabel}>필기 및 주석</Text>
                  <Text style={styles.specVal}>획 {strokesCount}개 • 글상자 {textBoxesCount}개</Text>
                </View>
              </View>

              <View style={styles.specCard}>
                <ShieldCheck size={15} color="#D97706" />
                <View>
                  <Text style={styles.specLabel}>보안 및 권한</Text>
                  <Text style={styles.specVal}>수정 및 인쇄 허용</Text>
                </View>
              </View>
            </View>
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelBtnText}>취소</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.applyBtn} onPress={handleSave}>
              <Check size={16} color="#FFFFFF" strokeWidth={2.5} />
              <Text style={styles.applyBtnText}>속성 저장</Text>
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
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  container: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconBadge: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: '#E0F2FE',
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
    padding: 6,
  },
  body: {
    padding: 18,
  },
  sectionHeader: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 10,
  },
  fieldRow: {
    marginBottom: 10,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 4,
  },
  fieldInput: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    fontSize: 13,
    color: '#0F172A',
  },
  specsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  specCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '48%',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  specLabel: {
    fontSize: 10.5,
    color: '#64748B',
    fontWeight: '600',
  },
  specVal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
    marginTop: 1,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#FAFAFA',
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  applyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  applyBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});