# Friends and clubs

The game needs a running Node service for shared friend lists, invitations and clubs. A static website alone does not run these endpoints.

For local development, the existing Vite dev and preview servers include `/social` and `/signal` automatically.

For a built game, run `node tools/net/signal-server.mjs 5359` from the `game` directory. Configure the public service origin in the game's Friends > Service connection screen. The game uses that service for both social data and co-op signalling. An HTTPS website needs an HTTPS service endpoint.

The service saves its database in `.social/state.json`, outside Git. Set `BV_SOCIAL_FILE` to choose another path. Run one service instance for this JSON database and retain that file across restarts. Back up the database when moving the service.

Players create a display name and receive a friend code. Browser-held credentials authenticate social actions; public friend codes do not grant account access. Profiles are specific to their service and remembered in the browser. Character backup files do not contain social credentials.

Clubs use an eight-character join code. A leader approves membership requests, can remove members or transfer leadership, and must transfer leadership before leaving a club with other members. The last member leaving closes the club. Members share a board with the latest 30 messages; the interface shows the latest ten. Friend lists and club data refresh while the social panel is open.

Friend supplies supports donations and item-for-item offers. Requests are limited server-side to three per day and 30 requested units, with up to ten per request. Quotas reset at midnight in Taipei and are not refunded by cancellation. Accepted friends can see each other's open requests. Exchanges fill the whole request; donation requests can be filled partially.

Outgoing items are reserved in the character save before a network transaction. Repeated transaction ids are idempotent. The Pending transactions section retries unfinished operations or asks the server to cancel before returning reserved items. Incoming parcels use a saved claim id before collection and arrive through delivery. Keep the original social profile, service database and character save when recovering a pending transfer.
