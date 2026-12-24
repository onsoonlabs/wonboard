# 브라우저 확장판 전환 계획

**계획만 담은 문서다. 구현과 빌드는 지원이 승인한 뒤 별도 세션에서 한다.**

2026-11-30 작성. 원보드의 기본 설치 경로를 ChatGPT Sites에서 브라우저 확장(크롬·웨일·Safari)으로 옮긴다. 그 전에 앱 화면에 짙게 남은 WordPress 흔적을 지우고 원보드만의 모양을 정한다.

## 0. 왜 하는가

원보드는 지금 자기 ChatGPT 사이트에 설치하는 방식이다. 이 방식에는 문제가 세 가지 있다.

1. **ChatGPT Sites 요금.** 2027-02-01부터 Plus·Pro·Business의 Sites 호스팅이 월 할당(Plus 125크레딧)을 넘으면 돈을 낸다. DB가 있는 사이트는 비어 있어도 월 약 25크레딧이고, 게시판에 붙인 공개 사진이 많이 열릴수록 사용자 할당이 줄어든다. 그래서 "전면 무료"라는 약속을 원보드가 지킬 수 없게 된다. ([Usage and cost](https://learn.chatgpt.com/codex/sites/usage-and-cost), 2026-11-30에 원문 확인)
2. **설치를 권하기 어렵다.** 설치 문장을 ChatGPT에 붙여넣는 방식은 낯설고, 다른 사람 계정에서는 아직 한 번도 설치해 보지 않았다.
3. **켤 이유가 약하다.** 따로 열어야 하는 사이트는 게시판에 글을 쓰러 가는 순간과 떨어져 있다.

확장은 이 셋을 함께 푼다. 공식 스토어 심사를 거치고, 서버가 없으니 요금이 없고, 게시판 바로 옆에 붙는다. 원보드는 이미 서버 없이 브라우저 안에만 저장하는 코드를 갖고 있어서 옮기는 비용도 작다.

WordPress 흔적을 함께 지우는 이유는 지원의 판단이다. 원보드는 WordPress 코드를 가져다 쓰지 않았다. 하지만 초기 화면을 WordPress 편집기 화면을 측정해 따라 만들었고, 왼쪽 위 아이콘은 WordPress 로고와 거의 같다. 스토어에 올리면 이 모양이 그대로 첫인상이 되므로 그 전에 지운다.

## 1. 범위: 지시 전수 대조

| 지원의 지시 (2026-11-30 대화) | 이 계획에서 다루는 곳 |
| --- | --- |
| ChatGPT 정책 변경 여부 판단 | §0의 1번. 판단은 끝났고 이 계획의 전제가 됨 |
| 설치 대신 크롬 확장 방향 | 워크스트림 B·C |
| Safari 확장도 | 워크스트림 D |
| 웨일도 같이 (국내 사용자) | 워크스트림 B(웨일 전용 매니페스트)·C |
| 검증된 설치 경로를 쓴다 | C·D: 크롬 웹스토어, 웨일 스토어, App Store 심사 |
| 과금은 하지 않는다 | 모든 스토어에 무료로 등록한다. 광고·결제는 넣지 않는다 |
| 데스크톱앱은 서비스로 두고, 기본은 브라우저 | E: README와 소개 페이지의 순서를 바꿈. 데스크톱판은 직접 빌드하는 보조용으로 유지 |
| 크롬 웹스토어 등록비는 낼 생각 있음 | C: 결제는 지원이 직접 함 |
| WordPress 향을 뺀다, 대표 아이콘부터 | 워크스트림 A |
| REA 같은 걸로 만든 게 아니니 오해를 살 필요가 없다 | A3: WordPress를 따라 만든 기록을 저장소 문서에서 정리 |

이 계획에서 하지 않는 것: 게시판에 글과 사진을 바로 올려 주는 기능(§7 후속), 파이어폭스·엣지 스토어 등록, Sites판 삭제.

## 2. 지켜야 할 기존 결정

계획의 첫째 목표는 새 기능이 아니라 이미 되는 것을 깨지 않는 것이다.

- **문서 형식은 그대로다.** `packages/document`의 문서 스키마, 글꼴 id 목록(`packages/document/src/typography.ts:2-14`), 검증 규칙(`packages/document/src/index.ts:205-207`)은 바꾸지 않는다. 기존 ZIP 백업이 확장판에서 그대로 열려야 한다. WordPress 기본 테마에서 온 Manrope도 글꼴 선택지 11개 중 하나일 뿐 기본값이 아니고, 이미 저장된 문서가 이 id를 쓸 수 있으니 목록에 남긴다.
- **원보드는 무료이고 가입이 없다.** 확장에도 계정·분석 도구·원격 서버를 넣지 않는다.
- **세 판은 한 편집기를 공유한다.** 확장판은 데스크톱판처럼 `apps/client/src/App.tsx`를 그대로 쓴다. 편집기를 확장 전용으로 복사하지 않는다.
- **판 사이로 글을 옮기는 길은 ZIP 백업이다.** 자동 동기화는 넣지 않는다.
- **Sites판 코드는 지우지 않는다.** beta.3에서 멈추고 "실험판"으로 표시만 한다(§6 확정된 결정).
- 이 맥에서 pnpm은 `npx -y pnpm@11.19.0 <명령>`으로 실행한다. 브라우저 시험은 5173번 포트를 쓰므로 한 번에 한 작업 폴더에서만 돌린다.

## 3. 현재 구조 (2026-11-30 탐색)

### 3.1 WordPress 흔적

| 흔적 | 위치 | 비고 |
| --- | --- | --- |
| 원 안의 세리프 "W" 아이콘 | `apps/client/src/App.tsx:418-424`(글자 `W`), `apps/client/src/style.css:344-355`(흰 원 테두리, Georgia, 굵게) | WordPress 로고와 거의 같은 모양이다. 지원이 말한 "대표 아이콘" |
| 화면 맨 위 32px 검은 막대 | `apps/client/src/style.css:324-333`, 클래스 이름 `admin-bar` | WordPress 관리자 막대의 높이·색·이름을 그대로 씀 |
| 64px 문서 도구 줄과 배치 | `docs/reference/wordpress-editor.md`의 측정표 | 상단 32/64px, 제목·본문 시작 좌표를 WordPress 7.1 화면에서 측정해 맞춤 |
| 강조색 `#3858e9` | `apps/client/src/style.css:815,823,851`, `site/style.css` 1곳 | WordPress 관리자 기본 파랑 |
| 글자색 `#1e1e1e` | `packages/editor/src/style.css:6`(`--wb-ink`)과 여러 곳, `apps/client/src/style.css` 여러 곳 | Gutenberg의 기본 진회색 |
| 오른쪽 `글·블록·첨부` 설정 패널, 블록 손잡이 | `packages/editor/src/Inspector.tsx`, `BlockHandle.tsx` | 기능은 흔한 블록 편집기 구조라 남긴다. 모양만 새 정체성에 맞춘다 |
| WordPress를 충실히 재현하라는 문서 | `docs/reference/wordpress-editor.md` 전체, `docs/planning/web-first-plan.md:75,103-104,278-286,372` | 공개 저장소에서 "WordPress를 측정해 복제했다"고 읽힌다 |

`docs/reference/wordpress-editor.md`에는 "Gutenberg 코드·스타일·아이콘은 복사하지 않았다"고 적혀 있다. 코드를 가져다 쓴 적은 없다는 뜻이다. 다만 화면 배치를 WordPress에 맞춰 측정해 따라 만든 것은 사실이다. A3에서 이 문서를 지워도 git 이력에는 남는다. 이력까지 지우는 것은 범위 밖이다.

브라우저 탭 아이콘(favicon)은 지금 없다(`index.html:8`, `site/index.html:9`가 빈 아이콘 `data:,`). 앱 아이콘 파일도 저장소에 없다. 확장과 스토어에는 아이콘이 반드시 필요하므로 A에서 새로 만든다.

### 3.2 확장판으로 옮길 때 쓰는 부분

- **저장 방식 세 가지.** `apps/client/src/draftRepository.ts:5`의 `StorageMode = "local" | "sites" | "desktop"`. `local`은 브라우저 안 저장소(IndexedDB)에 글을 저장하고(`draftRepository.ts:27-32`, `storage.ts:14`), 첨부 파일 보관함도 브라우저 안에 둔다(`fileLibrary.ts:75`의 `openBrowserFileLibrary`).
- **로그인 화면.** 지금 `local` 모드는 개발용 로그인 화면을 거친다(`apps/client/src/main.tsx:7-9`가 `AuthGate`를 띄우고, `AuthGate.tsx`는 `/api/auth/*`에 요청함). 확장에는 서버가 없으니 이 화면을 쓰지 않는다.
- **본보기는 데스크톱판이다.** `apps/desktop/src/renderer.tsx:6-8`은 로그인 없이 `<App storageMode="desktop" onLogout={async () => false} />`를 바로 띄운다. 확장판도 같은 모양으로 진입점을 만들면 된다.
- **로그아웃 단추**는 `desktop`일 때만 숨긴다(`App.tsx:442`). 확장에서도 숨겨야 한다.
- **「공유하기」**는 Sites판이 아니면 "Sites판에서만 된다"는 안내를 띄운다(`App.tsx:522-525`, 문구 키 `shareOnSites`). 확장판에서는 이 안내가 Sites판 설치를 권하는 꼴이 되니 문구를 바꾼다.
- **저장 공간 표시**는 `navigator.storage`를 쓴다(`App.tsx:331-340`, 영구 저장 요청은 `App.tsx:735`). 확장은 `unlimitedStorage` 권한으로 대신한다.
- **맞춤법 검사**는 모듈 워커로 돈다(`packages/editor/src/SpellcheckTool.tsx:59`). 확장 페이지에서도 워커가 뜨는지 확인해야 한다. 맞춤법 데이터는 `third_party/spelling`(7.2MB)이 번들에 들어간다.
- **원격 코드는 없다.** `eval`·`new Function`·WebAssembly를 쓰지 않는다(2026-11-30 검색). Manifest V3의 "원격 코드 금지"와 기본 보안 정책(CSP)에 걸릴 부분이 아직 보이지 않는다. 영상 링크 미리보기(`VideoNode.tsx`)는 외부 iframe을 쓰므로 확장 페이지에서 따로 확인한다.
- **e2e 시험**은 `tests/e2e`에 13개 파일, `playwright test --list` 기준 651건이다.

### 3.3 이 맥에 있는 도구 (2026-11-30 확인)

Google Chrome, Whale, Safari, Xcode가 설치돼 있다. Xcode에는 `safari-web-extension-converter`와 `safari-web-extension-packager`가 들어 있다. 세 브라우저에서 압축 해제한 확장을 직접 띄워 시험할 수 있다.

### 3.4 스토어 조건 (2026-11-30 확인)

| | 크롬 웹스토어 | 웨일 스토어 | App Store (Safari) |
| --- | --- | --- | --- |
| 등록 | 1회 등록비(알려진 금액 $5, 결제 화면에서 확인) | 네이버 아이디로 무료 개발자 등록 | Apple Developer Program 가입 |
| 올리는 것 | 확장 ZIP | 확장 ZIP, 128×128 아이콘, 1280×800 스크린샷 1~4장 | App Store Connect의 Safari Web Extension Packager에 확장 파일 업로드. Mac·iOS 앱을 Apple이 만들어 줌 |
| 화면 | `side_panel`(사이드 패널) | `sidebar_action`(웨일 사이드바). **`action`과 함께 쓸 수 없다** | 사이드 패널 없음. 별도 탭 |
| 형식 | Manifest V3 | Manifest V3, `chrome.*` 그대로 지원 | Manifest V3 |
| 심사에서 볼 점 | 권한 사유, 개인정보 고지 | "사용자가 콘텐츠를 생성할 수 있으면 필터링·관리 기능" 항목. 원보드는 글이 사용자 브라우저 밖으로 나가지 않으니 해당하지 않는다고 설명란에 적는다 | 개인정보 라벨(수집 없음), 최소 기능 요건 |

근거: [웨일 API](https://developers.whale.naver.com/api), [웨일 배포](https://developers.whale.naver.com/distribution), [웨일 심사 가이드](https://developers.whale.naver.com/review_guides), [Safari 확장 포장](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect), [크롬 개발자 등록](https://developer.chrome.com/docs/webstore/register).

## 4. 워크스트림과 순서

순서는 **A → B → C·D·E**다. 스토어 등록에는 아이콘과 스크린샷이 필요하고, 스크린샷에 WordPress 모양이 찍히면 안 되므로 A가 먼저다. A와 B는 둘 다 `App.tsx`와 `style.css`를 고치므로 동시에 돌리지 않는다. C·D·E는 B가 머지된 뒤 서로 다른 파일을 만지므로 나란히 돌려도 된다.

### A. WordPress 흔적 제거와 새 정체성

**A1. 방향 고르기 (지원이 있을 때, 약 30분).** 실행 세션이 시각 방향 네 가지를 제안하고 지원이 하나를 고른다. 각 안에는 배경 hex, 강조색 hex, UI 서체, 대표 아이콘 개념, 한 줄 이유를 담고, 앱 상단 막대와 아이콘을 한 화면에 그린 시안을 붙인다. 피할 모양은 다음과 같다.
- WordPress에서 온 것: 원 안의 W, 세리프 W, `#1e1e1e` 막대와 `#3858e9` 파랑의 조합, 32px 검은 관리자 막대
- AI가 기본으로 고르는 모양: 크림·오프화이트 배경, 헤드라인의 이탤릭 강조, 01/02/03 번호 라벨, 모노스페이스 라벨, 알약 모양 버튼

**그림은 모두 ChatGPT의 GPT Image로 만든다.** `gpt-image` 스킬(Codex CLI의 `image_gen`을 `codex exec`로 부르는 경로, 지원의 ChatGPT 구독 사용)만 쓴다. SVG로 직접 그리거나 다른 생성 도구(힉스필드 등)로 대신하지 않는다. GPT Image를 쓸 수 없으면 비슷한 그림을 다른 방법으로 만들지 말고 그 자리에서 멈추고 알린다.

**앱 아이콘은 지원의 선택이 결과를 크게 좌우하므로 따로 공을 들인다.** 방향마다 독립된 1024px 아이콘 후보를 두세 장씩 만들고, 각 후보를 1024·128·32·16px로 줄인 모습을 한 장에 나란히 보여 준다. 툴바와 탭에서는 16·32px로 보이므로 작은 크기에서 알아볼 수 있는지가 판단 재료다.

지원이 고른 아이콘 원본 파일이 정본이다. `docs/design/app-icon-source.png`에 손대지 않고 저장하고, 고른 방향의 시안도 `docs/design/`에 둔다. 이후 단계에서 다시 생성하거나 다시 그리거나 임의로 해석하지 않는다. 고른 안은 이 문서 §6 "확정된 결정"에 날짜와 함께 적는다. **A1이 끝나야 A2를 시작한다.**

**A2. 적용.** 고른 방향으로 다음을 바꾼다.
- 지원이 고른 `docs/design/app-icon-source.png`를 줄여서 PNG 16·32·48·128·1024px와 favicon을 만든다(macOS `sips` 등). 앱 상단의 `W` 단추를 새 아이콘으로 바꾼다.
- 줄이는 것 말고는 원본을 바꾸지 않는다. App Store 아이콘은 투명 영역이 있으면 안 되므로, 원본에 투명 영역이 있으면 고른 방향의 배경색 위에 얹는 것만 허용한다(2026-12-02 정본에는 투명 영역이 없다). 작은 크기 전용 아이콘은 만들지 않는다. 16·32px에서 펜촉이 점으로 보이는 것은 지원이 보고 확정했다(§6).
- `admin-bar`의 이름(예: `app-bar`)과 모양을 바꾼다. 높이·색은 A1에서 고른 안을 따른다.
- 색은 CSS 변수로 모은다. `#3858e9`는 모두 없애고, `#1e1e1e`는 A1에서 고른 글자색 변수로 바꾼다.
- `index.html`과 `site/index.html`의 빈 favicon을 새 아이콘으로 바꾼다.
- 오른쪽 설정 패널과 블록 손잡이는 동작을 그대로 두고 색·선만 새 방향에 맞춘다. 배치를 다시 짜는 일은 이 계획의 범위가 아니다.

**A3. 문서 정리.** `docs/reference/wordpress-editor.md`를 지운다. `docs/planning/web-first-plan.md`에서 WordPress를 재현하라는 줄(75, 103-104, 278-286, 372)을 지우고, 그 자리에 "2026-11-30 지원 결정으로 WordPress 재현 기준을 폐기하고 원보드 자체 디자인으로 바꿈" 한 줄을 남긴다. `docs/planning/progress.md:131,138`의 WordPress 대조 언급도 같은 한 줄로 바꾼다.

### B. 확장 기본 빌드 (세 브라우저 공통)

- `apps/extension/`을 새로 만든다. 진입점은 데스크톱판처럼 로그인 없이 `App`을 띄운다.
- 저장 방식: `StorageMode`에 `"extension"`을 더하거나 `"local"`을 그대로 쓰는 것 중 실행자가 고른다. 어느 쪽이든 로그아웃 단추를 숨기고, 상단 저장 위치 표시를 "이 브라우저에 저장" 같은 정확한 말로 바꾸고, 「공유하기」 안내에서 Sites판 권유를 뺀다. ko/en을 함께 고친다.
- 빌드: `vite.extension.config.ts`와 `scripts/build-extension.mjs`를 만들고 `package.json`에 `build:extension`을 더한다. 결과물은 `dist-extension/chrome`, `dist-extension/whale`, `dist-extension/safari` 세 폴더와 각 ZIP이다. 편집기 화면은 같고 `manifest.json`만 다르다.
  - 크롬: `side_panel`로 사이드 패널을 열고, 패널에서 넓은 탭으로 여는 단추를 둔다.
  - 웨일: `sidebar_action`만 쓴다. `action` 키를 넣지 않는다.
  - Safari: 툴바 단추를 누르면 확장 페이지를 새 탭으로 연다.
- 권한은 `storage`, `unlimitedStorage`, 크롬만 `sidePanel`이다. **`host_permissions`와 `content_scripts`는 넣지 않는다.** 권한을 더 넣으면 스토어 심사와 설치 경고가 무거워진다.
- 좁은 화면: 사이드바 폭(약 360~420px)에서 글 목록 서랍, 서식 막대, 사진 크기 조절이 쓸 만한지 확인한다. 편집기에는 이미 좁은 화면 배치가 있다(`apps/client/src/style.css:16`의 599px 이하, `:315`의 899px 이하 규칙). 그래도 불편하면 사이드바에서는 글 목록과 짧은 메모 정도만 쓰고 "넓게 열기"로 탭에서 쓰게 한다.
- 시험: Playwright로 크로미움에 압축 해제한 확장을 띄우는 e2e를 하나 더 만든다(`launchPersistentContext`에 `--load-extension`). 웨일과 Safari는 손으로 확인한다(§5 게이트 B).

### C. 크롬·웨일 스토어 제출 준비

- 스토어 설명문 ko/en: 무엇을 하는지, 글이 어디에 저장되는지, 확장을 지우면 글도 지워지니 ZIP 백업을 받으라는 안내.
- 1280×800 스크린샷 4장(ko 2장, en 2장). A2가 끝난 실제 화면을 캡처한다. 생성 이미지로 만들지 않는다.
- 권한 사유 문장: `unlimitedStorage`는 사진이 많은 글을 브라우저 정리로 잃지 않게 하려고, `sidePanel`은 게시판 옆에서 쓰려고 쓴다고 적는다.
- `site/privacy.html` 개정: 확장판 저장 위치(브라우저 안)와 "밖으로 나가는 것 없음"을 더한다.
- 제출 꾸러미를 `dist-extension/store/` 아래에 모으고, 지원이 그대로 따라 할 제출 순서를 `docs/install/store-submission.md`에 적는다.
- **결제, 개발자 등록, 실제 제출은 지원이 한다.**

### D. Safari (Mac·iPhone·iPad)

- `xcrun safari-web-extension-packager`(또는 `safari-web-extension-converter`)로 `dist-extension/safari`를 Xcode 프로젝트로 바꿔 이 맥의 Safari에서 서명 없이 띄운다(개발자 메뉴의 "서명되지 않은 확장 허용"). 호환성 경고를 모두 기록하고 고친다.
- iOS 시뮬레이터(iPad)에서도 띄워 글 쓰기, 사진 넣기, 앱을 껐다 켠 뒤 복원까지 확인한다. 이 결과로 iPad를 첫 출시에 넣을지 정한다(§6 확정된 결정).
- 업로드용 ZIP과 App Store 설명문, 개인정보 라벨 답안("수집하는 데이터 없음")을 `dist-extension/store/safari/`에 둔다.
- **App Store Connect 로그인, 앱 기록 만들기, Packager 업로드, TestFlight, 심사 제출은 지원이 한다.**

### E. 문서·소개 페이지·버전

- README의 설치 절을 확장 먼저로 바꾼다. 순서는 크롬·웨일 스토어 링크(등록 전에는 "심사 중"), Safari, 데스크톱판(직접 빌드), Sites판(실험판, beta.3에서 멈춤)이다.
- README의 "Mac App Store에는 올리지 않습니다"를 "데스크톱판(Electron)은 Mac App Store에 올리지 않습니다. Safari 확장은 App Store로 배포합니다"로 고친다.
- `site/index.html`과 설치 마법사(`site/install.html`, `site/install-wizard.js`)는 Sites 설치 중심이다. 소개 페이지 첫 화면을 스토어 링크로 바꾸고, Sites 마법사는 "실험판" 표시를 달아 그대로 둔다.
- 버전을 `0.2.0-beta.1`로 올린다(§6 확정된 결정). 기존 버전 올리기 PR(#86)과 같은 파일을 고친다.

## 5. 성공 게이트와 폐기 기준

착수 전에 정한 숫자다. 실행자는 이 표로 스스로 완료를 판정한다.

| 게이트 | 통과 조건 |
| --- | --- |
| 기준선 | 변경 전에 `npx -y pnpm@11.19.0 test`, `typecheck`, `test:e2e`를 돌려 통과 개수를 이 문서 §8에 적는다. 이후 모든 PR에서 통과 개수가 기준선보다 줄면 실패다 |
| A | ① `rg -n "3858e9\|admin-bar\|Georgia" apps packages site` 결과 0건. ② 앱 상단의 원 안 세리프 `W` 단추가 없고 그 자리에 새 아이콘이 있음. ③ 아이콘 PNG 16·32·48·128·1024px와 favicon이 있고, 모두 `docs/design/app-icon-source.png`를 줄인 것임. 원본과 128·32·16px를 나란히 놓은 비교 그림을 PR에 붙임. ④ 바꾸기 전후 화면을 1440px·390px, ko·en으로 찍어 PR에 붙임(8장). ⑤ 기존 ZIP 백업 하나를 열어 글꼴·사진이 그대로 보임 |
| B | ① `build:extension`이 세 폴더와 ZIP을 만듦. ② 세 매니페스트 자동 검사: 크롬에 `side_panel`, 웨일에 `sidebar_action`이 있고 `action`은 없음, 세 곳 모두 `host_permissions`·`content_scripts` 없음. ③ 확장 e2e: 글 만들기 → 사진 넣기 → 확장 페이지 새로 고침 → 글과 사진 복원, 맞춤법 제안 1건 이상 표시, 시작할 때 확장 밖으로 나가는 네트워크 요청 0건. ④ 웨일·Safari 손 확인: 압축 해제한 확장 설치 → 사이드바(웨일)나 탭(Safari)에서 글 쓰기 → 브라우저 재시작 → 복원. 화면 캡처를 PR에 붙임. ⑤ 「PC 저장」의 PDF·ZIP 내려받기가 확장에서 됨 |
| C | 제출 꾸러미 파일이 모두 있고 스크린샷이 1280×800, 아이콘이 128×128. 개인정보 안내에 확장판 절이 있음 |
| D | Mac Safari에서 B-④와 같은 확인 통과. 포장 도구 경고 0건, 또는 남은 경고마다 이유를 적음. iPad 시뮬레이터 결과(통과·실패·이유)를 기록 |
| E | README·소개 페이지에 Sites를 기본 경로로 권하는 문장이 남지 않음. 버전 문자열이 모든 곳에서 `0.2.0-beta.1` |

**폐기·재검토 기준.** 다음 중 하나가 나오면 해당 브라우저를 첫 출시에서 빼고 이 문서에 이유를 적는다.
- Safari 확장 안에서 사진이 든 글이 브라우저나 앱 재시작 뒤 사라짐
- 웨일 사이드바에서 한글 입력이나 사진 넣기가 동작하지 않고, 넓은 탭으로 여는 우회도 막힘
- 스토어 심사가 "최소 기능" 같은 이유로 두 번 거절됨

이때도 크롬판 출시는 막지 않는다.

**실기기에서만 확인되는 것.** 실제 iPhone·iPad의 한글 키보드 입력, 저장 한도, 백그라운드 정리는 시뮬레이터로 증명할 수 없다. TestFlight 베타에서 지원이 직접 확인하기 전에는 iOS를 "확인됨"으로 쓰지 않는다.

## 6. 결정

### 확정된 결정

- 2026-11-30: 기본 설치 경로를 ChatGPT Sites에서 브라우저 확장으로 옮긴다. 대상은 크롬·웨일·Safari다. 과금은 하지 않는다.
- 2026-11-30: 앱의 WordPress 흔적을 지우고, 대표 아이콘부터 바꾼다.
- 2026-11-30: 이 계획의 생성 이미지(시안, 앱 아이콘)는 모두 ChatGPT의 GPT Image로 만든다(`gpt-image` 스킬). 지원이 고른 앱 아이콘 원본이 정본이고, 이후에는 크기만 줄여 쓴다.
- 2026-11-30: Sites판은 beta.3에서 멈추고 "실험판"으로 표시한다. 코드는 지우지 않는다. 혼자 저장 방식 셋을 1.0 수준으로 끌고 가기는 어렵고, 2027-02부터 요금도 붙기 때문이다.
- 2026-11-30: 확장판 첫 버전은 `0.2.0-beta.1`이다. 배포 경로가 바뀌니 둘째 자리를 올린다.
- 2026-11-30: iPad를 첫 출시에 넣을지는 D의 iPad 시뮬레이터 결과를 보고 정한다. 통과하면 Mac과 함께 TestFlight에 올리고, 실기기 확인은 TestFlight에서 지원이 한다.
- 2026-11-30: 워크스트림 A2·A3, B, C·D·E는 각각 브랜치 push, PR 생성(열린 상태), Codex 리뷰 대응까지 사전 승인한다. merge, 자동 머지, `jiwon-approved` 라벨, 스토어 제출은 여전히 지원이 한다.
- 2026-12-02 (A1): 시각 방향은 C "청록 잉크"다. 배경 `#FFFFFF`, 앱 막대 `#E6F2F1`, 글자 `#102A2A`, 강조 `#0B7A75`, UI 서체 IBM Plex Sans KR(OFL). 시안은 `docs/design/direction-c-teal-mockup.png`다. 시안 오른쪽 패널의 칸(글꼴 크기·줄 간격 등)과 왼쪽 위 펜촉 아이콘은 GPT Image가 지어낸 것이라, A2는 이 시안의 색과 상단 막대 모양만 따르고 배치는 지금 화면을 유지한다.
- 2026-12-02 (A1): 앱 아이콘 정본은 `docs/design/app-icon-source.png`다. 청록 `#0B7A75`을 모서리까지 채운 정사각형 위에 굵고 둥근 흰 소문자 w가 있고, 그 위에 아래를 향한 흰 만년필 펜촉이 떠 있다. GPT Image 원본 그대로이며 1254×1254px, 투명 영역 없음, OpenAI C2PA 출처 정보가 들어 있다. 둥근 모서리는 각 플랫폼이 깎으므로 원본에 넣지 않았다.
- 2026-12-02 (A1): "W 글자를 쓰지 않는다"는 처음 기준을 푼다. 그누보드의 S, XE의 Xe처럼 이름의 알파벳을 로고로 삼는 쪽을 지원이 골랐다. 계속 피하는 것은 원 안에 든 W(WordPress·Volkswagen), 세리프 W, 방패 안의 WB(Warner Bros.)다.
- 2026-12-02 (A1): 16·32px에서는 펜촉이 점으로 보이고 둥근 w 실루엣만 남는다. 지원이 이 모습을 펜촉을 더 키운 안(약 1.7배·2배)과 나란히 본 뒤 이 아이콘을 확정했다. A2에서 이것을 멈춤 사유로 삼지 않고, 작은 크기 전용 아이콘도 만들지 않는다.
- 2026-12-02 (A1) 표절 검수: Google 이미지 검색("wb monogram", "wb ligature", "W 로고 앱", "letter w pen nib logo", "w smile logo dot app")과 대조했다. 판매용 "W+펜촉" 로고는 대부분 대문자 W의 가운데 골짜기에 펜촉을 끼운 짜임이고, 둥근 소문자 w 위에 펜촉을 따로 띄운 같은 모양은 찾지 못했다. 그림을 올리는 역방향 검색(Google 렌즈, KIPRIS 도형 검색)은 아직 하지 않았다.

### 지원이 정할 것

1. **역방향 이미지 검색과 상표 검색 (C 제출 전):** 아이콘 원본을 Google 렌즈와 KIPRIS 도형 검색에 올려 비슷한 상표가 없는지 확인할지 정한다. "Wonboard"는 검색에서 이사회 운영 소프트웨어 OnBoard와 섞여 나오므로, KIPRIS에서 "원보드/Wonboard"를 소프트웨어 분류(9·42류)로 함께 검색하기를 권한다.
2. **UI 서체:** A1에서 고른 IBM Plex Sans KR을 쓰려면 글꼴 패키지(`@fontsource/ibm-plex-sans-kr`)를 새로 더해야 한다. 한글 글꼴이라 확장 꾸러미 크기도 늘어난다. 더할지, 지금의 Pretendard를 유지할지 정한다. 정하기 전까지는 Pretendard를 쓴다.

## 7. 후속 (이 계획 밖)

- **게시판에 바로 올리기.** 「공유하기」의 빈칸을 메우는 기능이다. 지원이 고른 게시판 한두 곳에서만 확장이 그 게시판의 사진 첨부와 본문 입력을 대신 채운다. 사진을 따로 호스팅할 필요가 없다. 다만 사이트 접근 권한이 필요해 세 스토어 심사가 모두 무거워지고, 게시판 화면이 바뀔 때마다 손봐야 한다. 확장판이 자리 잡은 뒤 따로 계획한다.
- 엣지·파이어폭스 스토어. 같은 ZIP으로 거의 그대로 낼 수 있다.

## 8. 기준선과 진행 기록

(실행 세션이 채운다. 날짜, 브랜치, 마지막 커밋, 시험 통과 개수, 각 게이트 결과)

### 기준선 (2026-12-02, main `1e50b19`)

- `test`: vitest 286건 통과, 노드 단위 시험 720건 통과.
- `typecheck`: 통과.
- `test:e2e`(이 맥, 크로미움·Firefox·WebKit 651건): 633건 통과, 16건 실패, 2건 건너뜀. 실패 16건은 모두 `tests/e2e/history.spec.ts`(PR #87의 실행 취소 위치 시험)이고 세 브라우저에서 같은 줄(31·81~83행)에서 실패했다. main의 CI e2e는 통과하므로 이 맥에서만 나는 실패로 본다. 원인은 조사하지 않았다.

### A2·A3 (2026-12-02, 브랜치 `claude/remove-wordpress-look`)

- 게이트 A①: `3858e9|admin-bar|Georgia`를 `apps packages site`에서 찾으면 0건.
- 게이트 A②: 앱 상단과 로그인 화면 두 곳의 원 안 세리프 W를 새 아이콘으로 바꿨다.
- 게이트 A③: `apps/client/src/assets/icons/icon-{16,32,48,128,1024}.png`는 모두 `docs/design/app-icon-source.png`를 `sips`로 줄인 것이고 투명 영역이 없다. favicon은 앱 `index.html`(16·32px)과 소개 사이트 세 쪽(32px, `build:site`가 복사)에 달았다.
- 게이트 A④: 바꾸기 전후 화면 1440px·390px, ko·en 8장을 PR 본문에 붙였다.
- 게이트 A⑤: 바꾸기 전 코드로 Manrope 문단과 사진(900×600)이 든 글의 ZIP 백업을 받고, 바꾼 코드에서 열어 Manrope로 그려지는 것과 사진 원본 크기를 확인했다.
- 막대 높이를 32px에서 48px로 올려 ⋮ 메뉴 위치를 16px 내렸다. 메뉴와 도구 줄의 겹침(8px)은 이전과 같다.
- UI 서체는 바꾸지 않았다. §6의 IBM Plex Sans KR은 저장소에 없어서 새 글꼴 패키지를 더해야 하는데, A2 금지선(새 외부 패키지 금지)에 걸린다. 지금은 Pretendard를 그대로 쓴다.
- `test:sites`(새 코드): 111건 통과.
- `test`: vitest 286건, 노드 단위 시험 720건 통과(기준선과 같음). `typecheck` 통과.
- `test:e2e`(새 코드): 633건 통과, 16건 실패, 2건 건너뜀. 실패 16건은 기준선과 같은 `history.spec.ts`의 같은 16건이다. 통과 개수가 기준선과 같으므로 기준선 게이트를 통과했다.

### B (2026-12-02, 브랜치 `claude/browser-extension-cddcc5`, main `9091d33`에서 시작)

- 시작 전 기준선(main `9091d33`): `test` vitest 286건·노드 720건 통과, `typecheck` 통과, `test:e2e` 628건 통과·21건 실패·2건 건너뜀. 실패 중 16건은 위 기준선과 같은 `history.spec.ts`이고, 5건(크로미움 맞춤법 4건, WebKit 맞춤법 1건)은 같은 시간에 확장 시험을 함께 돌린 부하로 시간이 넘친 것으로 본다. 비교는 위 기준선의 633건으로 한다.
- 게이트 B①: `build:extension`이 `dist-extension/chrome`·`whale`·`safari`와 ZIP 세 개를 만든다. ZIP은 크롬·웨일 43.40 MiB(PDF 글꼴 샌드박스 0.3MB 포함), Safari 43.27 MiB이고, 대부분이 글꼴 11종의 unicode-range 부분 파일(약 2천 개)과 맞춤법 사전(워커 6.9MB)이다.
- 게이트 B②: 노드 단위 시험(`tests/unit/extension-manifest.test.mjs`)과 확장 e2e의 첫 시험이 매니페스트를 검사한다. 크롬 `side_panel`, 웨일 `sidebar_action`·`action` 없음, 세 곳 모두 `host_permissions`·`content_scripts` 없음. `content_security_policy`는 크롬·웨일에 PDF 글꼴 샌드박스용 `sandbox` 키 하나만 있고, Safari에는 없다.
- 권한은 크롬 `unlimitedStorage`·`sidePanel`, 웨일·Safari `unlimitedStorage`다. 원보드는 `chrome.storage`를 쓰지 않아 `storage`는 넣지 않았다(쓰지 않는 권한은 크롬 웹스토어 거절 사유).
- 게이트 B③(크로미움, `test:extension`): 글과 사진 → 확장 페이지 새로 고침 → 복원, 맞춤법 제안("can built" → "can build") 표시, 시작부터 끝까지 확장 밖으로 나간 요청 0건. 통과.
- 게이트 B⑤: ZIP 백업 내려받기는 통과. PDF 직접 저장은 크롬·웨일에서 통과, Safari는 인쇄 안내. PDF용 WOFF2 해제(`woff2-encoder`, Emscripten embind)가 실행 중에 `new Function`을 쓰고, MV3 확장 페이지는 `unsafe-eval`을 허용하지 않는다(`'wasm-unsafe-eval'`로는 풀리지 않았고, fontkit 내장 WOFF2 해석기는 가변 글꼴에서 깨진다). §3.2의 "WebAssembly 없음"은 이 의존성을 놓쳤다. 지원의 결정(2026-12-02, "샌드박스로 풀기")에 따라 매니페스트 `sandbox` 페이지 `font-sandbox.html`에서 글꼴만 푼다. 이 페이지는 확장 API가 없는 별도 출처이고, `'unsafe-eval'`은 `content_security_policy.sandbox`에만 있다. 확장 페이지 정책은 기본값이다. 편집기는 숨은 iframe으로 WOFF2 바이트를 보내 풀린 바이트를 받는다(`apps/client/src/woff2.ts`의 `setWoff2Decompressor`, `apps/extension/src/fontSandboxClient.ts`). 크롬은 e2e로, 웨일 4.39는 Playwright로 한글 본문이 든 PDF를 내려받아 글자를 읽어 확인했다. Safari는 `sandbox` 지원을 확인하지 못해 키를 넣지 않았고, 「PDF로 저장」 대신 인쇄 창의 PDF 저장을 안내한다. 웹판 `pc-save.spec.ts` 10건은 바뀐 코드에서 그대로 통과한다.
- 게이트 B④ 웨일(4.39.410.14): 압축 해제한 `dist-extension/whale`을 웨일 실행 파일에 싣고(Playwright, `--load-extension`), 사이드바 페이지(`index.html?view=panel`)를 400px로 열어 한글 제목·본문과 사진을 넣고, 웨일을 완전히 끈 뒤 다시 열어 글과 사진이 복원되는 것을 확인했다. 웨일은 `sidebar_action` 매니페스트를 오류 없이 받았다. 웨일 사이드바 단추를 눌러 여는 것 자체는 화면 조작 도구가 브라우저를 클릭할 수 없어 확인하지 못했다.
- 게이트 B④ Safari: `xcrun safari-web-extension-converter`(경고 0건)로 Xcode 프로젝트를 만들고 서명 없이 빌드해 앱을 실행했고, 확장이 시스템에 등록됐다(`pluginkit`). Safari 설정에서 "서명되지 않은 확장 허용"을 켜려면 비밀번호가 필요하고, 화면 조작 도구는 Safari를 클릭할 수 없어 Safari 안의 글쓰기·재시작 확인은 하지 못했다. 지원이 할 일로 남긴다. 변환기에 `--bundle-identifier dev.wonboard.local`처럼 앱 이름과 다른 끝을 주면 앱과 확장의 식별자가 어긋나 빌드가 실패한다(D에서 참고).
- 게이트 B⑥ 좁은 폭: 400px에서 서식 막대가 한 화면에 다 보이고, 사진을 고른 뒤 설정 패널에서 폭을 240px로 바꿀 수 있으며 가로 넘침이 없다. 설정 패널은 이 폭에서 본문을 덮으므로 확장판은 900px보다 좁으면 닫힌 채 시작한다. 「넓게 열기」는 같은 편집기를 탭에서 연다.
- `test`: vitest 286건, 노드 722건(새 매니페스트 시험 2건) 통과. `typecheck`·`build:site`·`build:desktop` 통과.
- `test:e2e`(새 코드, 다른 시험과 겹치지 않게 단독 실행): 633건 통과, 16건 실패, 2건 건너뜀. 실패 16건은 기준선과 같은 `history.spec.ts`의 같은 16건이다. 통과 개수가 기준선 633건과 같다.
- `test:extension`: 5건 통과(한글 PDF 내려받기, 넓게 열기가 보던 글을 그대로 여는 것 포함).
- 「넓게 열기」는 지금 글을 저장한 뒤 `index.html?document=<id>`로 열어 같은 글을 보여 준다(Codex 리뷰 반영).

### C·D·E (2026-12-02, 브랜치 `claude/extension-store-kit-5ae3cb`, main `644b7fa`에서 시작)

계획서의 브랜치 이름은 `claude/extension-store-kit`이지만 이 작업 폴더의 브랜치 `claude/extension-store-kit-5ae3cb`를 그대로 썼다.

- 게이트 C① 꾸러미: `build:extension`이 `apps/extension/store/`(커밋된 원본)를 `dist-extension/store/`로 모으고 아이콘(128·1024)과 ZIP 세 개를 넣는다. 파일 목록과 쓰는 곳은 `docs/install/store-submission.md` 0절에 있다. 노드 단위 시험이 스크린샷 4장이 1280×800인지, 설명문 파일이 있는지, 매니페스트 요약이 132자 이하인지 본다. 아이콘 `icon-128.png`는 128×128이다.
- 스크린샷 4장(ko·en × 편집 화면·맞춤법)은 `scripts/capture-store-screenshots.mjs`가 크로미움에 실은 실제 확장에서 찍었다. 글 속 사진은 캔버스로 그린 단순한 바닷가 그림이다(생성 이미지가 아니다). 맞춤법 화면은 ko "걸을수 → 걸을 수", en "beatiful → beautiful" 제안을 보여 준다.
- 설명문에는 확인한 기능만 썼다. 게시판 바로 올리기는 쓰지 않았다. 웨일 스토어 개발자 문서는 이 환경에서 열리지 않아(WebFetch·Chrome 모두 거부) 웨일 화면 이름은 확인하지 못했고, 안내문에 그렇게 적었다.
- 게이트 D① 포장 경고: 처음에 세 가지가 나왔다. ① 한글 앱 이름이 번들 ID에서 `-------`로 바뀜 ② 항상 떠 있는 배경 페이지는 iOS에서 지원되지 않음 ③ `persistent` 키를 모름. Safari 매니페스트의 배경을 `{ scripts: [...] }`에서 `{ service_worker: "background.js" }`로 바꾸고(앱 동작은 그대로, 배경 스크립트는 단추를 누르면 탭을 여는 일만 한다) 앱 이름을 `Wonboard`, 번들 ID를 `io.github.jiwonschol.Wonboard`로 주니 0건이 됐다.
- 게이트 D② Mac Safari: Apple Development 인증서로 서명한 Mac 앱을 빌드해 실행했고 확장이 `io.github.jiwonschol.Wonboard.Extension`으로 시스템에 등록됐다(`pluginkit`). 서명한 빌드는 「서명되지 않은 확장 허용」(비밀번호 필요)이 필요 없다. Safari 안의 글쓰기·재시작 확인은 화면 조작 도구가 Safari를 누를 수 없어 하지 못했다. 지원이 할 순서는 `store-submission.md` 3-1이다.
- 게이트 D③ iPad 시뮬레이터(iPad Pro 11-inch M5, iOS 26.3): **통과.** iOS 앱을 설치하고 설정 → 앱 → Safari → 확장 프로그램에서 원보드를 켜고, Safari 주소창의 확장 단추 → 원보드로 새 탭에 편집기(베타 0.2.0-beta.1)를 열었다. 화면 키보드로 한글 제목 "가나"와 본문 "다라"를 쓰고(조합 정상), 사진 보관함에서 사진 한 장을 넣어 「브라우저에 저장됨」을 확인했다. Safari를 종료하고 다시 열자 같은 탭에 제목·본문·사진이 그대로 복원됐다. 다시 열 때 잠깐 글꼴이 늦게 그려져 글자가 네모로 보였다가 몇 초 안에 정상이 됐다. 키보드가 떠 있는 동안 사진 단추를 누르면 사진 선택 메뉴가 뜨지 않았고, 키보드를 내린 뒤 누르면 떴다(시뮬레이터에서만 그런지 모른다).
- **TestFlight에서 확인 필요:** 실기기 한글 키보드 입력, 사진이 많은 글의 저장 한도와 며칠 뒤 남아 있는지, 키보드가 떠 있을 때 사진 단추.
- 게이트 E: README와 소개 페이지는 크롬·웨일·Safari 확장을 기본으로 안내하고, Sites판은 「실험판」 절로 옮겼다(설치 문장과 코드는 그대로). 마법사(`site/install.html`)와 `docs/install/README.md`에 실험판 표시를 달았다. Mac App Store 문장은 "데스크톱판(Electron)은 올리지 않고 Safari 확장은 App Store로 배포"로 고쳤다. `site/privacy.html`에 확장판 절(`#extension`, `#extension-en`)을 넣었다.
- 버전: 0.2.0-beta.1(`build:site --write-tag`로 작업공간 package.json들과 `install-prompt.txt`를 맞췄다). 0.1.0-beta.4는 남아 있지 않다. 설치 문장이 이제 `v0.2.0-beta.1` 태그를 가리키므로, 머지 뒤 그 태그를 만들어야 Pages 배포가 통과한다(이전 버전 올리기와 같다).
- `test`: vitest 286건, 노드 723건(새 꾸러미 시험 1건) 통과. `typecheck` 통과.
- `test:extension`: 5건 통과.
- `test:e2e`(5173을 다른 작업 폴더가 쓰고 있어 커밋하지 않은 임시 설정으로 5174에서 실행, 로그인 시험의 Origin도 그 실행 동안만 5174로 바꿨다): 633건 통과, 16건 실패, 2건 건너뜀. 실패 16건은 기준선과 같은 `history.spec.ts`의 같은 16건이다. 통과 개수가 기준선 633건과 같다.

---
