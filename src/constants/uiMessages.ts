/**
 * 앱 전역에서 저장 · 실패 · 권한 요청 · 잠금 · PDF 안내에 사용하는 일관된 한국어 어휘 상수
 */
export const UI_MESSAGES = {
  // 저장 상태
  SAVING: '저장 중…',
  SAVED: '저장됨',
  SAVE_FAILED: '저장 실패 · 다시 시도',

  // 음성 녹음 및 마이크 권한
  AUDIO_MIC_REQUESTING: '마이크 권한을 확인하는 중…',
  AUDIO_PERMISSION_DENIED:
    '마이크 권한이 거부되었습니다. 기기 또는 브라우저 설정에서 마이크 권한을 허용해 주세요.',
  AUDIO_NO_MICROPHONE:
    '연결된 마이크를 찾을 수 없습니다. 마이크 연결 상태를 확인해 주세요.',
  AUDIO_UNSUPPORTED_ENV:
    '현재 환경에서는 음성 녹음을 지원하지 않습니다. 마이크 녹음이 가능한 브라우저 또는 기기에서 이용해 주세요.',
  AUDIO_RECORD_START_FAILED:
    '녹음을 시작할 수 없습니다. 마이크 사용 상태를 확인한 뒤 다시 시도해 주세요.',
  AUDIO_RECORD_EMPTY:
    '실제 음성 데이터가 생성되지 않아 저장하지 않았습니다. 다시 녹음해 주세요.',
  AUDIO_RECORD_SAVE_FAILED:
    '녹음 파일을 저장하지 못했습니다. 다시 시도해 주세요.',
  AUDIO_PLAYBACK_FAILED:
    '이 환경에서는 해당 음성 파일을 재생할 수 없습니다.',

  // 잠긴 메모 및 PDF 원문 링크
  LOCKED_NOTE_TITLE: '잠긴 메모',
  LOCKED_NOTE_DESC: '비밀번호로 보호된 메모입니다. 잠금 해제 후 확인할 수 있습니다.',
  LOCKED_PDF_SOURCE_DESC:
    '잠긴 PDF에서 발췌된 메모입니다. 원문 PDF의 잠금을 해제하면 발췌 내용과 원문을 확인할 수 있습니다.',
  PDF_LINK_MISSING: '원본 PDF가 삭제되어 연결이 끊어졌습니다.',
  PDF_LINK_PAGE_MISSING: '발췌한 원본 PDF 쪽이 삭제되어 연결이 끊어졌습니다.',
  PDF_LINK_IN_TRASH:
    '원본 PDF가 휴지통에 있습니다. 휴지통에서 복원하면 원문으로 이동할 수 있습니다.',
  PDF_LINK_AMBIGUOUS:
    '같은 이름의 PDF 문서가 여러 개 있어 원문을 특정할 수 없습니다.',

  // PDF 열기 및 검색 안내
  PDF_OPEN_INVALID:
    'PDF 파일을 열 수 없습니다. 파일이 손상되었거나 올바른 PDF 형식이 아닙니다.',
  PDF_OPEN_ENCRYPTED:
    '암호로 보호된 PDF 파일이어서 원본 페이지를 표시할 수 없습니다.',
  PDF_NATIVE_RENDERER_FALLBACK:
    '현재 기기에서는 PDF 원본 이미지 렌더러를 사용할 수 없어 페이지 정보·필기 모드로 열었습니다. 작성한 필기와 주석은 PDF 내보내기 시 원본에 그대로 합성됩니다.',
  PDF_SCANNED_NO_TEXT:
    '이 PDF에는 검색 가능한 텍스트 레이어가 없는 이미지(스캔) 문서입니다.',

  // 보드 삭제·복제·일괄 작업·되돌리기 안내
  BOARD_DELETE_CONFIRM_TITLE: '보드 삭제 확인',
  BOARD_DELETE_TARGET_LABEL: '삭제할 보드의 메모를 옮길 보드',
  BOARD_DELETE_EMPTY_NOTE: '이 보드에는 이동할 메모가 없습니다.',
  DUPLICATE_MODE_INDEPENDENT: '독립 사본으로 복제 (원문·회의 연결 해제)',
  DUPLICATE_MODE_PRESERVE_LINKS: '원문·회의 연결 유지하며 복제',
  BATCH_SELECT_START: '여러 메모 선택',
  BATCH_SELECT_CANCEL: '선택 취소',
  BATCH_MOVE_BOARD: '보드 이동',
  BATCH_ADD_TAG: '태그 추가',
  BATCH_ARCHIVE: '보관함 이동',
  BATCH_DELETE: '휴지통 이동',
  BATCH_COLOR_CHANGE: '색상 변경',
  BATCH_UNDO_DONE: '일괄 변경을 되돌렸습니다.',
  ARCHIVE_MOVED_TOAST: '보관함으로 이동했습니다.',
  ARCHIVE_UNDO_ACTION: '되돌리기',

  // 온보딩 예시·백업·검색·OCR·색상 라벨·보기 밀도
  ONBOARDING_SAMPLE_BADGE: '둘러보기 예시',
  ONBOARDING_HIDE_SAMPLES: '예시 메모 숨기기',
  ONBOARDING_SHOW_SAMPLES: '예시 메모 보기',
  BACKUP_LOCAL_SAVED: '로컬 자동 백업 저장됨',
  BACKUP_EXTERNAL_SAVED: '외부 파일 백업 완료',
  BACKUP_EXTERNAL_MISSING_ASSETS: '외부 백업 완료 (일부 첨부 누락 가능)',
  BACKUP_NO_RECORD: '백업 기록 없음',
  SEARCH_EMPTY_RECENT: '최근 검색어가 없습니다.',
  SEARCH_CLEAR_RECENT: '최근 검색어 모두 지우기',
  IMAGE_OCR_OUTDATED: '이미지 영역이 변경되어 OCR 재실행이 필요합니다.',
  COLOR_LABEL_PLACEHOLDER: '색상 라벨 입력 (예: 긴급, 아이디어)',
  GRID_DENSITY_COMFORTABLE: '여유 보기',
  GRID_DENSITY_COMPACT: '모아 보기',
} as const;

export const NOTE_TYPE_LABELS: Record<'text' | 'checklist' | 'canvas' | 'pdf', string> = {
  text: '텍스트 메모',
  checklist: '체크리스트',
  canvas: '자유 필기 캔버스',
  pdf: 'PDF 문서',
};

export const SEARCH_MATCH_LOCATION_LABELS = {
  제목: '제목',
  본문: '본문',
  '사진 OCR': '사진 OCR',
  PDF: 'PDF',
  발췌: '발췌',
  체크리스트: '체크리스트',
  태그: '태그',
} as const;
