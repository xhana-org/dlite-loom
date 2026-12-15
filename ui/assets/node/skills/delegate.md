# 작업 위임

작업 명세를 `$env:TEMP\loom-spec-<title>.md`에 작성한 뒤 아래 명령을 실행한다.

```powershell
& "<cli>" spawn worker "작업 명세를 읽고 수행하라: $env:TEMP\loom-spec-<title>.md" -Agent "<agent>" -Model "<model>" -Effort "<effort>" -Title "<title>"
```

기존 워커에게 후속 작업을 줄 때는 대신 `& "<cli>" tell <tab> "작업 명세를 읽고 수행하라: $env:TEMP\loom-spec-<title>.md"`를 실행한다.

병렬 위임 시에는 워크트리를 분리할지 사용자에게 먼저 묻고, 승인되면 `-Worktree "<worktree>"`를 추가한다. 그러면 워커는 현재 브랜치에서 분기된 별도 워크트리와 브랜치에서 작업하며, 병합 결정은 오케스트레이터가 내린다.

## 작업 명세 형식

```markdown
task: <작업 목적과 이유>
scope: <작업 범위>
constraints: <제약 사항 및 요구 조건>
expected: <기대 결과 및 완료 조건>
```

## 규칙

- 명세에는 작업 내용만 적고, 스킬 문서의 규칙을 반복하거나 덮어쓰지 않는다.
- 사용자가 승인한 모델과 추론 강도를 사용한다.
- 실행 출력에서 각 워커의 워크트리, 탭, 작업 정보를 보관한다.
