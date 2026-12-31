## 1. 요약 (핵심 원인 / 발견 사항)

- **P0 · 웹 저장 데이터 손실.** 두 탭이 같은 저장본을 읽고 각각 전체 배열을 쓰면 마지막 쓰기가 앞선 변경을 지운다. 다른 메모를 편집하는 것만으로도 이미 영구 삭제한 메모가 되살아난다. 두 경우 모두 메모리 내 재현을 확인했다.
- **P1 · PDF 페이지 오염 및 좌표 오류.** 백그라운드 인덱싱 중 페이지를 옮기면 이전 인덱스의 이미지·텍스트가 다른 페이지에 적용될 수 있다. 텍스트 좌표 계산은 원본 PDF의 회전과 CropBox 원점을 누락한다.
- **P1 · Expo SDK 버전 불일치.** SDK 54의 번들 기준과 `expo-document-picker`, `react-native-worklets` 버전이 다르다. [Expo SDK 54 번들 버전](https://github.com/expo/expo/blob/sdk-54/packages/expo/bundledNativeModules.json)
- **P2 · 리소스 및 성능.** 네이티브 오디오 초기화 중 닫으면 임시 파일이 남는다. 자동 저장은 전체 메모를 반복 직렬화하고, 홈 목록은 화면 밖 카드까지 한 번에 마운트한다. 웹 진입점의 `TextDecoder` 패치도 `DataView` 범위를 무시한다. 오디오 누수와 디코더 범위 오류는 메모리 내 재현을 확인했다.

## 2. 수정 대상 위치 (파일 경로, 라인 범위, 심볼)

| ID | 위치와 원인 |
|---|---|
| **P0-1** | `src/utils/notePersistence.ts:19–23, 377–388, 401–439, 492–541` `mergeNotesWithStored`, `persistNotes` — `lastWrite`는 탭별 큐다. 디스크에 없는 로컬 메모를 변경 여부와 무관하게 다시 삽입한다. `src/store/useNoteStore.ts:2278–2304` `permanentDeleteNote`는 해당 저장 1회에만 `removedIds`를 전달한다. |
| **P1-1** | `src/components/DocumentWorkspaceModal.tsx:1556–1631, 2859–2863, 3042–3046` 페이지 렌더·인덱싱 effect, `applyOrganizeState`, `handleMovePage` — 비동기 결과를 배열 인덱스로 적용한다. 백그라운드 effect의 의존성에는 페이지 순서가 없다. `src/utils/pdfEngine.ts:949–993` `hydratePdfPagesInBackground`도 결과를 `pageIndex`로 반환한다. |
| **P1-2** | `src/utils/pdfEngine.ts:675–705, 834–839, 860–862` `extractPageTextAndSpans`, `ensurePdfPageRendered` — PDF 사용자 공간의 `tx/ty`를 뷰포트 너비·높이로 바로 나눈다. `src/components/DocumentWorkspaceModal.tsx:2133–2154`의 텍스트 맞춤 하이라이트가 이 좌표를 사용한다. [PDF.js 페이지 API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html) |
| **P1-3** | `package.json:15–19, 34–40` `dependencies` — Expo `^54.0.0`에 Picker `^57.0.3`, Worklets `^0.13.0`을 선언했다. SDK 54 번들 기준은 각각 `~14.0.8`, `0.5.1`이다. [Expo SDK 54 번들 버전](https://github.com/expo/expo/blob/sdk-54/packages/expo/bundledNativeModules.json) |
| **P2-1** | `src/utils/audioRecorder.ts:517–547, 709–747, 819–835` `resolveNativePlayableUri`, `createCrossPlatformAudioPlayer` — 파일 쓰기 중 `dispose()`가 실행되면 경로가 아직 없다. 뒤늦게 완료된 로드는 사운드를 해제하지만 파일은 삭제하지 않는다. `src/components/AudioPlayerBar.tsx:204–209`에서 실제로 `dispose()`를 호출한다. |
| **P2-2** | `src/utils/useEditorAutosave.ts:44–54, 69–76` `useEditorAutosave`와 `src/utils/notePersistence.ts:25–43, 427–445, 492–527` `recordBaselineNotes`, `persistNotes` — 연속 편집 시 약 400ms 간격으로 전체 저장본 읽기·파싱, 병합용 JSON 비교, 전체 쓰기, 기준본 깊은 복사가 반복된다. |
| **P2-3** | `src/components/GridView.tsx:692–745, 1029–1035` `renderPrimaryNotesSection` — `ScrollView` 안에서 고정·일반 메모를 전부 `map`으로 렌더링한다. 카드·목록 모드 모두 초기 마운트 비용이 메모 수에 비례한다. [React Native ScrollView](https://reactnative.dev/docs/scrollview#scrollview-vs-flatlist---which-one-to-use) |
| **P2-4** | `index.ts:2–35` `PatchedTextDecoder` — 웹에서도 전역 디코더를 덮어쓰고, `DataView`는 전체 버퍼를 읽는다. `windows-1252`도 바이트를 그대로 문자 코드로 바꿔 `0x80`을 `€`로 디코딩하지 못한다. [WHATWG Encoding Standard](https://encoding.spec.whatwg.org/#names-and-labels) |

## 3. 최소 변경 계획 (Antigravity 구현 단계)

1. **P0-1** — 웹 노트 쓰기와 전체 복원이 공유하는 저장 계층에서 읽기→병합→쓰기를 탭 간 직렬화한다. Web Locks를 쓸 수 없는 환경에는 IndexedDB 트랜잭션 등 원자적 대체 경로를 둔다. 기존 `changedIds`·`removedIds` 호출은 최신 디스크 스냅샷에 해당 변경만 적용하고, 같은 ID의 동시 편집에는 기존 필드 병합을 사용한다.
2. **P1-1·2** — PDF 작업 결과에 `page.id`와 원본 문서·페이지 식별자를 담아 적용 직전에 대조한다. 삭제·교체된 페이지의 결과는 폐기하고, 처리 중 추가된 원본도 인덱싱한다. 텍스트 경계는 렌더와 동일한 `PageViewport`로 변환한 뒤 정규화한다.
3. **P1-3** — `npx expo install expo-document-picker react-native-worklets`로 SDK 54에 맞추고 lockfile을 함께 갱신한다.
4. **P2-1** — 임시 파일 쓰기 직후 `disposed`를 확인해 삭제하고, `Sound.createAsync` 도중 해제된 경우에는 사운드 해제 후 파일도 삭제한다. 로드 실패에도 같은 정리 경로를 사용한다.
5. **P2-2·3·4** — 저장 데이터 형식을 유지하면서 변경된 기준본만 갱신하고, 네이티브의 일반 단일 메모 저장에서 안전하게 생략할 수 있는 재읽기·재병합을 줄인다. 홈 목록 모드부터 `SectionList`로 가상화한다. 웹은 기본 `TextDecoder`를 사용하고, 네이티브 보완 경로는 필요한 인코딩과 입력 뷰 범위만 처리한다.

## 4. 주의사항 및 엣지 케이스

- **저장** — 최초 저장, 빈 저장본, 같은 메모의 동시 편집, 영구 삭제 직후 다른 탭 편집, 전체 복원과 대기 중인 자동 저장을 각각 검증한다.
- **PDF** — 13페이지 이상 문서에서 인덱싱 도중 페이지 이동·삭제를 재현한다. 서로 다른 원본을 합친 문서와 90°/270° 회전 및 비영점 CropBox가 있는 PDF에서 이미지·검색 텍스트·하이라이트가 같은 페이지에 맞는지 확인한다. 이미 저장된 좌표에는 재인덱싱이 필요하다.
- **오디오·목록** — base64 오디오 파일 쓰기와 사운드 생성 각각을 지연시켜 닫기 직후 임시 파일이 제거되는지 확인한다. 대량 메모로 고정 섹션, 정렬, 스크롤 위치와 초기 마운트 수를 비교한다.

## 5. 권장 검증 명령 (테스트 / 타입체크 / 실행 확인)

```powershell
npx expo install --check
npx tsc --noEmit -p tsconfig.json
node --test scripts/store-regression.test.cjs scripts/pdfcraft-improvements.test.cjs scripts/ocr-korean-english.test.cjs
npm run web
npm run android
```

웹에서는 같은 주소를 두 탭에서 열어 동시 저장과 영구 삭제를 검증한다. Android에서는 SDK 54와 맞춘 빌드로 문서 선택·취소와 오디오 재생 직후 닫기를 확인한다. 이번 검토에서는 파일 변경 없이 메모리 내 재현만 실행했다. 위 명령과 브라우저·기기 검증은 미실행이다.
