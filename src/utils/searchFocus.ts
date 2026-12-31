let pendingSearchFocusRestore = false;

/**
 * 전체 검색 결과 화면(FullSearchResultsView)을 닫은 뒤
 * 직전 검색 입력(SearchBar) 또는 검색 열기 버튼(Header)으로 포커스를 복원하도록 예약합니다.
 */
export function markSearchFocusRestore(): void {
  pendingSearchFocusRestore = true;
}

export function consumeSearchFocusRestore(): boolean {
  if (!pendingSearchFocusRestore) return false;
  pendingSearchFocusRestore = false;
  return true;
}

export function peekSearchFocusRestore(): boolean {
  return pendingSearchFocusRestore;
}

export function clearSearchFocusRestore(): void {
  pendingSearchFocusRestore = false;
}
