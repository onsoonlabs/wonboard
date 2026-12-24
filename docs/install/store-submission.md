# 스토어 제출 안내 (크롬 웹스토어 · 웨일 스토어 · App Store)

원보드 브라우저 확장을 세 스토어에 올리는 순서다. 결제, 개발자 등록, 제출은 지원이 직접 한다. 아래 순서대로 누르고, 칸마다 넣을 글은 꾸러미 폴더의 파일에서 복사한다.

## 0. 꾸러미 만들기

저장소에서 다음을 실행한다. 첫 줄은 처음 한 번과 의존성이 바뀐 뒤에만 필요하다. Node.js 버전은 `package.json`의 `engines`를 따른다.

```bash
npx -y pnpm@11.19.0 install --frozen-lockfile
npx -y pnpm@11.19.0 build:extension
```

끝나면 `dist-extension/store/`에 제출할 것이 모두 모인다. 이 폴더와 브라우저별 폴더, ZIP은 빌드할 때마다 새로 만들어지고 git에는 올라가지 않는다. 아래 3-1에서 만드는 Xcode 프로젝트와 앱(`safari-xcode`, `safari-app`, `safari-app-signed`)은 지우지 않는다. 글의 원본은 `apps/extension/store/`에 있으니 고칠 때는 그쪽을 고치고 다시 빌드한다.

| 파일 | 쓰는 곳 |
| --- | --- |
| `chrome/wonboard-chrome-<버전>.zip` | 크롬 웹스토어 「Package」 |
| `chrome/listing.ko.md`, `chrome/listing.en.md` | 크롬 「Store listing」 |
| `chrome/privacy-practices.md` | 크롬 「Privacy」 |
| `whale/wonboard-whale-<버전>.zip` | 웨일 스토어 확장 파일 |
| `whale/listing.md` | 웨일 등록 정보와 심사 메모 |
| `safari/wonboard-safari-<버전>.zip` | App Store Connect의 Safari Web Extension Packager |
| `safari/app-store.md` | App Store 설명, 키워드, 개인정보 답안, 심사 메모 |
| `icons/icon-128.png` | 크롬·웨일 아이콘(128×128) |
| `icons/icon-1024.png` | App Store가 아이콘을 따로 요구할 때(1024×1024, 투명 영역 없음) |
| `screenshots/ko-1-editor.png`, `ko-2-spelling.png`, `en-1-editor.png`, `en-2-spelling.png` | 세 스토어 스크린샷(1280×800) |

**제출 전에 한 번 확인할 것.**
- 개인정보 안내 주소 https://onsoonlabs.github.io/wonboard/privacy.html#extension 을 열어 「브라우저 확장판」 절이 보이는지 본다. 소개 사이트 배포(pages 워크플로)는 `v0.2.0-beta.1` 태그가 원격에 있어야 통과한다.
- 계획서 §6 "지원이 정할 것" 1번(아이콘 역방향 이미지 검색과 KIPRIS 상표 검색)을 할지 정한다. 제출 뒤에 아이콘을 바꾸면 세 스토어 모두 다시 심사를 받는다.

## 1. 크롬 웹스토어

