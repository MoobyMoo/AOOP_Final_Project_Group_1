export type SocialPlayer = { id: string; name: string; online: boolean };
export type ClubMessage = { id: string; from: SocialPlayer; text: string; at: number; parentId?: string | null; deleted?: boolean; editedAt?: number };
export type SupplyOrder = { id: string; owner: SocialPlayer; item: string; quantity: number; remaining: number; offerItem: string | null; offerQuantity: number };
export type SocialProfile = SocialPlayer & {
  friends: SocialPlayer[]; incoming: SocialPlayer[]; outgoing: SocialPlayer[];
  invites: { from: SocialPlayer; code: string; at: number }[]; guild: string | null;
  guildInfo?: { id: string; name: string; description: string; owner: string; visibility: "public" | "private"; maxMembers: number;
    announcement?: { text: string; from: SocialPlayer; at: number } | null;
    activity?: { id: string; kind: string; actor: SocialPlayer; target?: SocialPlayer; at: number; detail?: string }[];
    members: (SocialPlayer & { role: "leader" | "officer" | "member" })[]; requests: SocialPlayer[]; messages: ClubMessage[] } | null;
  guildRequests?: { id: string; name: string }[];
  publicGuilds?: { id: string; name: string; description: string; members: number; maxMembers: number }[];
  supplies?: { quota: { day: string; count: number; units: number }; maxRequests: number; maxUnits: number;
    orders: SupplyOrder[]; mail: { id: string; from: SocialPlayer; item: string; quantity: number }[] };
  claimedMail?: { id: string; items: string[] };
  operationStatus?: "done" | "cancelled";
};
export function socialServer() {
  try { return localStorage.getItem("bv_social_server") || ""; } catch { return ""; }
}
const identityKey = () => `bv_social_identity:${socialServer() || "same-origin"}`;
export function socialIdentity(): { id: string; token: string } | null {
  try {
    const value = JSON.parse(localStorage.getItem(identityKey()) || "null");
    return value && /^[A-F0-9]{10}$/.test(value.id) && /^[a-f0-9]{64}$/.test(value.token) ? value : null;
  } catch { return null; }
}
export function setSocialServer(value: string) {
  const input = value.trim();
  if (!input) { localStorage.removeItem("bv_social_server"); return; }
  const url = new URL(input);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error("Use an HTTP or HTTPS service address.");
  localStorage.setItem("bv_social_server", url.origin + url.pathname.replace(/\/(social|signal)\/?$/, "").replace(/\/$/, ""));
}
export async function socialRequest<T = SocialProfile>(path: string, body?: object): Promise<T> {
  const identity = socialIdentity();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${socialServer()}/social${path}`, {
      method: body ? "POST" : "GET", signal: controller.signal,
      headers: { "content-type": "application/json", ...(identity ? { authorization: `Bearer ${identity.token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Social action failed.");
    return result as T;
  } catch (error) {
    if (error instanceof TypeError || error instanceof SyntaxError || (error instanceof Error && error.name === "AbortError")) {
      throw new Error("Cannot reach the social service. Check its address and try again.");
    }
    throw error;
  } finally { clearTimeout(timer); }
}
export async function createSocialProfile(name: string) {
  const result = await socialRequest<{ id: string; token: string; profile: SocialProfile }>("/profiles", { name });
  localStorage.setItem(identityKey(), JSON.stringify({ id: result.id, token: result.token }));
  return result.profile;
}
export function initSocialPresence() {
  setInterval(() => {
    if (!document.hidden && socialIdentity()) void socialRequest("/me").catch(() => {});
  }, 30000);
}
