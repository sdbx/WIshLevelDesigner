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

## Self-hosted Runner + Portainer 자동 배포

`main` 브랜치에 푸시하면 같은 서버의 GitHub Actions Self-hosted Runner가 자동으로 Docker 이미지를 빌드하고 `docker compose -p wishwalk up -d --build`로 컨테이너를 재배포합니다.

- **컨테이너/스택 이름**: `wishwalk` (`wishwalk-app` 컨테이너) — Portainer의 `Containers` 및 `Volumes`(`wishwalk_data`)에서 상태·로그를 바로 확인·관리할 수 있습니다.
- **데이터 영속성**: SQLite DB와 업로드 이미지는 Docker named volume `wishwalk_data`(`/app/data`)에 보관되므로 재배포 시에도 데이터가 유지됩니다.
- **환경변수 시크릿(선택)**: GitHub 저장소 `Settings` → `Secrets and variables` → `Actions`에 `INVITE_CODE`, `JWT_SECRET`을 등록하면 배포 시 자동 적용됩니다(미설정 시 기본값 `WISHWALK-2026` 사용).

---

## 수동 Docker 실행 방법
```bash
docker compose up -d --build
```
브라우저에서 `http://<서버IP>:3001` 접속 후 초대코드(`WISHWALK-2026`)로 첫 계정을 생성하세요.

## 로컬 개발 실행 방법
```bash
npm run install:all
# 터미널 1 (백엔드)
npm run dev:server
# 터미널 2 (프론트엔드)
npm run dev:client
```
