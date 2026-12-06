import { socialIdentity, socialServer, setSocialServer, socialRequest, createSocialProfile, type SocialProfile } from "../net/social-api";
import { coop, hostCoop, leaveCoop } from "../net/coop";
import { head } from "./plate";
import "./social.css";
import "./illustrated-panels.css";
import { socialDashboardHtml, type SocialTab, type SocialForm } from "./social-view";
import { decorateSocialActions } from "./social-action-icons";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function socialHtml() {
  return `${head("Friends and clubs", "Social profiles are separate from character save slots")}` +
    `<p data-social-status role="status" aria-live="polite">Connecting…</p><div data-social-main></div>` +
    `<details><summary>Service connection</summary><div class="social-form"><label>Service address (blank uses this website)` +
    `<input type="url" data-social-server value="${esc(socialServer())}" placeholder="https://your-service.example"></label>` +
    `<button class="v6-btn" data-social-connect>Save address and connect</button></div></details>` +
    `<div class="social-form"><button class="v6-btn" data-social-refresh>Refresh</button><button class="v6-btn" data-close>Close</button></div>`;
}
export function mountSocial(root: HTMLElement, join: (code: string) => void) {
  const main = root.querySelector<HTMLElement>("[data-social-main]")!;
  const status = root.querySelector<HTMLElement>("[data-social-status]")!;
  let cached: SocialProfile | null = null;
  let busy = false;
  let dirty = false;
  let formDirty = false;
  let tab: SocialTab = "friends", form: SocialForm = "", search = "", onlineOnly = false;
  type Composer = { kind: "reply" | "edit"; id: string } | null;
  let composer: Composer = null;
  type Draft = { values: [string, string][]; open: number[]; dirty: boolean; formDirty: boolean; composer: Composer; label: string; post: string };
  const drafts = new Map<string, Draft>();
  const viewKey = () => `${tab}:${form}`;
  function filterList() {
    const query = search.trim().toLocaleLowerCase();
    const rows = [...main.querySelectorAll<HTMLElement>("[data-social-row]")];
    let count = 0;
    for (const row of rows) {
      const matches = (row.dataset.search ?? "").toLocaleLowerCase().includes(query)
        && (tab !== "friends" || !onlineOnly || row.dataset.online === "true");
      row.hidden = !matches; if (matches) count++;
    }
    const empty = main.querySelector<HTMLElement>("[data-social-filter-empty]");
    if (empty) empty.hidden = !rows.length || count > 0;
    const total = main.querySelector<HTMLElement>("[data-social-filter-count]");
    if (total) total.textContent = rows.length ? `${count} / ${rows.length} shown` : "";
  }
  function saveDraft() {
    const values: [string, string][] = [];
    if (dirty || composer) main.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select").forEach(field => {
      const attribute = field.getAttributeNames().find(name => name.startsWith("data-") && !["data-social-search", "data-social-online"].includes(name));
      if (attribute) values.push([attribute, field.value]);
    });
    drafts.set(viewKey(), { values, open: [...main.querySelectorAll("details")].flatMap((details, i) => details.open ? [i] : []), dirty, formDirty,
      composer, label: main.querySelector("[data-club-composer-label]")?.textContent ?? "", post: main.querySelector("[data-club-post]")?.textContent ?? "" });
  }
  function navigate(next: SocialTab, nextForm: SocialForm = "") {
    saveDraft(); tab = next; form = nextForm; dirty = formDirty = false; composer = null;
    render(cached);
    const draft = drafts.get(viewKey());
    if (draft) {
      dirty = draft.dirty; formDirty = draft.formDirty; composer = draft.composer;
      for (const [attribute, value] of draft.values) {
        const field = main.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(`[${attribute}]`);
        if (field) field.value = value;
      }
      main.querySelectorAll("details").forEach((details, i) => { details.open = draft.open.includes(i); });
      const label = main.querySelector<HTMLElement>("[data-club-composer-label]"), post = main.querySelector<HTMLButtonElement>("[data-club-post]");
      if (label && draft.label) label.textContent = draft.label;
      if (post && draft.post) post.textContent = draft.post;
      const cancel = main.querySelector<HTMLButtonElement>("[data-club-compose-cancel]");
      if (cancel) cancel.hidden = !composer;
    }
    main.querySelector<HTMLElement>(nextForm ? ".social-entry-form input" : `[data-social-tab="${next}"]`)?.focus({ preventScroll: true });
    decorateSocialActions(main);
  }
  const changed = (event: Event) => {
    if ((event.target as Element).matches("[data-social-search]")) {
      search = (event.target as HTMLInputElement).value; filterList(); return;
    }
    if ((event.target as Element).matches("[data-social-online]")) {
      onlineOnly = (event.target as HTMLInputElement).checked; filterList(); return;
    }
    if (!(event.target as Element).matches("[data-club-message]")) formDirty = true;
    dirty = formDirty || !!composer || !!main.querySelector<HTMLTextAreaElement>("[data-club-message]")?.value;
  };
  main.addEventListener("input", changed);
  main.addEventListener("change", changed);
  const message = (error: unknown) => { if (root.isConnected) status.textContent = error instanceof Error ? error.message : "Social action failed."; };
  function render(profile: SocialProfile | null) {
    cached = profile;
    if (!profile) {
      main.innerHTML = `<p>Create a social profile to get a friend code. This browser remembers your profile for this service.</p>` +
        `<div class="social-form"><label>Display name<input maxlength="24" data-social-name placeholder="Your name"></label>` +
        `<button class="v6-btn" data-social-create>Create social profile</button></div>`;
      decorateSocialActions(main);
      return;
    }
    main.innerHTML = socialDashboardHtml(profile, tab, form, search, onlineOnly);
    decorateSocialActions(main);
    filterList();
  }
  async function refresh() {
    if (!root.isConnected || busy) return;
    if (!socialIdentity()) { render(null); status.textContent = "Create a profile to connect with friends."; return; }
    try {
      const profile = await socialRequest("/me");
      if (!root.isConnected || busy) return;
      cached = profile;
      if (!dirty && !composer && !(document.activeElement?.matches("input,textarea,select") && main.contains(document.activeElement))) render(profile);
      status.textContent = "Connected. Friend lists refresh automatically.";
    } catch (error) { message(error); }
  }
  root.addEventListener("click", async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button");
    if (!button || busy) return;
    if (button.dataset.socialTab) { navigate(button.dataset.socialTab as SocialTab); return; }
    if (button.dataset.socialForm) {
      const nextForm = button.dataset.socialForm as SocialForm;
      navigate(nextForm === "friend" ? "friends" : "clubs", nextForm); return;
    }
    if (button.hasAttribute("data-social-cancel-form")) {
      const previousForm = form;
      drafts.delete(viewKey()); dirty = formDirty = false; composer = null;
      form = ""; render(cached);
      main.querySelector<HTMLElement>(`[data-social-form="${previousForm}"]`)?.focus({ preventScroll: true }); return;
    }
    if (button.hasAttribute("data-social-refresh")) { if (dirty || composer) { status.textContent = "Save your changes or cancel the reply / edit before refreshing."; return; } void refresh(); return; }
    if (button.dataset.clubReply || button.dataset.clubEdit || button.hasAttribute("data-club-compose-cancel")) {
      const id = button.dataset.clubReply || button.dataset.clubEdit;
      const post = cached?.guildInfo?.messages.find(message => message.id === id && !message.deleted);
      const textarea = main.querySelector<HTMLTextAreaElement>("[data-club-message]");
      if (!textarea) return;
      if (id && !post) { status.textContent = "This message is no longer available."; return; }
      if (id && textarea.value.trim()) { status.textContent = "Post your draft or cancel the current reply / edit first."; return; }
      composer = id ? { kind: button.dataset.clubEdit ? "edit" : "reply", id } : null;
      textarea.value = composer?.kind === "edit" ? post!.text : "";
      main.querySelector<HTMLElement>("[data-club-composer-label]")!.textContent = composer ? `${composer.kind === "edit" ? "Editing your message" : `Reply to ${post!.from.name}`}` : "New message";
      main.querySelector<HTMLButtonElement>("[data-club-compose-cancel]")!.hidden = !composer;
      main.querySelector<HTMLButtonElement>("[data-club-post]")!.textContent = composer?.kind === "edit" ? "Save message" : composer ? "Post reply" : "Post message";
      decorateSocialActions(main);
      dirty = formDirty || !!composer;
      textarea.focus(); textarea.scrollIntoView({ block: "center" }); return;
    }
    if (button.hasAttribute("data-social-host")) {
      void hostCoop(); status.textContent = "Opening co-op room…";
      setTimeout(() => { if (root.isConnected && cached && !dirty && !composer) render(cached); }, 1500); return;
    }
    if (button.hasAttribute("data-social-leave")) { leaveCoop(); if (cached) render(cached); return; }
    if (button.dataset.socialJoin) {
      if (coop.role) { status.textContent = "Leave your current co-op room first."; return; }
      join(button.dataset.socialJoin); return;
    }
    if ((button.dataset.friendRemove || button.dataset.clubKick || button.dataset.clubPromote || button.dataset.clubRole || button.dataset.clubDelete || button.hasAttribute("data-club-leave")) && button.dataset.confirm !== "yes") {
      button.dataset.confirm = "yes"; button.textContent = "Confirm"; decorateSocialActions(main); return;
    }
    busy = true; button.disabled = true;
    try {
      if (button.hasAttribute("data-social-connect")) {
        if (coop.role) throw new Error("Leave co-op before changing services.");
        setSocialServer(root.querySelector<HTMLInputElement>("[data-social-server]")!.value);
        busy = false; await refresh(); return;
      }
      let profile: SocialProfile | null = null;
      const clubSettings = () => ({ name: main.querySelector<HTMLInputElement>("[data-club-name]")!.value,
        description: main.querySelector<HTMLInputElement>("[data-club-description]")!.value,
        visibility: main.querySelector<HTMLSelectElement>("[data-club-visibility]")!.value,
        maxMembers: Number(main.querySelector<HTMLInputElement>("[data-club-limit]")!.value) });
      if (button.hasAttribute("data-social-create")) profile = await createSocialProfile(main.querySelector<HTMLInputElement>("[data-social-name]")!.value);
      else if (button.hasAttribute("data-friend-request")) profile = await socialRequest("/friends/request", { code: main.querySelector<HTMLInputElement>("[data-friend-code]")!.value.trim().toUpperCase() });
      else if (button.dataset.friendAccept || button.dataset.friendDecline) profile = await socialRequest("/friends/respond", { id: button.dataset.friendAccept || button.dataset.friendDecline, accept: !!button.dataset.friendAccept });
      else if (button.dataset.friendRemove) profile = await socialRequest("/friends/remove", { id: button.dataset.friendRemove });
      else if (button.dataset.friendInvite) profile = await socialRequest("/party/invite", { id: button.dataset.friendInvite, code: coop.code });
      else if (button.hasAttribute("data-club-create")) profile = await socialRequest("/guild/create", clubSettings());
      else if (button.hasAttribute("data-club-settings")) profile = await socialRequest("/guild/settings", clubSettings());
      else if (button.hasAttribute("data-club-announcement-save")) profile = await socialRequest("/guild/announcement", { text: main.querySelector<HTMLTextAreaElement>("[data-club-announcement]")!.value });
      else if (button.hasAttribute("data-club-join") || button.dataset.clubJoinCode) profile = await socialRequest("/guild/join", { code: button.dataset.clubJoinCode || main.querySelector<HTMLInputElement>("[data-club-code]")!.value.trim().toUpperCase() });
      else if (button.hasAttribute("data-club-cancel")) profile = await socialRequest("/guild/cancel", {});
      else if (button.dataset.clubAccept || button.dataset.clubDecline) profile = await socialRequest("/guild/respond", { id: button.dataset.clubAccept || button.dataset.clubDecline, accept: !!button.dataset.clubAccept });
      else if (button.dataset.clubKick) profile = await socialRequest("/guild/kick", { id: button.dataset.clubKick });
      else if (button.dataset.clubPromote) profile = await socialRequest("/guild/leader", { id: button.dataset.clubPromote });
      else if (button.dataset.clubRole) profile = await socialRequest("/guild/role", { id: button.dataset.clubRole, role: button.dataset.role });
      else if (button.dataset.clubDelete) profile = await socialRequest("/guild/message/delete", { id: button.dataset.clubDelete });
      else if (button.hasAttribute("data-club-leave")) profile = await socialRequest("/guild/leave", {});
      else if (button.hasAttribute("data-club-post")) profile = await socialRequest(composer?.kind === "edit" ? "/guild/message/edit" : "/guild/message", {
        text: main.querySelector<HTMLTextAreaElement>("[data-club-message]")!.value,
        ...(composer ? composer.kind === "edit" ? { id: composer.id } : { parentId: composer.id } : {}),
      });
      if (profile && root.isConnected) {
        drafts.delete(viewKey()); dirty = formDirty = false; composer = null; form = "";
        render(profile); status.textContent = "Saved.";
      }
    } catch (error) { message(error); }
    finally { busy = false; button.disabled = false; }
  });
  void refresh();
  const timer = setInterval(() => { if (!root.isConnected) clearInterval(timer); else void refresh(); }, 10000);
}
