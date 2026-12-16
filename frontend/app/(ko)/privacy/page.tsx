import Privacy from "../../Privacy";
import { pageMetadata } from "../../siteMetadata";

export const metadata = pageMetadata("ko", "/privacy", "개인정보 처리방침", "논문과 API 키의 처리 방식, 보관 기간 및 삭제 방법을 확인하세요.");

export default function PrivacyPage() {
  return <Privacy locale="ko" />;
}