1. 크롬에서 https://chrome.google.com/webstore/devconsole 을 연다. 확장을 올릴 Google 계정으로 로그인한다. **이 계정의 이메일은 나중에 바꿀 수 없다.**
2. 개발자 계약과 정책에 동의하고 등록비를 결제한다. 한 번만 내는 돈이다(알려진 금액은 US$5, 결제 화면의 금액을 확인). 국가는 대한민국을 고른다.
3. 「Account」에서 게시자 이름(Publisher name)을 정하고, 연락 이메일을 확인한다. 「Notifications」에서 심사 결과 메일을 켠다.
4. 「Add new item」 → 「Choose file」에서 `dist-extension/store/chrome/wonboard-chrome-<버전>.zip`을 고르고 「Upload」를 누른다.
5. 「Store listing」 탭: `chrome/listing.en.md`의 값을 English에, `chrome/listing.ko.md`의 값을 한국어에 넣는다. 아이콘은 `icons/icon-128.png`, 스크린샷은 언어마다 해당 언어 두 장을 올린다. 프로모션 타일은 비워 둔다.
6. 「Privacy」 탭: `chrome/privacy-practices.md`를 그대로 따른다. 단일 목적, 권한 사유 두 개(`unlimitedStorage`, `sidePanel`), 원격 코드 「No」, 데이터 수집 칸은 모두 비우고 확인 세 개는 체크, 개인정보 안내 주소.
7. 「Distribution」 탭: 공개 범위 「Public」, 지역 「All regions」, 가격은 무료다.
8. 「Test instructions」 탭이 보이면 `privacy-practices.md`의 "Remote code" 절 영어 문단을 붙여넣는다. 로그인 정보는 필요 없다고 적는다.
9. 「Submit for Review」를 누른다. 확인 창의 "심사가 끝나면 바로 게시" 체크는 켜 둔다. 끄면 심사 통과 뒤 30일 안에 직접 게시해야 한다.
10. 심사가 통과하면 스토어 주소(`https://chromewebstore.google.com/detail/…`)를 README의 「설치하기」와 `site/index.html`의 크롬 「심사 중」 자리에 넣는다.

새 게시자는 처음에 확장을 두 개까지만 게시할 수 있다. 원보드 하나면 문제없다.

## 2. 웨일 스토어

웨일 개발자 문서는 이 작업을 만든 환경에서 열리지 않아 화면 이름을 확인하지 못했다. 칸 이름이 다르면 뜻이 같은 칸에 넣는다.

