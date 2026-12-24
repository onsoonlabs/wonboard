# 크롬 웹스토어 「Privacy」 탭 답안

심사자는 영어로 읽으므로 칸에는 영어 문장을 붙여넣는다. 각 영어 문장 밑의 한국어는 지원이 내용을 확인하라고 단 번역이고, 붙여넣지 않는다.

이 답안은 실제 매니페스트(`dist-extension/chrome/manifest.json`)를 기준으로 썼다. 권한은 `unlimitedStorage`와 `sidePanel` 둘뿐이다. `host_permissions`, `content_scripts`, `storage`는 없다. 매니페스트 권한이 바뀌면 이 답안도 바꾼다.

## Single purpose description

Wonboard is a writing tool: it lets you write and keep long documents with photos inside the browser, in a side panel or a tab, and save them to your computer.

> 원보드는 글쓰기 도구다. 사진이 든 긴 글을 브라우저 안(사이드 패널이나 탭)에서 쓰고 보관하고, 컴퓨터에 파일로 저장한다.

## Permission justification

### unlimitedStorage

Documents and photos are stored only in the extension's own IndexedDB. Posts with many photos can exceed the default storage quota, and without this permission the browser may evict the data under storage pressure, which would delete the user's writing. The extension uploads nothing.

> 글과 사진은 확장 자신의 IndexedDB에만 저장한다. 사진이 많은 글은 기본 저장 한도를 넘을 수 있고, 이 권한이 없으면 저장 공간이 부족할 때 브라우저가 자료를 지워 사용자의 글이 사라질 수 있다. 확장은 아무것도 올리지 않는다.

### sidePanel

Clicking the toolbar button opens the editor in Chrome's side panel, so the user can write next to the community page they are reading. The side panel shows only the extension's own page; the extension does not read or change any web page.

> 도구 막대 단추를 누르면 편집기가 크롬 사이드 패널에 열려, 보고 있는 커뮤니티 페이지 옆에서 쓸 수 있다. 사이드 패널은 확장 자신의 페이지만 보여 주고, 확장은 어떤 웹 페이지도 읽거나 바꾸지 않는다.

## Remote code

「No, I am not using remote code」를 고른다.

근거: 모든 스크립트는 ZIP 안에 들어 있고, 빌드(`scripts/build-extension.mjs`)가 원격 스크립트와 인라인 스크립트가 있으면 실패한다. 확장 e2e는 모든 시험에서 확장 밖으로 나가는 요청을 막고, 하나라도 있으면 실패한다. 예외는 사용자가 「영상 열기」를 눌러 새 탭으로 여는 영상 주소와, 붙여넣기를 시험하려고 따로 연 모의 게시판 페이지뿐이다.

심사에서 매니페스트의 `sandbox` 항목과 `'unsafe-eval'`을 물으면 아래 영어 문장으로 답한다. 처음부터 「Test instructions」 탭에 넣어 두어도 된다.

> The manifest declares one sandboxed page, `font-sandbox.html`, with `'unsafe-eval'` only in `content_security_policy.sandbox`. It is used for one task: decompressing the bundled WOFF2 font files so they can be embedded in a PDF when the user clicks "Save as PDF". The decompressor (the `woff2-encoder` package, compiled with Emscripten) generates code at run time, which the default extension page policy blocks. The sandboxed page has no access to extension APIs, runs in its own origin, loads only `font-sandbox.js` from the package, and receives and returns font bytes through `postMessage`. No code is downloaded; the extension page policy (`extension_pages`) is the default.

> 번역: 매니페스트는 샌드박스 페이지 `font-sandbox.html` 하나를 선언하고, `'unsafe-eval'`은 `content_security_policy.sandbox`에만 있다. 사용자가 「PDF로 저장」을 누를 때 확장에 든 WOFF2 글꼴을 풀어 PDF에 넣는 일 하나에 쓴다. 해제 도구(Emscripten으로 만든 `woff2-encoder`)가 실행 중에 코드를 만들기 때문에 기본 확장 페이지 정책에 막힌다. 샌드박스 페이지는 확장 API에 접근할 수 없고, 별도 출처에서 돌며, 꾸러미 안의 `font-sandbox.js`만 싣고, 글꼴 바이트를 `postMessage`로 주고받는다. 내려받는 코드는 없고 확장 페이지 정책은 기본값이다.

## Data usage

「What user data do you plan to collect from users now or in the future?」의 칸은 **하나도 체크하지 않는다.** 원보드는 글과 사진을 사용자 브라우저 밖으로 보내지 않으므로, 크롬 웹스토어 정책의 "수집"(확장 밖으로 전송)에 해당하는 것이 없다.

아래 세 확인 문장은 모두 체크한다.

- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

## Privacy policy URL

https://onsoonlabs.github.io/wonboard/privacy.html#extension

(이 PR이 머지되고 소개 사이트가 다시 배포된 뒤에 `#extension` 절이 보인다. 제출 전에 주소를 열어 「브라우저 확장판」 절이 있는지 확인한다.)
