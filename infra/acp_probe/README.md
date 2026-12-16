ACP 어댑터 실측 프로브(워크스페이스 밖 독립 크레이트). 결과는 `docs/acp-migration-plan.md` Phase 0 표에 기록한다.

```powershell
# Codex 프롬프트 의존 항목 (사용량 회복 후)
cargo run --manifest-path infra/acp_probe/Cargo.toml -- codex <출력폴더> <빈 작업폴더(절대경로)> --prompt --cancel --load -- npx.cmd -y @agentclientprotocol/codex-acp@2.16.0
python infra/acp_probe/summarize.py <출력폴더>/codex.jsonl
```
