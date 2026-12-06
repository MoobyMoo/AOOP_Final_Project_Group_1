const paths = {
  friend: '<circle cx="9" cy="7" r="4"/><path d="M2 22v-3a7 7 0 0 1 14 0v3m3-15v8m-4-4h8"/>',
  create: '<path d="m12 2 9 5v9l-9 6-9-6V7Z M12 7v10m-5-5h10"/>',
  join: '<path d="M13 3h8v18h-8M2 12h14m-5-5 5 5-5 5"/>',
  accept: '<path d="m3 12 6 6L21 5"/>',
  cancel: '<path d="m5 5 14 14M19 5 5 19"/>',
  send: '<path d="m2 3 20 9-20 9 4-9Zm4 9h16"/>',
  edit: '<path d="m4 16 12-12 4 4L8 20H4Zm10-10 4 4"/>',
  reply: '<path d="m9 5-7 7 7 7m-7-7h13q7 0 7 8"/>',
  remove: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-7 0v6"/>',
  leader: '<path d="m3 7 5 5 4-8 4 8 5-5-2 13H5Z"/>',
  invite: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/>',
};
const actions: [string, keyof typeof paths][] = [
  ['[data-social-form="friend"],[data-social-create]', 'friend'],
  ['[data-social-form="club-create"],[data-club-create],[data-social-host]', 'create'],
  ['[data-social-form="club-join"],[data-club-join],[data-club-join-code],[data-social-join]', 'join'],
  ['[data-friend-accept],[data-club-accept]', 'accept'],
  ['[data-friend-decline],[data-club-decline],[data-social-cancel-form],[data-club-cancel],[data-club-compose-cancel]', 'cancel'],
  ['[data-friend-request],[data-club-post]', 'send'],
  ['[data-club-reply]', 'reply'], ['[data-club-edit]', 'edit'],
  ['[data-friend-remove],[data-club-kick],[data-club-delete]', 'remove'],
  ['[data-club-settings],[data-club-announcement-save],[data-club-role]', 'settings'],
  ['[data-club-promote]', 'leader'], ['[data-club-leave],[data-social-leave]', 'join'],
  ['[data-friend-invite]', 'invite'],
];
/** Adds decorative artwork while preserving existing labels and action attributes. */
export function decorateSocialActions(root: HTMLElement) {
  for (const button of root.querySelectorAll<HTMLButtonElement>("button")) {
    const kind = actions.find(([selector]) => button.matches(selector))?.[1];
    if (!kind || button.querySelector("[data-social-action-icon]")) continue;
    button.querySelector("svg")?.remove();
    button.insertAdjacentHTML("afterbegin", `<svg data-social-action-icon viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[kind]}</svg>`);
    button.classList.add("social-labeled-action");
  }
}
