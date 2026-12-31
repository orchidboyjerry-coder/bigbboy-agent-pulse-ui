<p align="center">
  <img src="./assets/icon.png" alt="BigBBoy Agent Pulse UI 공식 로고" width="112" />
</p>

<h1 align="center">BigBBoy Agent Pulse UI</h1>

<p align="center">
  <strong>Obsidian 그래프에서 노트 간 연결과 AI 작업을 한눈에 확인하세요 · <code>0.16.1</code> (R16)</strong>
</p>

<p align="center">
  <a href="./README.md">简体中文</a> · <a href="./README.en.md">English</a> · <a href="./README.ja.md">日本語</a> · <a href="./README.ko.md"><strong>한국어</strong></a> · <a href="./README.de.md">Deutsch</a> · <a href="./README.fr.md">Français</a> · <a href="./README.es.md">Español</a> · <a href="./README.pt-BR.md">Português (BR)</a>
</p>

그래프 뷰를 열면 노트가 실제 링크를 따라 은하를 이룹니다. 중심별과 주변의 작은 별 하나하나가 직접 열어 볼 수 있는 노트입니다. 플러그인에 내장된 Rust / WebAssembly가 별의 위치와 궤도를 계산합니다. 그래프와 데모는 AI 계정이나 개발 도구 없이 사용할 수 있습니다.

![예제 보관함에서 확인한 은하와 Codex 및 Bot 활동](./assets/r16-galaxies.png)

*예제 노트 257개와 링크 236개에 테스트 이벤트를 표시한 화면입니다. 보관함의 링크, 필터, 그룹 색상에 따라 실제 화면은 달라집니다.*

## 설치하고 처음 사용하기

1. 데스크톱용 Obsidian 1.7.2 이상에서 설정 → 커뮤니티 플러그인 → 탐색을 열고 [BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)를 검색해 설치한 뒤 활성화하세요. 이미 설치했다면 업데이트를 확인하세요.
2. 플러그인 설정이 중국어로 표시되면 ‘界面语言’에서 ‘한국어’를 선택하세요. 그래프 뷰를 열어 화면 가장자리의 제어 버튼을 펼치고 ‘그래프 전체 보기’를 누르세요. 버튼이 보이지 않으면 왼쪽 리본에 있는 궤도 모양 아이콘으로 그래프를 여세요.
3. ‘데모’를 누르면 이 기기에서 예시 활동을 계속 재생합니다. 화면에 노트가 충분하면 눈이 한 번에 3~5개를 살핍니다. ‘중지’를 누르면 실시간 보기로 돌아갑니다. 데모는 모델에 작업을 보내거나 이용 한도를 소모하지 않습니다.

**수동 설치**는 [0.16.1 릴리스](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/tag/0.16.1)의 Assets에서 `main.js`, `manifest.json`, `styles.css`를 받으세요. Obsidian을 종료하고 보관함 안의 `.obsidian/plugins/bigbboy-agent-pulse-ui/` 폴더에 세 파일을 바로 넣으세요. 업데이트할 때는 기존 `data.json`을 그대로 두세요. Obsidian을 다시 열고 플러그인을 활성화하세요.

### 예제 보관함으로 체험하기

[예제 보관함](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.1/BigBBoy-Demo-Vault-0.16.1.zip)을 받아 압축을 푼 뒤 `Vault` 폴더를 Obsidian에서 별도 보관함으로 여세요. 이 보관함에도 플러그인을 설치하고 활성화하세요. 중국어 예제 노트 257개에 링크 236개가 있으며 노트 14개는 연결이 없습니다. 그래프 필터를 해제하고 고립된 노트도 표시한 다음 ‘데모’를 누르면 여러 형태의 은하와 혜성을 볼 수 있습니다.

수동 설치용 파일 세 개는 [플러그인 ZIP](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/download/0.16.1/BigBBoy-v0.16.1-R16-Plugin.zip)으로 한 번에 받을 수도 있습니다. 압축을 풀어 위의 플러그인 폴더에 복사하세요.

## 그래프 읽기

현재 그래프에서 보이는 노트의 연결 관계를 바탕으로 중심별을 최대 7개까지 고릅니다. 표의 노트 수는 은하마다 중심별을 제외한 개수입니다.

