# BigBBoy Agent Pulse UI (`v0.13.0`)

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português (BR)](./README.pt-BR.md)

> **Obsidian 기본 그래프 뷰(Graph View / Local Graph) 위에 다중 AI Agent 실시간 읽기/쓰기 펄스 빔, 실제 아바타, 동적 랭킹, 6차원 노드 텔레메트리, 5배속 리플레이를 오버레이합니다.**

- **작성자**: `orchidboy92jerry` (브랜드 **BigBBoy**)
- **버전**: `0.13.0` (Obsidian `1.7.2+` 데스크톱 지원)
- **공식 스토어**: [Obsidian Community Plugins · BigBBoy Agent Pulse UI](https://community.obsidian.md/plugins/bigbboy-agent-pulse-ui)
- **라이선스**: **All Rights Reserved** (개인 무료 사용 / 상업적 이용·재배포·2차 수정 배포 금지)

- **v0.13.0 인터랙션 및 협업 업그레이드**: 노드 호버 퀵 카드, 우클릭 메뉴, `Shift+드래그`로 Bot 아바타/Codex 아이볼 직접 할당, `Bot ↔ 노드 ↔ Codex` 3자 릴레이 스파크, 동시 쓰기 충돌 실드, 읽기/쓰기/오류 물리 피드백, 통합 타임라인 리플레이 (8개 언어 1:1 지원).

![Light Mode](./assets/hero-light.png)
![Dark Mode](./assets/hero-dark.png)

---


### v0.13.0 주요 업데이트
- **사이버 회로 안구 전면 개편**: 눈 깜빡임을 제거하고 3D 구면 공막 회로 혈관의 실시간 전류 공급(솔더 패드 점등 및 부하 서지 펄스)으로 교체했으며, 시선 선행, 곡선 스프링 이동, 대기 탐색, 1:1 줌 연동 및 클릭 탄성 카메라 추적을 추가했습니다.
- **완전 랜덤 연속 데모 모드**: 고정 5개 시나리오와 동시 연결을 제거하고 활성 봇 수, 전체 뷰포트 랜덤 노드, 개별 연결 시간(`3.6s–10.8s`), 안구 원거리 순회 리듬을 모두 독립 랜덤화했습니다.
- **8개 언어 1:1 엄격 동기화 및 비주얼 개선**: 플러그인 본체와 8개 언어 문서를 1:1로 통일하고 공식 BigBBoy 로고 아이콘과 다크 모드 고대비 빔을 적용했습니다.

## 전체 기능 안내

- **네이티브 Graph View 완벽 오버레이**: 기본 물리 엔진과 드래그를 그대로 유지하며 실제 노트 중심에 오차 없이 빔을 고정합니다. 고대비 배경 베일(라이트 `0.46` / 다크 `0.52`)로 비활성 노드를 깔끔하게 구분합니다.
- **우측 동적 랭킹 Bot 독 & 실제 아바타 매핑**: 프레임리스 아바타 열과 `44px` 동심 캡슐 카드를 원클릭 전환. 작업 중인 Agent가 자동으로 최상단으로 올라오며 대기 상태는 자동 소등됩니다.
- **동시 다중 Bot 빔 & 좌/우 채널 분리**: 왼쪽은 실제 Vault 노트 읽기/쓰기 빔(**6~8+ 동시 Agent**), 오른쪽은 Bot 간 협업 아크로 분리 표시. 실선/점선과 포트 점 스타일을 일치시키고 랭킹 순으로 레이어를 정렬합니다.
- **6차원 노드 텔레메트리 & 스포트라이트**: 상태, 연결 Bot, 읽기/쓰기 빈도, 소요 시간, 변경 요약, 의존 체인을 확인. 호버 시 무관한 빔 18% 감광, 클릭 솔로, 오류 카드 클릭 시 해당 노트로 즉시 이동.
- **1Hz 실시간 시계 · 90초 정지 경보 · 5배속 리플레이 · 볼트 건강 진단**: `▶ 5x` 리플레이, `🔥 7일 히트맵`, `🧭 고아 노트`, `🔗 누락 링크([[wikilink]] 원클릭 보완)` 제공.
- **무중단 6~8 동시 데모 & 실제/테스트 엄격 분리**: 데모 버튼을 다시 누를 때까지 연속 실행되며 `realSessions`/`testSessions`가 완벽히 분리됩니다.
- **30초 초간편 연동 (HTTP API + 무포트 JSONL)**: `http://127.0.0.1:18923` 및 `live-events.jsonl` 지원. Grok Bot / Claude Code / Codex / Python / PowerShell / cURL 템플릿 내장.

![Telemetry](./assets/telemetry-card.png)
![Audit & Replay](./assets/audit-replay.png)

---

## 설치 방법

### 방법 1: Obsidian 공식 커뮤니티 플러그인 (권장)
1. Obsidian **설정(Settings) → 커뮤니티 플러그인(Community plugins)** 에서 안전 모드를 끕니다.
2. **탐색(Browse)** 에서 **`BigBBoy Agent Pulse UI`** 를 검색해 **설치 → 활성화**합니다.
3. 이후 새 버전은 **업데이트 확인** 버튼으로 원클릭 업그레이드됩니다.

### 방법 2: GitHub Release 수동 설치
1. [최신 Release](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest) 에서 `main.js`, `manifest.json`, `styles.css` 3개 파일을 내려받습니다.
2. `<Vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/` 폴더에 넣고 플러그인 목록을 새로고침 후 활성화합니다.

### 3단계 빠른 시작
1. `Ctrl + G` (macOS `Cmd + G`) 로 Graph View를 엽니다.
2. 상단 **데모** 버튼을 눌러 6~8개 Agent 동시 작동을 확인합니다(다시 누르면 중지).
3. **설정 → BigBBoy Agent Pulse UI** 에서 연동 코드를 복사해 내 AI Agent를 연결합니다.

---

## 저작권 및 사용 안내 (All Rights Reserved)

Copyright © 2026 **`orchidboy92jerry`** (Brand: **BigBBoy**). All Rights Reserved. 개인·비상업적 용도의 Obsidian 설치 및 사용은 무료입니다. 공개된 소스는 투명성 및 Obsidian 공식 보안 심사를 위한 것이며, 서면 허가 없는 상업적 이용·재배포·2차 저작물 배포를 금지합니다.
