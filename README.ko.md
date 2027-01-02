# BigBBoy Agent Pulse UI

[简体中文](./README.md) · [English](./README.en.md) · [日本語](./README.ja.md) · **한국어** · [Deutsch](./README.de.md) · [Français](./README.fr.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md)

**0.20.6 · 데스크톱 전용**

## 로컬 작업 기록

설정에서 AI와 MCP 클라이언트별로 키를 발급하거나 취소하세요. 최대 7일의 작업 기록, 노트 변경, 세션 트리, 시간별 토큰 사용량을 볼 수 있습니다. 서명과 자체 보고는 신고로 구분하며 비용이나 한도 자료가 없으면 확인할 수 없다고 표시합니다. 실제 시각에 맞춰 0.5× / 1× / 2× 재생합니다.

[0.20.6 · MCP / REST / JSON](./docs/local-monitoring.md#individual-clients)

## 핵심 기능

그래프와 검사는 외부 AI 없이 동작합니다. 세 파일을 같은 플러그인 폴더에 둡니다. 업데이트 전에 플러그인과 설정을 백업하세요.

`.obsidian/plugins/bigbboy-agent-pulse-ui/` · `manifest.json` · `main.js` · `styles.css`

그래프에서 눈 아이콘을 눌러 패널을 엽니다. 스캔을 누르면 바로 검사하고 완료 후 결과를 한 곳에 표시합니다. 초록은 복구를, 빨간 경고는 문제를 뜻합니다.

검사는 읽기 전용입니다. 선택한 복구만 노트를 수정하며 각 복구를 취소할 수 있습니다. 기본 보호 경로는 비어 있습니다. 설정에서 파일이나 폴더를 한 줄에 하나씩 추가하세요.

패널에서 활동 기록을 재생하거나 일일 보고서를 생성합니다. 눈 메뉴의 플라스크나 설정에서 테스트를 한 번 실행합니다. 다시 클릭하거나 테스트가 끝나거나 재시작하면 실시간으로 돌아갑니다. 카메라 잠금은 직접 해제할 때까지 유지됩니다. 별 크기는 링크 수와 지난 7일간 확인된 AI 읽기, 쓰기, 검색 횟수에 따라 달라집니다.

## 호스트 및 개인정보

오른쪽에 실행 중인 Codex 대화와 현재 Grok Bot 역할별로 아바타가 표시됩니다. 청록색 고리는 읽기, 회전하는 초록색은 쓰기, 회색은 대기입니다. 마우스를 올리면 제목 앞 20자가 나오고 +N에 올리면 전체 목록이 열립니다. 클릭하면 해당 작업만 강조하고 다시 클릭하면 해제합니다. 눈 메뉴에서 작업 정보를 펼칠 수 있습니다. 작업 중인 아바타는 위로 올라가고 대기 중인 아바타는 작고 흐리게 표시됩니다. 꺾인 회로선은 아바타 사이를 연결합니다. 이 보관함의 노트 작업이 없으면 설정에 따라 자동 점검이 재개됩니다.

- ChatGPT · Claude · Grok / Grok Bot
- Codex `~/.codex/sessions` · Claude Code `~/.claude/projects` · Cursor `~/.cursor/projects/*/agent-transcripts` · Gemini CLI `~/.gemini/tmp/*/chats`

눈에서 확인된 노트로만 혈관이 연결됩니다. 빨간색은 쓰기, 파란색은 읽기이며 검색은 더 가는 선입니다. 마우스를 올리면 담당자가 표시됩니다. 그래프에 초점을 두고 스페이스를 길게 누르면 추적이 잠기고 Esc로 해제됩니다. 감지된 아바타도 테스트에 참여하며, 잠그면 화면 밖을 포함한 그래프의 모든 노트를 방문합니다. 눈 패널의 활동에서 실행자, 노트, 시간으로 필터링하세요. 노트를 오른쪽 클릭하면 이전 경로도 보입니다. 확인된 작업만 집계하고 서명은 따로 표시합니다. 녹화는 클릭한 뒤 재생 화면만 저장합니다.

데스크톱은 보관소 외부의 설치 정보, 프로세스, 코딩 도구 작업 기록, 스킬과 플러그인 목록을 읽습니다. Codex 목표 상태는 읽기 전용입니다. 대화 앱의 채팅, 브라우저 캐시, 로그인 정보는 읽지 않습니다. 데스크톱 전용입니다. 호스트 탐색, 로그 읽기 및 로컬 수신에 Node.js가 필요합니다. 기기의 IndexedDB에 최근 7일간 최대 5만 건의 작업 메타데이터를 보관하고 시작할 때와 실행 중 정리합니다. 외부 분석 서비스로 전송하지 않습니다.

설정에서 호스트를 끄거나 폴더를 지정할 수 있습니다. 명시적으로 허용해야 아래 사용자 훅을 추가합니다. 기존 Node.js와 로컬 Rust 모듈로 입력을 필터링합니다. Claude Code 및 Gemini CLI의 선택적 원격 분석은 이 컴퓨터에만 전송하며 프롬프트와 불필요한 본문은 제외합니다. 기존 설정을 유지합니다. 신뢰 확인은 각 앱에서 진행합니다. 권한 해제나 정상 종료 시 추가한 항목만 제거합니다.

`~/.codex/hooks.json` · `~/.claude/settings.json` · `~/.cursor/hooks.json` · `~/.gemini/settings.json`

자격 증명은 보관소와 호출자별로 구분하고 아래 사용자 폴더에 필터와 함께 저장합니다. 보고 경로만 식별합니다. 자동 연결과 외부 보고는 기본적으로 꺼져 있으며 로컬 포트를 공유합니다. 복구하려면 먼저 연결을 해제하고 플러그인 파일 세 개와 설정을 백업에서 복원하세요.

`~/.local/share/bigbboy-agent-pulse-ui/` · `127.0.0.1` · [Hooks, OTLP, MCP, REST](./docs/local-monitoring.md)

Grok Bot 데스크톱은 로컬 프로세스, 설치 위치 및 앱 데이터로 감지합니다. 설정 → 호스트 → Grok Bot 또는 아바타 도움말에서 현재 봇 이름을 확인하세요. 현재 데스크톱 선택과 일치하는 목록만 읽고 그룹과 제거되거나 숨긴 항목은 제외합니다. 확인하지 못하면 안내를 표시하며 아바타 캐시로 추측하거나 이름을 노트와 설정에 저장하지 않습니다.

[Claude Code](https://code.claude.com/docs/en/sessions) · [Gemini CLI](https://geminicli.com/docs/cli/session-management/) · [Obsidian](https://docs.obsidian.md/Developer%20policies#Disclosures)

## 하위 에이전트

설정에서 MCP 채널과 로컬 보고자를 확인합니다. 로그는 파일 이름, 크기, 수정 시각만 확인하며 본문을 읽지 않습니다. 연결 상태는 명시적 근거가 필요합니다. AI 플러그인은 매니페스트와 활성화 목록을 바탕으로 Obsidian 그룹에 표시합니다. 플러그인 활성화만으로 수정 주체를 지정하지 않습니다. 타임라인에서 기록을 확인합니다.

로컬 보고 또는 개별 채널을 켜고 주소와 자격 증명을 복사하세요. 아바타 활동은 바깥 고리로만 표시합니다. 이 주소는 메타데이터만 받으며 노트를 제공하거나 수정하지 않습니다.

`POST /check-in` · [MCP / REST](./docs/local-monitoring.md#subagents)

## 선택적 로컬 이벤트

로컬 수신은 기본적으로 꺼져 있습니다. 설정에서 켜고 토큰을 복사하세요. 같은 루프백 주소로 JSON 객체, 배열, JSONL을 받습니다. 보고된 역할은 활동이 끝나면 사라지고 대화 앱은 연결 상태를 표시합니다. 작업을 배정하거나 수신 명령을 실행하지 않습니다.

```http
POST /event HTTP/1.1
Host: 127.0.0.1:18923
Authorization: Bearer <TOKEN>
Content-Type: application/x-ndjson

{"actor":"Editor","action":"reading","note":"Notes/Outline.md","task_id":"example-1","phase":"start"}
{"actor":"Editor","action":"idle","task_id":"example-1","phase":"done"}
```

## 빌드와 테스트

```sh
npm ci
npm run build
npm test
npm run test:rust
```

[LICENSE](./LICENSE) · [Rust dependencies](./rust/THIRD_PARTY_NOTICES.txt)