| 노트 수 | 보이는 형태 |
| --- | --- |
| 1~12개 | 하나의 궤도 |
| 13~27개 | 여러 층으로 이루어진 성단 |
| 28개 이상 | 6~9개의 나선팔. 밀도가 높아지면 바깥 궤도도 생깁니다 |

- 링크가 없는 노트는 혜성처럼 꼬리를 남기며 이동합니다. 연결된 노트가 적으면 은하도 적게 나타납니다.
- ‘그래프 연결선 점멸’을 켜면 그래프 전체 보기로 전환할 때 실제 링크가 잠시 빛납니다. 눈이 살피는 노트를 잇는 가느다란 직선은 현재 작업 범위를 표시하며, 노트에 링크를 추가하지 않습니다.
- 노트 가장자리에서 안쪽으로 흐르는 파란색은 읽기, 바깥으로 퍼지는 빨간색은 쓰기, 청록색은 검토, 호박색은 대기, 빨간 분할 고리는 경고를 뜻합니다. 보호 대상에만 점선 보호 고리가 표시됩니다. 직접 지정한 그룹 색상과 마우스를 올릴 때의 강조 표시가 우선합니다.
- 심전도 아이콘을 누르면 ‘작업 모니터’가 열립니다. Bot 카드를 펼치고 조준점 아이콘을 누르면 작업 중인 노트를 따라갑니다. ‘노트 검토’에서 고립된 노트와 이름이 같은 노트를 확인할 수 있습니다.

## AI에 실제 작업 보내기

**Codex**를 나타내는 눈은 대기 중에도 로컬에서 노트를 살핍니다. 작업을 보내려면 이 컴퓨터에서 호환되는 Codex에 ChatGPT 계정으로 로그인하세요. Shift 키를 누른 채 노트를 눈으로 끌어 놓고 보낼 범위와 지시를 미리 확인한 뒤 전송하세요. ‘작업 모니터’에서 진행 상황을, ‘Codex 작업 및 결과’에서 답변을 확인할 수 있습니다. 기존 데스크톱 세션을 관찰하려면 해당 로컬 로그를 읽을 수 있어야 합니다.

**Grok Bot**에 직접 작업을 보내려면 Obsidian 1.11.4 이상의 SecretStorage가 필요합니다. ‘작업 모니터’ → ‘Grok Bot 연결’에서 지침을 복사한 뒤 공식 클라이언트에서 대상 Bot 전용 Webhook 루틴을 만드세요. HTTPS 주소와 Bearer 키를 입력하고 해당 아바타에 연결하세요. 노트를 그 아바타에 끌어 놓고 내용을 확인한 후 보내세요. 같은 컴퓨터가 연결되어 있고 로컬 실행과 결과 전송이 허용되어 있어야 합니다. HTTP 200은 전달 성공을 의미합니다. 진행 상황과 완료 여부는 Bot이 보낸 알림을 받아 표시합니다.

## 데이터 및 이용 조건

- 전송을 확정하면 선택한 본문과 지시가 해당 AI 서비스로 전송됩니다. 해당 계정의 이용 한도와 승인 정책이 적용됩니다. 외부로 보낼 수 없는 자료는 제외하세요.
- 이벤트 수신 주소는 기본적으로 `http://127.0.0.1:18923/event`입니다. 인증 토큰은 기본값이 비어 있습니다. 공용 기기에서는 설정을 확인하세요. Grok 연결 정보는 Obsidian의 비밀 저장소에, 작업 결과는 이 기기의 보관함별 로컬 저장소에 보관됩니다.

Copyright © 2026 orchidboy92jerry (BigBBoy). All rights reserved.

Obsidian에서 개인이 비상업적 목적으로 사용할 때만 무료입니다. 상업적 이용, 재배포, 재포장, 재라이선스, 파생물 제작 및 공개에는 저작권자의 사전 서면 허가가 필요합니다. 공개된 소스 코드에 오픈소스 라이선스가 부여되지는 않습니다. 자세한 내용은 [LICENSE](./LICENSE)를 확인하세요.
