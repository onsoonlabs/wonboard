# 웨일 스토어 등록 정보 (한국어·영어)

웨일 스토어 개발자 센터에서 새 확장을 등록할 때 쓰는 값이다. 웨일 문서(developers.whale.naver.com)는 이 작업 환경에서 열리지 않아, 칸 이름은 계획서 §3.4(2026-11-30 확인)의 요구 사항을 기준으로 적었다. 화면의 칸 이름이 다르면 뜻이 같은 칸에 넣는다.

올리는 파일
- 확장 ZIP: `dist-extension/store/whale/wonboard-whale-<버전>.zip`
- 아이콘 128×128: `dist-extension/store/icons/icon-128.png`
- 스크린샷 1280×800(1~4장): `dist-extension/store/screenshots/` 안의 네 장. 한국어 화면(`ko-1-editor.png`, `ko-2-spelling.png`)을 앞에 둔다.

이 ZIP은 웨일 전용 매니페스트다. 웨일 사이드바(`sidebar_action`)로 열리고, 웨일이 함께 쓸 수 없는 `action` 키는 없다. 크롬용 ZIP을 올리지 않는다.

## 이름

- 한국어: 원보드
- English: Wonboard

## 요약 (한 줄)

- 한국어: 게시판 옆에서 사진이 많은 긴 글을 씁니다. 글은 이 브라우저 안에만 저장되고 어디에도 올라가지 않습니다.
- English: Write long posts with photos beside any board. Your writing stays in this browser; nothing is uploaded.

## 자세한 설명 — 한국어

원보드는 사진이 많은 긴 글을 쓰는 무료 글쓰기 도구입니다. 공략, 사용기, 여행기처럼 오래 남길 글을 커뮤니티에 올리기 전에 한곳에서 쓰고 다듬습니다.

할 수 있는 것
- 워드프로세서처럼 제목, 굵게, 목록, 인용, 글상자, 표 같은 서식을 넣습니다.
- 사진을 원하는 자리에 넣고 폭을 조절합니다.
- 쓴 글은 목록에 모이고, 지운 글은 휴지통에서 되살립니다.
- 한국어와 영어 맞춤법 수정안을 받아 필요한 것만 고릅니다. 검사는 이 브라우저 안에서 돌고 글을 밖으로 보내지 않습니다.
- 「PC 저장」으로 글을 PDF·워드·텍스트·마크다운 파일이나 ZIP 백업으로 내려받습니다.
- 웨일 사이드바에서 열어 지금 보는 게시판 옆에서 쓰고, 「넓게 열기」로 같은 글을 넓은 탭에서 이어 씁니다.

글이 저장되는 곳
- 글과 사진은 이 브라우저의 확장 저장소에만 저장됩니다. 원보드에는 서버, 회원 가입, 분석 도구, 광고가 없고 글을 어디에도 올리지 않습니다.
- 확장을 지우면 그 안의 글과 사진도 함께 지워집니다. 지우기 전에 「PC 저장」의 「모든 글 백업」과 「파일 보관함」의 「보관함 백업」을 둘 다 받으세요. 글에 붙이지 않은 파일은 보관함 백업에만 들어갑니다.
- 다른 컴퓨터나 브라우저와 자동으로 맞춰지지 않습니다. 글을 옮길 때도 ZIP 백업을 씁니다.

원보드는 무료이고 앞으로도 유료로 바꾸지 않습니다. MIT 라이선스의 오픈소스이며, 소스 코드와 문의 창구는 GitHub에 있습니다.

## Description — English

Wonboard is a free writing tool for long posts with many photos. Write and polish guides, reviews and travel stories in one place before you post them to your communities.

What you can do
- Format like a word processor: headings, bold, lists, quotes, text boxes and tables.
- Place photos where you want them and adjust their width.
- Keep your writing in a document list, and restore deleted documents from the trash.
- Get Korean and English spelling suggestions and choose only the ones you want. Checking runs inside this browser and never sends your text anywhere.
- Use Save to PC to download a document as PDF, Word, plain text or Markdown, or as a ZIP backup.
- Open Wonboard in the Whale sidebar to write next to the board you are reading, and use "Open in a tab" to keep writing the same document in a full tab.

Where your writing is stored
- Documents and photos are stored only in this browser's extension storage. Wonboard has no server, no sign-up, no analytics and no ads, and it uploads nothing.
- Removing the extension also deletes the writing in it. Before you remove it, download both Back up all documents in Save to PC and Back up library in the file library. Files not attached to a document are only in the library backup.
- Nothing syncs to other computers or browsers. ZIP backups are also how you move writing between them.

Wonboard is free and will stay free. It is open source under the MIT license; the source code and support are on GitHub.

## 분류, 가격, 연락처

- 분류: 생산성(또는 가장 가까운 「도구」류)
- 가격: 무료
- 홈페이지: https://onsoonlabs.github.io/wonboard/
- 문의: https://github.com/onsoonlabs/wonboard/issues
- 개인정보 처리방침: https://onsoonlabs.github.io/wonboard/privacy.html#extension

## 심사 메모 (심사자에게 남기는 칸이 있으면 붙여넣기)

원보드는 사용자가 자기 글을 쓰고 보관하는 도구입니다. 글과 사진은 사용자 브라우저의 확장 저장소(IndexedDB)에만 저장되고, 다른 사용자에게 보이거나 서버로 전송되지 않습니다. 사용자끼리 콘텐츠를 주고받거나 공개하는 기능이 없으므로, 사용자 생성 콘텐츠의 필터링·관리 기능 항목은 해당하지 않습니다.

권한은 `unlimitedStorage` 하나입니다. 사진이 많은 글이 기본 저장 한도를 넘거나 저장 공간 정리로 지워지지 않게 하려고 씁니다. 웹 페이지를 읽거나 바꾸는 권한(`host_permissions`, `content_scripts`)은 없습니다.

매니페스트의 `sandbox` 페이지(`font-sandbox.html`)는 「PDF로 저장」에서 확장에 든 글꼴(WOFF2)을 풀어 PDF에 넣는 데만 씁니다. 글꼴 해제 도구가 실행 중에 코드를 만들기 때문에, `'unsafe-eval'`은 확장 API가 없는 이 샌드박스 페이지의 정책(`content_security_policy.sandbox`)에만 두었습니다. 외부에서 내려받는 코드는 없습니다.
