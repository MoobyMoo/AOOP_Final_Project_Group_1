import { randomUUID } from "node:crypto";
const CATALOG = new Set(["bandage", "firstaid", "smoothie", "banana", "coconut", "vine_rope", "spring", "plank", "scrap_tin", "ammo45", "ammo_rifle", "ammo_shell"]);
const day = (now) => new Date(now + 8 * 3600000).toISOString().slice(0, 10);
export function createSupplyRoutes({ getData, userById, publicUser, failure }) {
  const state = () => {
    const data = getData(); data.supplyOrders ??= {}; data.supplyOps ??= {}; data.supplyMail ??= {}; data.supplyOwners ??= {};
    return data;
  };
  const validId = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{8,80}$/.test(id);
  function units(items, item, quantity) {
    if (!Array.isArray(items) || items.length > 10 || !CATALOG.has(item)) failure("Invalid supply package.");
    const result = [];
    for (const inst of items) {
      const match = typeof inst === "string" && /^([a-z0-9_]+)~([1-9][0-9]*)@([a-zA-Z0-9_-]+)$/.exec(inst);
      if (!match || match[1] !== item || Number(match[2]) > 10 || inst.length > 12000) failure("Invalid supply item.");
      const count = Number(match[2]), identity = match[3];
      const ids = identity.startsWith("units__") ? identity.slice(7).split("__") : Array.from({ length: count }, (_, i) => `${identity}-u${i}`);
      if (ids.length !== count) failure("Invalid supply identity.");
      result.push(...ids.map((id) => `${item}:${id}`));
    }
    if (result.length !== quantity || new Set(result).size !== result.length) failure("Supply quantity does not match its items.");
    return result;
  }
  function transferOwnership(keys, from, to) {
    const data = state();
    for (const key of keys) if (data.supplyOwners[key] && data.supplyOwners[key] !== from) failure("These supplies have already been transferred.");
    for (const key of keys) data.supplyOwners[key] = to;
  }
  function mail(to, from, item, quantity, items) {
    const data = state();
    if (Object.values(data.supplyMail).filter((m) => m.to === to && !m.claimId).length >= 200) failure("The recipient's supply inbox is full.");
    const id = randomUUID(); data.supplyMail[id] = { id, to, from, item, quantity, items, at: Date.now(), claimId: null };
  }
  function snapshot(me) {
    const data = state(), quota = me.supplyQuota?.day === day(Date.now()) ? me.supplyQuota : { day: day(Date.now()), count: 0, units: 0 };
    return { quota, maxRequests: 3, maxUnits: 30,
      orders: Object.values(data.supplyOrders).filter((o) => o.status === "open" && (o.owner === me.id || me.friends.includes(o.owner)))
        .map(({ offerItems, ...order }) => ({ ...order, owner: publicUser(userById(order.owner)) })),
      mail: Object.values(data.supplyMail).filter((m) => m.to === me.id && !m.claimId)
        .map(({ items, claimId, to, ...entry }) => ({ ...entry, from: publicUser(userById(entry.from)) })),
    };
  }
  function handle(path, me, body, now) {
    const data = state();
    if (path === "/supplies/claim") {
      const entry = data.supplyMail[body.mailId];
      if (!entry || entry.to !== me.id || !validId(body.id)) failure("Supply parcel not found.");
      if (entry.claimId && entry.claimId !== body.id) failure("This parcel was claimed by another transaction.");
      entry.claimId = body.id;
      return { claimedMail: { id: entry.id, items: entry.items } };
    }
    if (path === "/supplies/cancel-order") {
      const order = data.supplyOrders[body.orderId];
      if (!order || order.owner !== me.id || order.status !== "open") failure("This request cannot be cancelled.");
      order.status = "cancelled";
      if (order.offerItems.length) {
        transferOwnership(units(order.offerItems, order.offerItem, order.offerQuantity), `escrow:${order.id}`, me.id);
        mail(me.id, me.id, order.offerItem, order.offerQuantity, order.offerItems);
      }
      return {};
    }
    if (!validId(body.id)) failure("Invalid transaction id.");
    const operationKey = `${me.id}:${body.id}`;
    const previous = data.supplyOps[operationKey];
    if (path === "/supplies/cancel-operation") {
      if (previous?.status === "done") return { operationStatus: "done" };
      data.supplyOps[operationKey] = { status: "cancelled", at: now };
      return { operationStatus: "cancelled" };
    }
    if (previous?.status === "done") return { operationStatus: "done" };
    if (previous?.status === "cancelled") failure("This transaction was cancelled.");
    if (Object.keys(data.supplyOps).length >= 100000) failure("The supply service is full. Contact the service operator.", 503);
    if (path === "/supplies/create") {
      if (!CATALOG.has(body.item) || !Number.isSafeInteger(body.quantity) || body.quantity < 1 || body.quantity > 10) failure("Request 1 to 10 supported supplies.");
      const quota = me.supplyQuota?.day === day(now) ? me.supplyQuota : { day: day(now), count: 0, units: 0 };
      if (quota.count >= 3 || quota.units + body.quantity > 30) failure("Daily supply request limit reached. Resets at midnight in Taipei.");
      const id = randomUUID();
      const offerQuantity = body.offerItem ? body.offerQuantity : 0;
      if (body.offerItem && (!Number.isSafeInteger(offerQuantity) || offerQuantity < 1 || offerQuantity > 10)) failure("Offer 1 to 10 items.");
      const offerItems = body.offerItem ? body.items : [];
      if (body.offerItem) transferOwnership(units(offerItems, body.offerItem, offerQuantity), me.id, `escrow:${id}`);
      data.supplyOrders[id] = { id, owner: me.id, item: body.item, quantity: body.quantity, remaining: body.quantity,
        offerItem: body.offerItem || null, offerQuantity, offerItems, at: now, status: "open" };
      quota.count++; quota.units += body.quantity; me.supplyQuota = quota;
    } else if (path === "/supplies/give") {
      const order = data.supplyOrders[body.orderId];
      if (!order || order.status !== "open" || !me.friends.includes(order.owner) || order.owner === me.id) failure("This friend's request is no longer available.");
      if (!Number.isSafeInteger(body.quantity) || body.quantity < 1 || body.quantity > order.remaining ||
        (order.offerItem && body.quantity !== order.quantity)) failure("Choose a valid quantity. Exchanges must fill the whole request.");
      const keys = units(body.items, order.item, body.quantity);
      transferOwnership(keys, me.id, order.owner);
      mail(order.owner, me.id, order.item, body.quantity, body.items);
      order.remaining -= body.quantity;
      if (order.offerItem) {
        transferOwnership(units(order.offerItems, order.offerItem, order.offerQuantity), `escrow:${order.id}`, me.id);
        mail(me.id, order.owner, order.offerItem, order.offerQuantity, order.offerItems);
      }
      if (order.remaining === 0) order.status = "completed";
    } else failure("Unknown supply action.", 404);
    data.supplyOps[operationKey] = { status: "done", at: now };
    return { operationStatus: "done" };
  }
  return { snapshot, handle };
}
