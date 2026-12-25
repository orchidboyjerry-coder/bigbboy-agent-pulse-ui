# BigBBoy Agent Pulse UI

[简体中文](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.md) · [English](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.en.md) · [日本語](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.ja.md) · **한국어** · [Deutsch](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.de.md) · [Français](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.fr.md) · [Español](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.es.md) · [Português](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/blob/main/README.pt-BR.md)

**Obsidian 기본 그래프 뷰(Graph View)** 위에 그대로 겹쳐 표시되는 실시간 멀티 Agent 읽기/쓰기 펄스 시각화 플러그인입니다.

![BigBBoy Agent Pulse UI — 네이티브 그래프 뷰 실시간 펄스 오버레이](https://raw.githubusercontent.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/main/assets/preview.png)

## 핵심 특징

- **100% 네이티브 그래프 뷰 기반**: 가짜 노드나 별도 캔버스 없이 실제 Vault 노트, 색상 그룹(`.obsidian/graph.json`), 확대/이동, 기본 물리 드래그 감각을 그대로 유지합니다.
- **범용 동적 Agent 목록 & 실제 아바타 매핑**: 누구나 자신의 Grok Bot이나 로컬 AI Agent를 바로 연결할 수 있습니다. `POST /agents/sync` 동기화 또는 첫 이벤트 수신 시 자동 등록되며, 원형 실제 아바타(`https://` 또는 오프라인 `data:image`)를 자동 표시합니다.
- **읽기 / 쓰기 및 동시 병렬 작업 직관적 구분**:
  - **쓰기(`Agent → 노트`)**: 발광 실선 베지어 곡선 + Agent 카드에서 노트로 흐르는 방향성 광구.
  - **읽기(`노트 → Agent`)**: 발광 점선 베지어 곡선 + 노트에서 Agent 카드로 흐르는 방향성 광구.
  - **동시 실행 & 공유 노드**: 작업 중인 Agent만 동시에 연결되며, 여러 Agent가 같은 노트에 접근하면 동심원 멀티컬러 링이 켜집니다. 대기 중인 Agent는 조용히 꺼져 있습니다.
- **3단계 자연스러운 모션 수명주기**: 연결 시 220ms 곡선 성장 + 350ms 노드 파문, 실행 중 일정 속도의 광류, 완료 또는 노트 전환 시 300ms 제자리 페이드아웃(유휴 시 100% 정지).
- **라이트 / 다크 테마 자동 적응**: Obsidian 기본 CSS 변수를 그대로 따릅니다.

## 빠른 시작 (3단계)

1. **설치 및 활성화**: Obsidian **설정 → 커뮤니티 플러그인 → 탐색**에서 **BigBBoy Agent Pulse UI**를 설치·활성화한 뒤 기본 **그래프 뷰**를 엽니다.
2. **Agent 동기화(선택)**: `POST http://127.0.0.1:18923/agents/sync`로 봇 목록과 아바타를 전송합니다(생략해도 첫 이벤트 도착 시 자동 등록).
3. **실시간 이벤트 전송**: AI Agent가 노트를 읽거나 쓸 때 `POST http://127.0.0.1:18923/event`로 JSON을 보내면 실제 노트 노드 중심으로 빔이 실시간 연결됩니다.

## 로컬 이벤트 API (`http://127.0.0.1:18923`)

플러그인은 로컬 `127.0.0.1` 전용 경량 HTTP 서버를 실행합니다(포트는 설정에서 변경 가능, 기본값 `18923`):

- `GET /health` — 플러그인 버전, 상태, 연결된 그래프 뷰 개수, 활성 Agent 목록 확인.
- `POST /agents/sync` — Agent 목록 및 아바타 동기화: `{ "agents": [{ "id", "name", "duty", "avatar_url", "color" }] }`.
- `POST /event` — 실시간 읽기/쓰기 이벤트 전송: `{ "bot_id", "bot_name", "avatar_url", "direction": "read"|"write", "target_notes": ["path/note.md"], "process_label", "stage": "processing"|"done"|"error", "ttl_ms" }`.

```bash
curl http://127.0.0.1:18923/health

curl -X POST http://127.0.0.1:18923/event \
  -H "Content-Type: application/json" \
  -d '{"bot_id":"architect","bot_name":"Architect","direction":"write","target_notes":["Architecture.md"],"stage":"processing"}'
```

## 개인정보 보호 및 100% 로컬 보장

- 수신 주소는 **`127.0.0.1`** 로만 제한되며 LAN이나 외부 인터넷에 절대 노출되지 않습니다.
- **외부 네트워크 요청 0건**, 텔레메트리 없음, 데이터 업로드 없음.
- **Vault 노트를 절대 수정하지 않습니다**(읽기 전용 오버레이).
- 플러그인 설정만 `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/data.json`에 저장합니다.

## 설치 및 업데이트

- **공식 커뮤니티 플러그인(권장)**: **설정 → 커뮤니티 플러그인 → 탐색**에서 **BigBBoy Agent Pulse UI** 설치 후, 업데이트는 **업데이트 확인** 버튼으로 간편하게 진행하세요.
- **수동 설치**: [최신 릴리스](https://github.com/orchidboyjerry-coder/bigbboy-agent-pulse-ui/releases/latest)에서 `main.js`, `manifest.json`, `styles.css`를 내려받아 `<vault>/.obsidian/plugins/bigbboy-agent-pulse-ui/`에 넣습니다.

> **데스크톱 전용**: 로컬 `127.0.0.1` HTTP 서버 실행을 위해 Node.js 환경이 필요합니다.
