# App Store (Safari 확장) 등록 정보

App Store Connect에서 앱 기록을 만들고, Safari Web Extension Packager로 확장을 올린 뒤 채우는 값이다. 순서는 `docs/install/store-submission.md`의 App Store 절을 따른다.

올리는 파일
- Packager에 올릴 확장 ZIP: `dist-extension/store/safari/wonboard-safari-<버전>.zip` (`manifest.json`이 ZIP 맨 위에 있다)
- 앱 아이콘은 Packager가 확장의 아이콘으로 만든다. 따로 요구하면 `dist-extension/store/icons/icon-1024.png`(1024×1024, 투명 영역 없음)를 쓴다.
- 스크린샷: App Store는 기기별 크기를 따로 요구한다. Mac은 1280×800을 받으므로 `dist-extension/store/screenshots/`의 네 장을 쓴다. iPad·iPhone 스크린샷은 TestFlight 확인 뒤 실기기에서 찍는다(이 꾸러미에 없음).

Safari판은 사이드 패널이 없다. 도구 막대의 원보드 단추를 누르면 새 탭에서 열린다. 「PDF로 저장」 대신 인쇄 창의 「PDF로 저장」을 안내한다. 설명문은 이 차이를 반영했다.

## 기본 정보

- 이름: 원보드 (영어 현지화: Wonboard). 이름이 이미 쓰이고 있으면 「원보드 – 글쓰기」 / 「Wonboard – Writing」처럼 뒤를 붙인다.
- 부제 (30자 이하): 사진이 많은 긴 글을 쓰는 곳 / Long posts with photos
- 분류: 기본 「생산성」(Productivity), 보조 「유틸리티」(Utilities)
- 가격: 무료(0원). 앱 내 구입 없음.
- 연령 등급 설문: 모든 항목 「없음」. 사용자끼리 소통하는 기능, 웹 브라우징 기능 없음.
- 저작권: 2026 Jiwon (LICENSE와 같은 표기)
- 지원 URL: https://github.com/onsoonlabs/wonboard/issues
- 마케팅 URL: https://onsoonlabs.github.io/wonboard/
- 개인정보 처리방침 URL: https://onsoonlabs.github.io/wonboard/privacy.html#extension

## 키워드 (100자 이하, 쉼표로 구분)

- 한국어: 글쓰기,에디터,게시판,커뮤니티,사진,맞춤법,문서,메모,블로그,Safari 확장
- English: writing,editor,forum,community,photos,spelling,Korean,document,notes,Safari extension

## 설명 — 한국어

원보드는 사진이 많은 긴 글을 쓰는 무료 글쓰기 도구입니다. 공략, 사용기, 여행기처럼 오래 남길 글을 커뮤니티에 올리기 전에 한곳에서 쓰고 다듬습니다. Safari 확장으로 동작하며, 앱을 설치한 뒤 Safari 설정의 「확장 프로그램」에서 원보드를 켜면 Safari 도구 막대에 단추가 생깁니다.

할 수 있는 것
- 워드프로세서처럼 제목, 굵게, 목록, 인용, 글상자, 표 같은 서식을 넣습니다.
- 사진을 원하는 자리에 넣고 폭을 조절합니다.
- 쓴 글은 목록에 모이고, 지운 글은 휴지통에서 되살립니다.
- 한국어와 영어 맞춤법 수정안을 받아 필요한 것만 고릅니다. 검사는 Safari 안에서 돌고 글을 밖으로 보내지 않습니다.
- 「PC 저장」으로 글을 워드·텍스트·마크다운 파일이나 ZIP 백업으로 내려받고, 인쇄 창에서 PDF로 저장합니다.

글이 저장되는 곳
- 글과 사진은 이 기기의 Safari 확장 저장소에만 저장됩니다. 원보드에는 서버, 회원 가입, 분석 도구, 광고가 없고 글을 어디에도 올리지 않습니다.
- 확장이나 앱을 지우면 그 안의 글과 사진도 함께 지워집니다. 지우기 전에 「PC 저장」의 「모든 글 백업」과 「파일 보관함」의 「보관함 백업」을 둘 다 받으세요. 글에 붙이지 않은 파일은 보관함 백업에만 들어갑니다.
- 다른 기기와 자동으로 맞춰지지 않습니다. 글을 옮길 때도 ZIP 백업을 씁니다.

원보드는 무료이고 앞으로도 유료로 바꾸지 않습니다. MIT 라이선스의 오픈소스입니다.

## Description — English

Wonboard is a free writing tool for long posts with many photos. Write and polish guides, reviews and travel stories in one place before you post them to your communities. It works as a Safari extension: after installing the app, turn on Wonboard under Extensions in Safari Settings, and a Wonboard button appears in the Safari toolbar.

What you can do
- Format like a word processor: headings, bold, lists, quotes, text boxes and tables.
- Place photos where you want them and adjust their width.
- Keep your writing in a document list, and restore deleted documents from the trash.
- Get Korean and English spelling suggestions and choose only the ones you want. Checking runs inside Safari and never sends your text anywhere.
- Use Save to PC to download a document as Word, plain text or Markdown, or as a ZIP backup, and save a PDF from the print window.

Where your writing is stored
- Documents and photos are stored only in Safari's extension storage on this device. Wonboard has no server, no sign-up, no analytics and no ads, and it uploads nothing.
- Removing the extension or the app also deletes the writing in it. Before you remove it, download both Back up all documents in Save to PC and Back up library in the file library. Files not attached to a document are only in the library backup.
- Nothing syncs to other devices. ZIP backups are also how you move writing between them.

Wonboard is free and will stay free. It is open source under the MIT license.

## 앱 개인정보 보호 (App Privacy) 답안

- 「Do you or your third-party partners collect data from this app?」 → **No, we do not collect data from this app.**
- 근거: 글과 사진은 기기 안 Safari 확장 저장소에만 있고, 앱과 확장은 네트워크로 아무것도 보내지 않는다. 분석 도구·광고·로그인·서드파티 SDK가 없다. 사용자가 「PC 저장」으로 만든 파일은 사용자가 고른 곳에 저장될 뿐이다.
- 결과로 제품 페이지에 「데이터 수집 안 함(Data Not Collected)」 라벨이 붙는다.

## 심사 메모 (App Review Information → Notes)

Wonboard is a Safari Web Extension. After launching the app, enable "Wonboard" in Safari Settings > Extensions (on iOS/iPadOS: Settings > Apps > Safari > Extensions). Click the Wonboard toolbar button to open the editor in a new tab. No account or sign-in is needed; documents and photos are stored only in the extension's storage on the device and nothing is sent over the network. The only permission is unlimitedStorage, so that posts with many photos are not evicted.

- 로그인 정보(Sign-in required): 끈다. 계정이 없다.
- 연락처: 지원의 이름·이메일·전화(App Store Connect가 요구하는 칸).
