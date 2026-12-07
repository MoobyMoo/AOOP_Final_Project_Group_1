import type { SaveV1 } from "../contracts";
import { socialIdentity, socialServer, socialRequest, type SocialProfile } from "../net/social-api";
import { SUPPLY_ITEMS, sanitizeSupplyPending, reserveSupply, finishSupply, supplyCount, type SupplyPending } from "../core/supplies";
import { itemDef } from "../loot/items";
import { head } from "./plate";
import { iconHtml } from "../ui/itemicon";
import { storySupplies } from "../ui/story-supplies";
import { GIVER } from "../story/guidance-data";
import "./supplies-exchange.css";
const esc = (text: string) => text.replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const supplyExchangeHtml = () => `${head("Friend supply exchange", "Requests and item-for-item offers")}` +
  `<p>Up to 3 requests and 30 requested units per day, with 1–10 units per request. Limits reset at midnight in Taipei. Cancelling does not refund the daily quota.</p>` +
  `<p data-supply-status role="status">Connecting…</p><div data-supply-main></div>` +
  `<div class="social-form"><button class="v6-btn" data-supply-refresh>Refresh</button><button class="v6-btn" data-close>Close</button></div>`;

export function mountSupplyExchange(root: HTMLElement, hooks: { getSave: () => SaveV1; persist: (save: SaveV1) => void; canTrade: () => boolean }) {
  const main = root.querySelector<HTMLElement>("[data-supply-main]")!;
  const status = root.querySelector<HTMLElement>("[data-supply-status]")!;
  let profile: SocialProfile | null = null, busy = false;
  let storyConfirmation: { key: string; until: number } | null = null;
  const form = { item: SUPPLY_ITEMS[0], quantity: "1", offer: "", offerQuantity: "1" };
  const choices = (kind: "item" | "offer", selected: string) => {
    const items = kind === "offer" ? ["", ...SUPPLY_ITEMS] : SUPPLY_ITEMS;
    return items.map(id => {
      const name = id ? itemDef(id).name : "Nothing — ask for help";
      const art = id ? iconHtml(id, 48) : '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 33h11l9-5q5-3 7 1l-13 11H10M10 28h10q6 0 6 5M4 27h6v15H4M24 12c-7-8-16 2 0 11 16-9 7-19 0-11" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      return `<label class="supply-item-choice" title="${esc(name)}"><input type="radio" name="supply-${kind}" data-supply-${kind} value="${id}" aria-label="${esc(name)}" ${id === selected ? "checked" : ""}>${art}<span class="supply-chosen" aria-hidden="true">✓</span><span class="supply-item-tip" aria-hidden="true">${esc(name)}</span></label>`;
    }).join("");
  };
  function render() {
    if (!profile?.supplies) { main.innerHTML = `<p>Create a social profile in Friends and connect to an updated social service first.</p>`; return; }
    const supplies = profile.supplies, save = hooks.getSave();
    const pending = sanitizeSupplyPending(save.supplyPending);
    main.innerHTML = `<p>Today: ${supplies.quota.count}/3 requests · ${supplies.quota.units}/30 units</p>` +
      `<div class="supply-request-editor"><fieldset><legend>Request</legend><div class="supply-item-grid">${choices("item", form.item)}</div></fieldset><label class="supply-amount">Quantity<input type="number" min="1" max="10" value="${esc(form.quantity)}" data-supply-quantity></label>` +
      `<fieldset><legend>Offer in exchange</legend><div class="supply-item-grid">${choices("offer", form.offer)}</div></fieldset>` +
      `<label class="supply-amount">Offer quantity<input type="number" min="1" max="10" value="${esc(form.offerQuantity)}" data-supply-offer-quantity ${form.offer ? "" : "disabled"}></label><button class="v6-btn" data-supply-create>Create request</button></div>` +
      `<h3>Open requests from you and your friends</h3>` + (supplies.orders.map((order) =>
        `<article class="social-card"><div><b>${esc(order.owner.name)}</b><p>Needs ${order.remaining} × ${itemDef(order.item).name}</p>` +
        `<p>${order.offerItem ? `Offers ${order.offerQuantity} × ${itemDef(order.offerItem).name}` : "Donation request"}</p></div>` +
        (order.owner.id === profile!.id ? `<button class="v6-btn" data-supply-cancel-order="${order.id}">Cancel request</button>` :
          `<label>Quantity<input type="number" min="1" max="${order.remaining}" value="${order.offerItem ? order.quantity : Math.max(1, Math.min(order.remaining, supplyCount(save, order.item)))}" data-supply-fill-qty="${order.id}" ${order.offerItem ? "disabled" : ""}></label>` +
          `<button class="v6-btn" data-supply-give="${order.id}">${order.offerItem ? "Accept exchange" : "Give supplies"}</button>`) + `</article>`).join("") || `<p>No open requests. Add friends to share requests.</p>`) +
      `<h3>Supply inbox</h3>` + (supplies.mail.map((parcel) => `<article class="social-card"><p>${parcel.quantity} × ${itemDef(parcel.item).name} from ${esc(parcel.from.name)}</p>` +
        `<button class="v6-btn" data-supply-claim="${parcel.id}">Collect</button></article>`).join("") || `<p>No parcels waiting.</p>`) +
      `<h3>Pending transactions</h3>` + (pending.map((operation) => `<article class="social-card"><span>${operation.action} · Reserved items: ${operation.items.length}</span>` +
        `<button class="v6-btn" data-supply-retry="${operation.id}">Retry</button>` +
        `${operation.action !== "claim" ? `<button class="v6-btn" data-supply-cancel-op="${operation.id}">Cancel and recover</button>` : ""}</article>`).join("") || `<p>None.</p>`);
  }
  async function refresh() {
    if (!socialIdentity()) { render(); status.textContent = "Create your social profile in Friends first."; return; }
    profile = await socialRequest("/me"); if (root.isConnected) render();
  }
  root.addEventListener("input", event => {
    const field = event.target as HTMLInputElement;
    if (field.matches("[data-supply-item]")) form.item = field.value;
    if (field.matches("[data-supply-offer]")) {
      form.offer = field.value;
      main.querySelector<HTMLInputElement>("[data-supply-offer-quantity]")!.disabled = !form.offer;
    }
    if (field.matches("[data-supply-quantity]")) form.quantity = field.value;
    if (field.matches("[data-supply-offer-quantity]")) form.offerQuantity = field.value;
  });
  async function complete(operation: SupplyPending, cancel = false) {
    if (operation.server !== socialServer() || operation.profile !== socialIdentity()?.id) throw new Error("Reconnect to the original social profile and service to resolve this transaction.");
    const result = await socialRequest(cancel ? "/supplies/cancel-operation" : `/supplies/${operation.action}`, {
      id: operation.id, ...operation.payload, items: operation.items,
    });
    hooks.persist(finishSupply(hooks.getSave(), operation.id, result.operationStatus === "cancelled", result.claimedMail));
    profile = result;
  }
  async function start(action: SupplyPending["action"], payload: SupplyPending["payload"], item?: string, quantity = 0) {
    const supply = item && quantity > 0 ? storySupplies(hooks.getSave(), []).find(row => row.task.item === item) : null;
    if (supply) {
      const key = JSON.stringify([action, payload, item, quantity]);
      if (storyConfirmation?.key !== key || performance.now() > storyConfirmation.until) {
        storyConfirmation = { key, until: performance.now() + 6000 };
        status.textContent = `Main story supply for ${GIVER[supply.quest.giver]}: ${itemDef(item!).name}. Repeat the same exchange within 6 seconds to confirm giving it away.`;
        return false;
      }
      storyConfirmation = null;
    }
    const identity = socialIdentity(); if (!identity) throw new Error("Create a social profile first.");
    const prepared = reserveSupply(hooks.getSave(), { server: socialServer(), profile: identity.id, action, payload }, item, quantity);
    hooks.persist(prepared.save);
    await complete(prepared.operation);
    return true;
  }
  root.addEventListener("click", async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button");
    if (!button || button.hasAttribute("data-close") || busy) return;
    if (!hooks.canTrade()) { status.textContent = "Return to the vault before exchanging supplies."; return; }
    if (button.dataset.supplyCancelOrder && button.dataset.confirm !== "yes") { button.dataset.confirm = "yes"; button.textContent = "Confirm cancellation"; return; }
    busy = true; button.disabled = true;
    try {
      if (button.hasAttribute("data-supply-refresh")) await refresh();
      else if (button.hasAttribute("data-supply-create")) {
        const item = main.querySelector<HTMLInputElement>("[data-supply-item]:checked")!.value;
        const quantity = Number(main.querySelector<HTMLInputElement>("[data-supply-quantity]")!.value);
        const offerItem = main.querySelector<HTMLInputElement>("[data-supply-offer]:checked")!.value;
        const offerQuantity = Number(main.querySelector<HTMLInputElement>("[data-supply-offer-quantity]")!.value);
        if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) throw new Error("Request 1 to 10 units.");
        if (!await start("create", { item, quantity, ...(offerItem ? { offerItem, offerQuantity } : {}) }, offerItem || undefined, offerItem ? offerQuantity : 0)) return;
      } else if (button.dataset.supplyGive) {
        const order = profile?.supplies?.orders.find((entry) => entry.id === button.dataset.supplyGive);
        if (!order) throw new Error("Refresh the request list.");
        const quantity = Number(main.querySelector<HTMLInputElement>(`[data-supply-fill-qty="${order.id}"]`)!.value);
        if (!await start("give", { orderId: order.id, quantity }, order.item, quantity)) return;
      } else if (button.dataset.supplyClaim) await start("claim", { mailId: button.dataset.supplyClaim });
      else if (button.dataset.supplyRetry || button.dataset.supplyCancelOp) {
        const operation = sanitizeSupplyPending(hooks.getSave().supplyPending).find((entry) => entry.id === (button.dataset.supplyRetry || button.dataset.supplyCancelOp));
        if (operation) await complete(operation, !!button.dataset.supplyCancelOp);
      } else if (button.dataset.supplyCancelOrder) profile = await socialRequest("/supplies/cancel-order", { orderId: button.dataset.supplyCancelOrder });
      if (root.isConnected) { render(); status.textContent = "Saved. Collected supplies arrive through delivery."; }
    } catch (error) {
      if (root.isConnected) { render(); status.textContent = (error instanceof Error ? error.message : "Transfer failed.") + " Pending transactions can be retried or cancelled without discarding reserved items."; }
    } finally { busy = false; button.disabled = false; }
  });
  void refresh().then(() => { if (root.isConnected && profile) status.textContent = "Connected."; }).catch((error) => { status.textContent = error instanceof Error ? error.message : "Cannot reach the supply service."; });
}
