/**
 * 여러 사람이 함께 쓰는 공용 계정 (공모전 심사용 테스트 계정).
 *
 * 공모전 운영 측이 테스트 계정을 하나만 받고, 그 계정으로 여러 심사위원이 동시에
 * 접속할 수 있어야 한다고 요구한다. 그런데 우리 로그인은 계정 돌려쓰기를 막으려고
 * 새로 로그인할 때마다 이전 기기의 세션을 끊는다 — 그대로 두면 심사위원끼리 서로를
 * 로그아웃시킨다. 그래서 이 계정만 예외로 둔다.
 *
 * 운영 측이 정한 계정 형식이 `openapi@메인도메인`이라 이메일 앞부분이 openapi인
 * 계정을 공용으로 본다. 다른 주소를 쓰게 되면 SHARED_ACCOUNT_EMAILS(쉼표 구분)에 적는다.
 */
const SHARED_LOCAL_PART = "openapi";

const extraEmails = () =>
  (process.env.SHARED_ACCOUNT_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

export function isSharedAccount(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized.split("@")[0] === SHARED_LOCAL_PART) return true;
  return extraEmails().includes(normalized);
}
