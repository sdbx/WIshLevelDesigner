# WishWalk — 실시간 협업 게임 레벨 디자인 기획 시스템

## 주요 기능
- **실시간 동시편집 (Yjs + WebSocket)**: 팀원과 DB, 아이디어 문서, 레벨디자인 캔버스, 방 에디터를 실시간으로 공동 편집하고 접속자 커서를 확인할 수 있습니다.
- **초대코드 기반 팀원 가입**: `INVITE_CODE` 환경변수(기본: `WISHWALK-2026`) 또는 앱 상단의 `초대코드` 모달에서 새 초대코드를 발급해 팀원을 초대할 수 있습니다.
- **4종 DB & `/` 슬래시 멘션**: 아이템 DB, 속성 DB, 행위 DB, 방 DB를 표 형태로 정렬·필터·드래그 순서 변경·인라인 수정하고, 모든 설명란/문서에서 `/` 를 입력해 객체를 연결(`/아이템`, `/속성`, `/행위`, `/방`) 및 역링크를 추적할 수 있습니다.
- **방 레벨디자인 탭**: 동일한 크기의 네모 방 카드(방 이름, 아이템 리스트, 해법, 밑에 설명)와 문(Door) 포트를 드래그해 연결하고, 자유 텍스트 메모 및 이미지(`Ctrl+V`/업로드)를 배치합니다.
- **단순 방 에디터 (10×10 그리드)**: 개별 방 내부의 10×10 그리드에서 문 위치, 설명용 텍스트/이미지, 배치 아이템, **해법 1, 해법 2... (각 해법별 필요 행동 + 필요 아이템)**, 예시 이미지를 편집합니다.
- **VSCode 라이트 모드 & 화면 분할**: 좌측 파일/폴더 Explorer, 중앙 멀티 탭 + 좌우 화면 분할(Split View), 우측 인스펙터를 제공합니다.
- **JSON 백업/불러오기 & 이미지 첨부**: 전체 데이터를 JSON으로 내보내거나 복원할 수 있습니다.

---

## Portainer 배포 및 자동 CI/CD 가이드

### 방법 A. GHCR 이미지 기반 Portainer Stack 배포 (권장)
`main` 브랜치에 푸시하면 GitHub Actions가 자동으로 `ghcr.io/sdbx/wishleveldesigner:latest` 이미지를 빌드·푸시합니다.

1. **GHCR 패키지 공개 설정 (최초 1회)**:
   - GitHub 저장소 우측 `Packages` → `wishleveldesigner` → `Package settings`에서 **Public**으로 변경하거나, Private으로 유지할 경우 Portainer의 `Registries`에 GitHub PAT(`read:packages`)를 등록하세요.
2. **Portainer에서 Stack 생성**:
   - Portainer → `Stacks` → `+ Add stack`
   - **Web editor** 방식: [docker-compose.portainer.yml](docker-compose.portainer.yml) 내용 붙여넣기
   - 또는 **Repository** 방식:
     - Repository URL: `https://github.com/sdbx/WIshLevelDesigner`
     - Compose path: `docker-compose.portainer.yml`
   - **Environment variables**에서 `INVITE_CODE`와 `JWT_SECRET`을 원하는 값으로 지정한 뒤 `Deploy the stack` 클릭.
3. **Push 시 자동 재배포 (Webhook 연동)**:
   - 생성된 Portainer Stack 화면에서 **Stack webhook** 스위치를 켜고 Webhook URL을 복사합니다.
   - GitHub 저장소 `Settings` → `Secrets and variables` → `Actions`에 `PORTAINER_WEBHOOK_URL` 시크릿을 추가하면, 이후 `main` 푸시 때마다 이미지 빌드 → GHCR 푸시 → Portainer 자동 재배포까지 한 번에 실행됩니다.

### 방법 B. Portainer Git Repository 직접 빌드
- Portainer Stack → **Repository** 방식에서 Compose path를 `docker-compose.yml`로 지정하면 서버에서 직접 Docker 이미지를 빌드해 실행합니다.

---

## 로컬 Docker 실행 방법
```bash
docker compose up -d --build
```
브라우저에서 `http://localhost:3001` 접속 후 기본 초대코드 `WISHWALK-2026` 으로 첫 계정을 생성하세요.
데이터(SQLite DB 및 업로드 이미지)는 `./data` 디렉터리에 영구 저장됩니다.

## 로컬 개발 실행 방법
```bash
npm run install:all
# 터미널 1 (백엔드)
npm run dev:server
# 터미널 2 (프론트엔드)
npm run dev:client
```
