/**
 * 로컬 타임존(기기 시간대) 기준 날짜·시각 포맷 유틸리티.
 * `toISOString().split('T')[0]`는 자정 전후(예: KST 00:05)에 UTC 하루 전 날짜로 밀리는 문제가 있어
 * 달력·리마인더·백업 시점 표기는 항상 이 로컬 포매터를 사용합니다.
 */
export function localDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatLocalDateTime(input: number | Date): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '시점 정보 없음';
  const datePart = localDateString(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart} ${hh}:${mm}`;
}
