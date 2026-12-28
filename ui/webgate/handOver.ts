// The link a phone's browser was opened with, on its way to the installed app. The app there reads the
// browser's cookies: Android's two share them, and iOS copies them into the app as it is added (from 17.2),
// and nothing else. So the link waits in one for as long as its ticket can live, and the app takes it out as
// it starts. Where it did not come along, the app asks for a scan like any page without a desktop.
//
// Unlike the link's fragment, a cookie goes to the site with what is asked of it meanwhile: the site this very
// code comes from. Its ticket only lets a device ask; someone at the desktop still has to approve it.

const NAME = "loom-link=", RULES = "; Path=/; Secure; SameSite=Strict; Max-Age=";
/** Must match remote_access::TICKET_TTL_MS. */
const TICKET_S = 5 * 60;

export function handOver(link:string) {
  document.cookie = NAME + encodeURIComponent(link) + RULES + TICKET_S;
}

/** The link handed over, once; "" when there is none. */
export function handedOver(): string {
  const kept = document.cookie.split("; ").find(cookie => cookie.startsWith(NAME));
  if (!kept) return "";
  document.cookie = NAME + RULES + 0;
  return decodeURIComponent(kept.slice(NAME.length));
}
