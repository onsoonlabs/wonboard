# Wonboard

**공들여 쓴 글을, 내가 활동하는 커뮤니티로.**

Wonboard는 글과 사진을 한곳에서 작성하고 보관한 뒤, 원하는 커뮤니티로 옮기기 위한 오픈소스 글쓰기 작업 공간입니다. 한국어와 영어를 함께 쓰는 사람, 사진이 많은 공략·사용기·여행기처럼 오래 남길 글을 쓰는 사람을 위해 만들고 있습니다.

> **베타입니다 (0.2.0-beta.1).** 원보드는 크롬·웨일·Safari 브라우저 확장으로 씁니다. 세 스토어에 등록하는 중이고, 등록되기 전에는 아래 링크 자리에 「심사 중」이라고 적혀 있습니다. 정식 버전은 1.0.0입니다. 아래 [베타에서 되는 것과 안 되는 것](#베타에서-되는-것과-안-되는-것)을 먼저 읽어 주세요.

## 설치하기

**원보드는 무료이고 가입이 없습니다.** 쓰는 브라우저의 스토어에서 확장을 설치하면 바로 씁니다. 글과 사진은 그 브라우저 안에만 저장되고, 원보드는 아무것도 올리지 않습니다.

| 브라우저 | 설치 | 여는 곳 |
| --- | --- | --- |
| 크롬 | 크롬 웹스토어 (심사 중) | 도구 막대의 원보드 단추를 누르면 보고 있는 페이지 옆 사이드 패널에 열립니다. 「넓게 열기」로 같은 글을 탭에서 엽니다. |
| 웨일 | 웨일 스토어 (심사 중) | 웨일 사이드바의 원보드 단추로 엽니다. 「넓게 열기」로 같은 글을 탭에서 엽니다. |
| Safari (Mac) | App Store (심사 중) | 앱을 설치하고 Safari 설정의 「확장 프로그램」에서 원보드를 켜면, 도구 막대 단추가 새 탭에 원보드를 엽니다. |

- **확장을 지우면 그 안의 글과 파일도 지워집니다.** 지우기 전에 「PC 저장」의 「모든 글 백업」과 「파일 보관함」의 「보관함 백업」을 둘 다 받으세요. 담기는 것과 되찾는 방법은 [지우기 전에 받을 백업 두 가지](https://onsoonlabs.github.io/wonboard/privacy.html#backup)에 있습니다.
- **브라우저 사이에는 자동 동기화가 없습니다.** 크롬에서 쓴 글을 Safari로 옮길 때도 ZIP 백업을 씁니다.
- **Safari판은 PDF를 바로 내려받지 못합니다.** 「PC 저장」이 인쇄 창을 안내하고, 인쇄 창에서 「PDF로 저장」을 고릅니다. 워드·텍스트·마크다운·ZIP은 다른 브라우저와 같습니다.
- 심사를 기다리지 않고 소스로 직접 빌드해 열려면 [확장을 직접 빌드해 열기](#확장을-직접-빌드해-열기-chrome)를 보세요. 개발에 익숙한 사람을 위한 방법입니다.
- iPhone·iPad의 Safari 확장은 TestFlight 베타에서 확인한 뒤에 엽니다. 아직 실기기에서 확인한 적이 없습니다.
- 확장이 쓰는 권한은 저장 한도를 없애는 `unlimitedStorage`와 크롬의 사이드 패널(`sidePanel`)뿐입니다. 웹 페이지를 읽거나 바꾸는 권한은 없습니다.

그 밖의 판
- **[데스크톱판](#데스크톱판)**: Mac에서 직접 빌드해 쓰는 보조용입니다. 설치 파일은 배포하지 않습니다.
- **[Sites판](#sites판-실험판)**: 자기 ChatGPT 사이트에 설치하는 실험판입니다. 새로 쓰기 시작한다면 브라우저 확장을 쓰세요.

## 베타에서 되는 것과 안 되는 것

> 이 문서는 지금 소스 기준입니다. 태그 `v0.2.0-beta.1`로 받은 원보드는 **마크다운·워드 파일에 촬영 위치가 든 JPEG 원본을 그대로 넣고**, 「게시판용으로 옮기기」가 없습니다. [다른 점 전체](https://onsoonlabs.github.io/wonboard/privacy.html#released)

- **무료입니다.** 원보드는 전면 무료이고 앞으로도 유료로 바꾸지 않습니다. 가입도, 광고도, 분석 도구도 없습니다.
- **글은 내 브라우저 안에만 있습니다.** 확장판은 서버가 없고 글과 사진을 어디에도 올리지 않습니다. 그래서 「공유하기」의 공유 링크도 없습니다. 「공유하기」를 누르면 「게시판용으로 옮기기」가 열립니다. 글과 사진을 순서대로 하나씩 복사해 붙여 넣으세요. 사진 붙여넣기를 지원하지 않는 게시판에는 사진을 저장해 첨부하세요.
- **데스크톱판은 직접 빌드하는 보조용입니다.** 베타 동안에는 설치 파일을 배포하지 않습니다. 데스크톱판(Electron)은 Mac App Store에 올리지 않습니다. Safari 확장은 App Store로 배포합니다.
- **Windows 데스크톱판은 베타에서 뺍니다.** 실제 Windows 기기에서 확인한 적이 없습니다. Windows에서는 크롬이나 웨일 확장을 쓰세요.
- **글을 옮기는 길은 ZIP 백업입니다.** 브라우저 확장, 데스크톱판, Sites판 사이에는 자동 동기화가 없습니다. 한쪽에서 「PC 저장」의 백업(.zip)을 받아 다른 쪽의 「백업 가져오기」로 엽니다.
- **Sites판은 실험판입니다.** 0.1.0-beta 동안 기본 설치 경로였지만, 2027년 2월부터 ChatGPT Sites 호스팅에 요금이 붙고 다른 사람의 계정에서 설치해 본 적이 없어 실험판으로 돌렸습니다. 코드와 설치 안내는 그대로 둡니다.
- 글과 사진이 어디에 저장되고 무엇이 밖으로 나가는지는 [개인정보·저장 안내](https://onsoonlabs.github.io/wonboard/privacy.html)에, 문의와 문제 제기는 [GitHub Issues](https://github.com/onsoonlabs/wonboard/issues)에 있습니다. 두 곳 모두 앱의 「더 보기」에서 열 수 있습니다.

## 왜 원보드인가

좋은 글을 쓰는 일에는 이미 충분한 시간과 정성이 들어갑니다. 그런데 게시판마다 다른 편집기, 첨부 개수 제한, 사진을 외부에 올리고 주소를 붙이는 작업, 붙여넣은 뒤 다시 맞추는 줄바꿈까지 작성자의 몫이 되곤 합니다.

원보드는 그 반복 작업을 줄이려 합니다. 익숙한 커뮤니티와 독자는 그대로 두고, 글을 쓰는 공간을 더 편하게 만드는 것이 목적입니다. 새 커뮤니티로 이주하거나 개인 블로그를 운영할 필요 없이 자신의 글과 사진을 관리하면서 원하는 곳에 게시할 수 있는 도구를 지향합니다.

## Sites판 (실험판)

> **실험판입니다.** Sites판은 자기 ChatGPT 사이트(Sites)에 설치하는 판입니다. 새로 쓰기 시작한다면 위의 [브라우저 확장](#설치하기)을 쓰세요. Sites판에만 있는 것은 「공유하기」(게시용 사진 주소와 HTML 준비)이고, 그 대신 ChatGPT 유료 요금제가 필요하고 공개 사진이 내 Sites 사용량을 씁니다.

Sites판은 자신의 ChatGPT 사이트에 설치해 글과 사진을 보관합니다. 로그인은 ChatGPT 로그인 하나입니다.

1. [설치 마법사](https://onsoonlabs.github.io/wonboard/install.html)를 엽니다. 단계마다 할 일과 확인할 화면을 보여 주고, 3단계에서 설치 문장을 복사합니다. 마법사 없이 하려면 [설치 문장](docs/install/install-prompt.txt)을 통째로 복사합니다.
2. ChatGPT 화면 위쪽에서 **Work**를 고르고(처음 열면 Chat이 골라져 있고, Chat에는 Sites가 없습니다) 입력창에 설치 문장을 붙여넣어 보냅니다. 그러면 ChatGPT가 설치 문장에 적힌 버전(태그)의 코드를 가져와 내 사이트에 배포합니다. 같은 설치 문장으로 설치한 사람은 같은 버전을 받습니다.
3. 배포가 끝나면 열리는 사이트 미리보기 화면(없으면 사이트 주소를 새 탭에서 열고 사이트를 만든 계정으로 로그인)에서 원보드의 안내를 확인합니다. 새 사이트를 처음 연 로그인 계정이 소유자가 되고, 안내를 확인하면 글쓰기 공간이 열립니다.
4. 각 단계에서 보게 될 화면, 막혔을 때 할 일, 그만 쓰는 방법은 [단계별 설치 안내](docs/install/README.md)에 있습니다.

이미 설치한 사이트를 새 버전으로 바꾸려면 [새 버전으로 올리기](docs/install/README.md#새-버전으로-올리기)를 따르세요. 올리기 전에 「PC 저장」에서 「모든 글 백업」을 받고, 그 메뉴가 없는 버전에서는 글마다 ZIP 백업을 받습니다. 새 사이트를 만들지 않고 지금 사이트에 배포합니다. 이 절차는 아직 실제 사이트에서 해 본 적이 없습니다.

**ChatGPT Plus·Pro·Business·Enterprise·Edu 유료 요금제가 필요합니다. Free·Go에서는 Sites를 사용할 수 없습니다.** 무료 요금제에서는 브라우저 확장을 쓰세요. 제공 여부와 한도는 [공식 앱 문서](https://learn.chatgpt.com/docs/sites?surface=app)를 확인하세요. 출시 시점 EEA·스위스·영국에서는 Sites 사용이나 공개 게시에 제한이 있었고, 제한 범위는 요금제에 따라 다를 수 있습니다. [공식 도움말](https://help.openai.com/en/articles/20001339-creating-and-managing-chatgpt-sites)의 지역 안내를 확인하세요.

**다른 사람의 계정에서는 아직 확인되지 않음.** 2026-10-18에 만든 사람의 Plus 계정으로 ChatGPT 웹의 Work 화면에서 끝까지 설치해 보았습니다. 다른 사람의 계정과 데스크톱 앱에서의 설치는 확인한 적이 없습니다.


### 내 글과 공개 사진

원보드의 글 목록·초안·원본 사진은 소유자 계정으로 접근을 제한합니다. 「공유하기」에서 공개한 사진과 글 사본, 「파일 보관함」에서 만든 파일 링크만 외부 주소로 제공하며, 주소를 아는 사람은 보거나 복사할 수 있습니다. 게시판용 사진에는 글 제목이나 원본 파일 이름이 함께 전달되고, 파일 링크는 원본을 그대로 줍니다. 자세한 범위는 [개인정보·저장 안내](https://onsoonlabs.github.io/wonboard/privacy.html)에 있습니다. 공개 사진은 내 ChatGPT 요금제의 Sites 사용량을 쓰니 아래 [게시판 사진과 ChatGPT 요금](#게시판-사진과-chatgpt-요금)을 먼저 읽으세요. Sites는 베타이므로 별도 ZIP 백업을 보관하세요.

**워크스페이스 편집자로 초대한 사람은 Site의 실제 DB와 초안을 읽을 수 있습니다.** 원보드의 소유자 검사는 플랫폼 편집자의 접근을 막지 않습니다. 신뢰할 수 있는 사람에게만 편집 권한을 주세요. [공동 편집 안내](https://learn.chatgpt.com/docs/sites?surface=app#collaborate-on-a-site)

### 게시판 사진과 ChatGPT 요금

원보드는 무료지만, 원보드가 설치되는 Sites는 내 ChatGPT 요금제의 사용량을 씁니다. 게시판에 붙인 사진은 독자가 열 때마다 이 사용량이 쌓입니다. Sites 호스팅은 2027년 1월 31일까지 무료이고, 2027년 2월 1일부터 월 기본 제공량을 넘는 사용량에 요금이 붙습니다. ([Sites 사용량과 비용](https://learn.chatgpt.com/ko-KR/docs/sites/usage-and-cost), 2026-12-02 확인)

**1. 내 요금제가 주는 양.** Plus는 월 125크레딧, Pro는 월 375크레딧, Business는 좌석당 월 125크레딧입니다. Enterprise는 조직의 계약 크레딧에서 빠지고, Edu는 공식 안내에 양이 없으니 관리자에게 확인하세요. 이 양은 내 모든 사이트가 나눠 쓰고, 원보드 사이트는 글과 사진을 저장하므로 그중 매달 25크레딧을 먼저 씁니다.

**2. 그 양이면 사진을 몇 번 열 수 있나.** 사진 한 장을 한 번 불러올 때마다 요청 1건이 쌓이고, 요청 10만 건에 15크레딧이 듭니다. 원보드의 25크레딧을 빼면 Plus는 사진 약 66만 번(사진 10장이 든 글을 약 6만 6천 번), Pro는 사진 약 233만 번(사진 10장 글을 약 23만 번)입니다. Business는 좌석 하나 기준으로 Plus와 같습니다. 같은 사람이 다시 열어도 다시 셀 수 있고, 다른 사이트가 쓰는 만큼 더 빨리 닿습니다. 2027년 1월부터 ChatGPT 앱에서 사이트 사용량을 볼 수 있을 예정입니다.

**3. 넘으면 어떻게 되나: 아직 모릅니다.** 기본 제공량을 넘었을 때 사이트가 멈추는지, 가진 크레딧이나 카드로 결제되는지는 OpenAI가 아직 밝히지 않았습니다. 그러니 **크레딧 자동 충전을 끄고 쓰세요.** 자동 충전은 크레딧이 줄면 등록된 카드로 크레딧을 사는 기능이고, ChatGPT 설정의 Usage(사용량)에서 켜고 끕니다. 꼭 켜 두어야 한다면 월 최대 지출을 정하세요. ([크레딧 자동 충전 도움말](https://help.openai.com/en/articles/12642688))

사진 공개를 거둬도 게시판 글에 남은 주소로 들어오는 요청은 계속 셀 수 있습니다. 요청을 확실히 멈추려면 게시판 글에서 사진을 지우거나 사이트를 내리세요.

### 소유자와 개인정보

Sites판은 ChatGPT 로그인을 사용합니다. 소유자가 아직 없는 새 사이트에 처음 로그인한 계정이 소유자로 기록되고, 그 뒤에는 다른 계정이 로그인해도 글과 사진을 열 수 없습니다. 그래서 배포가 끝나면 사이트 접근 범위를 넓히기 전에 설치한 본인이 먼저 로그인합니다. 회사·학교 워크스페이스의 관리자처럼 다른 계정이 먼저 로그인해 소유자가 잘못 정해졌다면 환경 값 `WONBOARD_OWNER_ID`로 바로잡습니다. 이 값이 있으면 기록된 소유자보다 우선합니다. 순서는 [단계별 설치 안내](docs/install/README.md#소유자를-직접-정하거나-바로잡기)에, 환경 값 설정 방법은 [공식 설정 안내](https://learn.chatgpt.com/docs/sites?surface=app#configure-runtime-environment-values)에 있습니다. 이름·이메일로 소유자를 지정하지 않습니다.

원보드는 중앙 서버, 회원 DB, 분석 도구를 두지 않습니다. 판별 저장 위치, 밖으로 나가는 것, 수집하지 않는 것은 [개인정보·저장 안내](https://onsoonlabs.github.io/wonboard/privacy.html)(한국어·영어) 한 페이지에 모았습니다. 사이트를 다른 사람이 방문하게 한다면 방문자에게 정보의 수집·이용을 설명할 책임은 설치한 본인에게 있습니다.

### 그만 쓰기

삭제 전에 [지우거나 옮기기 전에 할 일](https://onsoonlabs.github.io/wonboard/privacy.html#backup)을 순서대로 끝내세요. 원보드를 쓴 모든 브라우저에서 저장하지 못한 편집을 먼저 복구하고, 그다음 글과 보관함 파일을 백업합니다. 사이트를 지워도 내 브라우저에 남는 자료와 지우는 방법은 [지우는 방법](https://onsoonlabs.github.io/wonboard/privacy.html#delete)에 있습니다. [Site 삭제 안내](https://learn.chatgpt.com/docs/sites?surface=app#take-down-or-delete-a-site)를 따라 삭제한 Site는 복원할 수 없습니다. 연결된 저장소의 삭제 범위는 별도로 확인해야 합니다. 이미 게시판에 붙인 사진이나 다른 사람이 내려받은 사본은 회수되지 않습니다.

### Sites 기능별 공식 안내

Sites 기능은 다음 문서를 정본으로 참조합니다. 원보드의 저장·공유 동작과 플랫폼의 공개 설정은 함께 확인하세요.

| 필요한 안내 | 공식 문서 절 |
| --- | --- |
| 시작하기 | [Get started with Sites](https://learn.chatgpt.com/docs/sites?surface=app#get-started-with-sites) |
| 버전·배포 | [Understand projects, versions, and deployments](https://learn.chatgpt.com/docs/sites?surface=app#understand-projects-versions-and-deployments) |
| 글·사진 저장소 | [Choose a supported site shape](https://learn.chatgpt.com/docs/sites?surface=app#choose-a-supported-site-shape) |
| ChatGPT 로그인 | [Add Sign in with ChatGPT](https://learn.chatgpt.com/docs/sites?surface=app#add-sign-in-with-chatgpt) |
| 접근·공개 범위 | [Control access and secrets](https://learn.chatgpt.com/docs/sites?surface=app#control-access-and-secrets) |
| 공유 전 점검 | [Review before you share](https://learn.chatgpt.com/docs/sites?surface=app#review-before-you-share) |
| 한도·지원 범위 | [Understand limits and unsupported uses](https://learn.chatgpt.com/docs/sites?surface=app#understand-limits-and-unsupported-uses) |

## 데스크톱판

데스크톱판은 브라우저 밖의 앱이 필요할 때 직접 빌드해 쓰는 보조용입니다. 로그인 없이 글과 사진을 이 컴퓨터에만 저장하고, 공유 기능은 없습니다.

- 베타 동안 설치 파일을 배포하지 않습니다. 서명한 설치 파일은 정식 버전 때 다시 정합니다. 쓰려면 [데스크톱 문서](docs/desktop.md)를 따라 직접 빌드합니다.
- 확인된 것은 2026-09-09에 Apple Silicon Mac에서 수동으로 한 번 한 작성·저장·재실행 복원이 전부입니다. Intel Mac과 실제 키보드의 한글 조합 입력은 확인된 적이 없습니다.
- Windows는 실기기에서 확인한 적이 없어 베타에서 뺍니다.
- 브라우저 확장이나 Sites판과 글을 주고받으려면 「PC 저장」의 백업(.zip)과 「백업 가져오기」를 씁니다. 자동 동기화는 넣지 않습니다.
- 데스크톱판(Electron)은 Mac App Store에 올리지 않습니다. App Store에 올리는 것은 Safari 확장입니다.

## 우리가 만들고 싶은 경험

1. **내 글을 모아 둡니다.** 글 목록에서 초안을 찾고 이어 씁니다.
2. **글에 집중합니다.** 워드프로세서처럼 서식을 지정하고 사진을 원하는 위치에 넣어 크기를 조절합니다.
3. **필요한 만큼만 다듬습니다.** 한영 통합 맞춤법 검사는 수정안을 제시하되 문체를 대신 결정하지 않습니다. 그대로 두고 넘어가는 것도 자연스러운 선택입니다.
4. **원하는 곳으로 옮깁니다.** 「공유하기」가 게시용 이미지 URL과 HTML을 준비해 같은 글을 여러 커뮤니티에 옮기는 수고를 줄입니다. 「PC 저장」은 글을 PDF·워드·텍스트·마크다운 파일이나 백업(.zip)으로 남깁니다.

외부 사이트가 허용하는 HTML·글꼴·이미지 정책은 서로 다릅니다. 문단과 사진 배치를 가능한 한 잘 유지하는 것이 목표이며 모든 커뮤니티에서 완전히 동일한 표시를 보장하지 않습니다.

## 사람을 위한 편집기, 공유하는 코드

글을 쓰는 주체는 사람입니다. AI가 없어도 기본적인 작성 경험이 성립해야 하며, 문장 재작성이나 외부 AI API 키 입력을 필수로 요구하지 않습니다.

브라우저 확장, 데스크톱판, Sites판, 개발자용 로컬 웹은 편집기·문서 형식·렌더링·번역을 공유하는 monorepo로 개발합니다. Wonboard Core는 저장과 공개를 이어 주며, 장기적으로 쉽게 수정할 수 있는 게시판 기반을 지향합니다. 에이전트가 설치와 수정을 돕기 좋은 구조와 MCP 지원도 방향에 포함되지만 아직 완성된 기능은 아닙니다.

## 개발 상태

- **버전:** 0.2.0-beta.1. 화면 위쪽 막대와 「더 보기」에 베타 표시와 버전 번호가 나옵니다.
- **편집기(세 판 공통):** 글 목록, 서식, 글상자·표, 사진 삽입·크기 조절, 영상 링크, 미리보기, 휴지통, 파일 보관함, 「PC 저장」(PDF·워드·텍스트·마크다운·ZIP 백업)과 「백업 가져오기」를 구현했습니다.
- **브라우저 확장(크롬·웨일·Safari):** 같은 편집기를 확장 페이지로 띄우고, 글과 사진을 브라우저 안(IndexedDB)에 저장합니다. 크롬은 자동 시험으로, 웨일은 압축 해제한 확장으로 작성·사진·재시작 복원을 확인했습니다. Mac Safari와 iPad 시뮬레이터의 확인 결과는 [확장 계획서](docs/planning/browser-extension-plan-2026-11-30.md) §8에 있습니다. 스토어 제출 순서는 [스토어 제출 안내](docs/install/store-submission.md)에 있습니다.
- **Sites판(실험판):** 개인 문서 저장, 비공개 원본과 공개 게시 이미지 분리, 「공유하기」(사진 공개와 HTML 준비)를 구현했습니다. 실제 설치와 동작은 만든 사람의 계정에서만 확인했고, 다른 계정과 운영 안정성 검증은 남아 있습니다.
- **데스크톱판:** 공유 편집기와 이 컴퓨터 저장을 구현했습니다. 확인 범위와 빠진 것은 [데스크톱판](#데스크톱판)에 적었습니다.
- **한영 통합 검사:** 자체 검사기가 한국어 철자·띄어쓰기와 영어 철자·일부 문법 수정안을 제공합니다. [정확도 재점검](https://github.com/onsoonlabs/wonboard/issues/6)이 진행 중이며 문맥 전체를 판단하지는 못합니다.
- **설치:** 확장은 세 스토어에 등록하는 중입니다. Sites판의 설치 문장과 단계별 안내는 실험판으로 남겨 두었고, 다른 계정에서의 설치는 확인되지 않았습니다.
- **향후 작업:** 게시판 프리셋, MCP, 저장·게시의 운영 안정성 검증이 남아 있습니다.

브라우저 확장·데스크톱판·Sites판·로컬 웹의 글은 자동으로 맞춰지지 않습니다. 판 사이로 글을 옮길 때는 ZIP 백업과 「백업 가져오기」를 쓰고, 중요한 글은 별도로 백업해 주세요.

## English

Wonboard is an open-source workspace for people who write thoughtful, image-rich posts and publish them to their communities. Write in a familiar editor, keep drafts together, and reduce repeated formatting and attachment work across forums.

Wonboard is in beta (0.2.0-beta.1). It is free and will stay free, with no sign-up, no ads and no analytics. Wonboard runs as a browser extension for Chrome, Whale and Safari (Mac); the store listings are under review, so the links below say "under review" until they are published. In Chrome it opens in the side panel next to the page you are reading, in Whale it opens in the Whale sidebar, and in Safari the toolbar button opens it in a new tab. Documents and photos are stored only in that browser's extension storage and nothing is uploaded, so the extension has no share links: choose Share, then copy and paste each part in order. If the board blocks pasted photos, save and attach them. **Removing the extension also deletes its writing,** so download both backups first: Back up all documents in Save to PC, and Back up library in the file library ([what each one holds](https://onsoonlabs.github.io/wonboard/privacy.html#backup-en)). This page describes the current source. Wonboard built from the `v0.2.0-beta.1` tag puts original JPEG photos, including any location data, into Markdown and Word files and has no board transfer screen ([all differences](https://onsoonlabs.github.io/wonboard/privacy.html#released-en)). The Safari edition cannot download a PDF directly and suggests saving a PDF from the print window instead. Safari on iPhone and iPad will open after it has been checked in TestFlight. The extension asks only for `unlimitedStorage` and, in Chrome, `sidePanel`; it cannot read or change web pages.

- Chrome: Chrome Web Store (under review)
- Whale: Whale Store (under review)
- Safari (Mac): App Store (under review)

The Sites edition, which you install on your own ChatGPT site, is now experimental. It was the main installation path during 0.1.0-beta, but ChatGPT Sites hosting is charged from February 1, 2027 and installation has never been verified on another person's account. Its code and the Korean [step-by-step guide](docs/install/README.md) remain for people who need Share, which prepares public photo URLs and HTML; Share requires a paid ChatGPT plan, and every time a reader opens a shared photo it uses your plan's Sites allowance ([Sites usage and cost](https://learn.chatgpt.com/docs/sites/usage-and-cost), checked December 2, 2026). If you start writing now, use the browser extension.

The desktop edition is a companion for people who need an app outside the browser. It stores writing on the computer without sign-in and has no sharing. No installer is distributed during the beta, so you [build it yourself](docs/desktop.md); it has been checked by hand once on an Apple Silicon Mac, and Windows is excluded from the beta because it has never been checked on a real device. The desktop edition (Electron) is not published to the Mac App Store; the Safari extension is distributed through the App Store. Documents move between the browser extension, the desktop edition and the Sites edition through ZIP backup and restore; there is no automatic synchronization. Where data is stored and what leaves is described in the [privacy and storage guide](https://onsoonlabs.github.io/wonboard/privacy.html#english). Permanent hosting and identical rendering across all communities are not guaranteed.

## 개발자용 로컬 실행 / Developer preview

Requires Node.js 22.13+ and pnpm 11.19.0.

```sh
pnpm install
# Copy .env.example to .env.local and set the single test account there.
pnpm dev
```

Open http://127.0.0.1:5173. Korean/English writing, a collapsible document list, image insertion and resizing, an attachment sidebar, YouTube/Vimeo links, browser draft storage, preview, Save to PC (PDF, Word, text, Markdown) and ZIP backup/restore are implemented locally. Share works only in the Sites edition. Browser data can be removed by the browser or user: download backups of important drafts.

Attachment filenames follow the current document title by default; switching this off preserves the original filename. These are publishing names, not an upload: cloud hosting is not connected. Video playback options are saved with the document; external players load only in Preview and remain subject to the provider's embed permissions and browser autoplay policy.

Single-user test login is implemented through a loopback-only local server. Set `WONBOARD_LOGIN_ID` and `WONBOARD_LOGIN_PASSWORD` in the ignored `.env.local` file, then restart the server. Missing configuration denies login. Credentials are checked on the server; an HttpOnly cookie maintains an 8-hour session. Restarting the server invalidates sessions. Logout saves the current draft first; it does not delete local writing. This is an editor access gate, not encryption: someone with access to this browser's storage can still read its documents.

Both `pnpm dev` and `pnpm preview` include this temporary local authentication service. A static `dist` upload alone cannot log in. Do not expose this development/preview server publicly. This local preview does not publish or upload documents; the separate Sites test deployment has different authentication and storage requirements. The Sites edition uses ChatGPT sign-in. The board server and MCP remain unfinished. The embedded editor example is at `/examples/embedded-editor/`; its host deliberately has no persistence or image storage.

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm build:desktop
pnpm build:extension   # dist-extension/{chrome,whale,safari}, ZIPs and the store kit
pnpm exec playwright install
pnpm test:e2e
```

Web E2E tests start their own server and fail if the port is busy. To use a different port, run `WONBOARD_E2E_PORT=5183 pnpm test:e2e` (default 5173).

### 확장을 직접 빌드해 열기 (Chrome)

스토어 심사를 기다리지 않고 지금 소스를 써 보는 방법입니다. Node.js(버전은 `package.json`의 `engines`)만 있으면 되고, 위의 로컬 웹 로그인 설정(`.env.local`)은 필요 없습니다.

1. 저장소 폴더에서 `npx -y pnpm@11.19.0 install --frozen-lockfile` 다음 `npx -y pnpm@11.19.0 build:extension`을 실행합니다.
2. Chrome에서 시험용 프로필을 새로 만들고 `chrome://extensions`를 엽니다. 평소 쓰는 원보드와 글이 섞이지 않습니다.
3. 「개발자 모드」를 켜고 「압축해제된 확장 프로그램을 로드합니다」를 눌러 `dist-extension/chrome` 폴더를 고릅니다.
4. 도구 막대의 원보드 단추를 누르면 사이드 패널에 열립니다.
5. 소스를 고친 뒤에는 다시 빌드하고, 확장 목록의 **같은 카드**에서 새로고침을 누릅니다. 카드를 지우면 그 안의 글도 지워집니다.

자동 시험은 셋입니다. `pnpm test:e2e`는 로컬 웹, `pnpm test:extension`은 먼저 빌드한 확장, `pnpm test:sites`는 Sites판을 봅니다.

The browser extension is the main edition; the experimental Sites edition remains for hosted sharing. Store submission steps are in the Korean [store submission guide](docs/install/store-submission.md). The earlier [storage decision record](docs/planning/storage-decision.md) preserves historical alternatives, not the current installation experience.

## 소식과 문제 제기

문의 창구는 [GitHub Issues](https://github.com/onsoonlabs/wonboard/issues)입니다. 문제와 제안을 남겨 주세요. 새 버전 소식은 [Releases](https://github.com/onsoonlabs/wonboard/releases)와 [릴리스 RSS](https://github.com/onsoonlabs/wonboard/releases.atom)에 올라옵니다.

See the [document format](docs/architecture/document-v1.md) and [Gnuboard dependency research](docs/reference/gnuboard-open-source.md). Wonboard's own code is MIT; third-party components retain their respective licenses. See `public/THIRD_PARTY_NOTICES.txt` and any component-specific notices included with the version you use.