1. 웨일 브라우저로 웨일 스토어 개발자 센터(https://developers.whale.naver.com)를 연다. 네이버 아이디로 로그인하고 개발자로 등록한다. 등록비는 없다.
2. 새 확장 앱 등록을 고르고 `dist-extension/store/whale/wonboard-whale-<버전>.zip`을 올린다. **크롬용 ZIP을 올리지 않는다.** 웨일용은 웨일 사이드바(`sidebar_action`)로 열리고, 웨일이 함께 쓸 수 없는 `action` 키가 없다.
3. 아이콘에 `icons/icon-128.png`, 스크린샷에 `screenshots/`의 네 장을 올린다(한국어 두 장을 앞에).
4. 이름, 요약, 자세한 설명, 분류, 연락처를 `whale/listing.md`에서 복사한다. 한국어가 기본이고 영어 칸이 있으면 영어도 넣는다.
5. 심사자에게 남기는 칸이 있으면 `whale/listing.md`의 "심사 메모"를 붙여넣는다. 사용자 생성 콘텐츠 관리 항목에 원보드가 해당하지 않는 이유가 들어 있다.
6. 심사를 요청한다. 통과하면 스토어 주소를 README와 `site/index.html`의 웨일 「심사 중」 자리에 넣는다.

## 3. App Store (Mac Safari, 그리고 iPad)

Apple Developer Program 가입이 필요하다. Mac이나 Xcode 없이 App Store Connect 웹에서 Apple이 앱을 만들어 준다.

### 3-1. 올리기 전에 내 Mac Safari에서 한 번 확인하기 (권장, 약 10분)

이 작업 세션은 Mac Safari 화면을 누를 수 없어 Mac Safari 안에서의 확인을 하지 못했다([계획서](../planning/browser-extension-plan-2026-11-30.md) §8). 서명한 Mac 앱이 Safari에 확장으로 등록되는 데까지는 확인했다. 제출 전에 지원이 한 번 해 본다.

1. 터미널에서 저장소 폴더로 가서 Xcode 프로젝트를 만든다. 앱 이름은 영어 `Wonboard`로 둔다(한글 이름을 주면 포장 도구가 번들 ID를 `com.yourCompany.-------`로 바꾼다). 스토어에 보이는 이름은 확장 안의 「원보드」 그대로다.
   ```bash
   xcrun safari-web-extension-packager dist-extension/safari --project-location dist-extension/safari-xcode --app-name Wonboard --bundle-identifier io.github.jiwonschol.Wonboard --copy-resources --no-open --no-prompt --force
   ```
   `--force`는 이미 있는 Xcode 프로젝트를 덮어쓴다. 프로젝트를 직접 고쳤다면 먼저 다른 곳에 복사해 둔다. 확장을 다시 빌드해도 Xcode 프로젝트에 복사된 파일은 옛것 그대로이므로, 새 내용을 넣으려면 이 명령을 다시 실행한다.
2. Mac 앱을 빌드한다. `<팀 ID>`는 developer.apple.com → Account → Membership details의 Team ID(영문·숫자 10자)다. Apple Development 인증서로 서명하면 Safari가 「서명되지 않은 확장 허용」 없이도 확장을 보여 준다.
   ```bash
   xcodebuild -project dist-extension/safari-xcode/Wonboard/Wonboard.xcodeproj -scheme "Wonboard (macOS)" -configuration Debug -derivedDataPath dist-extension/safari-app-signed -allowProvisioningUpdates DEVELOPMENT_TEAM=<팀 ID> build
   ```
   ```bash
   open dist-extension/safari-app-signed/Build/Products/Debug/Wonboard.app
   ```
   서명 빌드가 실패하면 마지막 인자들을 `CODE_SIGNING_ALLOWED=NO`로 바꿔 서명 없이 빌드하고(`-derivedDataPath dist-extension/safari-app`), 아래 3번을 한다.
3. (서명 없이 빌드했을 때만) Safari → 설정 → 「고급」 → 「메뉴 막대에서 개발자용 메뉴 보기」를 켜고, 「개발자」 탭 → 「서명되지 않은 확장 프로그램 허용」을 켠다. Mac 비밀번호를 묻고, Safari를 끄면 다시 꺼진다.
4. Safari → 설정 → 「확장 프로그램」에서 원보드를 켠다. 도구 막대에 원보드 단추가 생긴다.
5. 원보드 단추를 누른다. 새 탭에 편집기가 열린다. 제목과 본문을 쓰고, 사진 한 장을 넣는다. 오른쪽 아래에 「브라우저에 저장됨」이 보이면 된다.
6. Safari를 완전히 끈다(⌘Q). 다시 열고(서명 없이 빌드했다면 3번을 다시 켜고) 원보드 단추를 누른다. 방금 쓴 글과 사진이 그대로 있으면 통과다.
7. 결과를 계획서 §8의 C·D·E 절에 한 줄 적는다. 글이나 사진이 사라지면 계획서 §5의 폐기 기준에 걸리므로 App Store 제출을 멈추고 크롬·웨일만 낸다.

같은 순서를 iPad 시뮬레이터에서 해 본 결과는 통과였다([계획서](../planning/browser-extension-plan-2026-11-30.md) §8). 시뮬레이터에서는 키보드가 떠 있는 동안 사진 단추를 눌러도 사진 선택 메뉴가 뜨지 않았고, 키보드를 내린 뒤 누르면 떴다. 실기기에서도 같은지 TestFlight에서 본다.

### 3-2. App Store Connect에 올리기

1. https://appstoreconnect.apple.com 에 로그인한다.
2. 「앱(Apps)」 → 왼쪽 위 「+」 → 「신규 앱(New App)」.
   - 플랫폼: macOS와 iOS를 모두 고른다. iPad는 iOS 앱으로 함께 나간다(iPad 시뮬레이터 결과는 계획서 §8).
   - 이름: 원보드 (쓰이고 있으면 `safari/app-store.md`의 대안)
   - 기본 언어: 한국어
   - 번들 ID: 새로 등록한다. 예: `io.github.jiwonschol.wonboard`. 한 번 정하면 바꿀 수 없다.
   - SKU: `wonboard-safari` (사용자에게 보이지 않는 내부 값)
   - 사용자 접근 권한: 「전체 접근(Full Access)」
3. 만든 앱의 「Xcode Cloud」 탭을 연다. 「Safari Web Extension Packager」 절에서 「Upload」를 누르고 `dist-extension/store/safari/wonboard-safari-<버전>.zip`을 고른다. 이 절이 보이지 않으면 「사용자 및 액세스(Users and Access)」 → 「Xcode Cloud」 탭에서 찾는다. 포장에는 멤버십에 포함된 Xcode Cloud 시간(월 25시간)이 조금 쓰인다.
   - Apple 개발자 포럼에는 이 절이 보이지 않거나 내보내기(Export)가 실패했다는 글이 있다. 그러면 Mac에서 Xcode로 직접 올리는 길이 있다: 3-1의 Xcode 프로젝트(`dist-extension/safari-xcode/Wonboard/Wonboard.xcodeproj`)를 Xcode로 열고, 번들 ID와 팀을 고른 뒤 「Product」 → 「Archive」 → 「Distribute App」 → 「App Store Connect」. 이 길은 이 작업 세션에서 해 보지 않았다.
4. 포장이 끝나면 「TestFlight」 탭에 빌드가 나타난다. 「내부 테스트(Internal Testing)」 그룹을 만들고 지원의 Apple 계정을 넣는다.
5. Mac과 iPad에 TestFlight 앱을 설치하고 원보드를 받는다. 다음을 직접 확인한다(시뮬레이터로는 증명할 수 없는 것들이다).
   - 한글 키보드로 제목·본문 입력(조합 중인 글자가 깨지지 않는지)
   - 사진 넣기, 앱과 Safari를 껐다 켠 뒤 글과 사진 복원
   - 사진을 많이 넣은 글이 며칠 뒤에도 남아 있는지(저장 한도와 정리)
   - iPad: 설정 → 앱 → Safari → 확장 프로그램에서 원보드 켜기, 주소창의 확장 단추로 열기
6. 문제가 없으면 「App Store」 탭의 제출 준비 화면에서 `safari/app-store.md`의 값으로 설명, 키워드, 지원 URL, 개인정보 처리방침 URL, 분류, 연령 등급을 채운다. 「앱 개인정보 보호」는 「데이터를 수집하지 않음」이다.
7. 스크린샷: Mac은 `screenshots/`의 1280×800 네 장을 쓴다. iPad 스크린샷은 TestFlight로 받은 실기기 화면을 찍어 올린다.
8. 「심사 정보」의 메모에 `safari/app-store.md`의 "심사 메모"를 붙여넣고, 로그인 필요는 끈다.
9. 빌드를 고르고 「심사에 제출(Submit for Review)」. 출시 방식은 「수동 출시」를 권한다. 통과 뒤 지원이 출시 시점을 고를 수 있다.
10. 출시되면 App Store 주소를 README와 `site/index.html`의 Safari 「심사 중」 자리에 넣는다.

## 4. 다음 버전을 올릴 때

1. `package.json`의 `version`을 바꾸고 `npx -y pnpm@11.19.0 build:site --write-tag`로 버전 문자열을 맞춘다. 확장 매니페스트의 `version`은 `0.2.0-beta.1` → `0.2.0.1`처럼 숫자만 남긴 값이 자동으로 들어간다. 스토어는 이전보다 큰 숫자만 받는다.
2. `build:extension`을 다시 돌리고(3-1의 Xcode 프로젝트를 쓴다면 포장 명령도 다시), 크롬은 「Package」 → 「Upload new package」, 웨일은 같은 앱의 새 버전 등록, App Store는 Packager에 새 ZIP을 올린다.
3. 권한이 바뀌었으면 크롬 「Privacy」의 권한 사유와 `privacy-practices.md`를 함께 바꾼다.
