# The factory floor and the Fence's gambling props (Wave 5a): the models and their node contract

Delivered. The blockouts are gone: `home/factory-models.ts` dresses the vault kit's models, built by
`tools/blender/build/vault_factory.py` into `public/models/build/vault.glb`, and the item models and icons come from
`tools/items/models_econ.py`. Common rules match the vault kit: origin at the footprint centre, front +z, floor at y 0,
inside w × d metres, toon look, no ink outlines. `tools/blender/README.md` ("The factory floor") has the build, the
gates and the numbers.

The game shows, hides, spins and bobs these nodes by name. Each is a direct child of its model; find it with
`getObjectByName`. A change to a name or an axis must change `home/factory-models.ts`, `tools/factorycheck.mjs` and
`tools/blender/factory/check_glb.mjs` together.

| # | Asset | Footprint | Named nodes the game drives | What it is |
|---|---|---|---|---|
| 1 | Banana Ripening Room (`fac_ripen`) | 3 × 2 | `hopper`, `conveyor`, `roller_0..5` (spin on z), `output_tray`, `tray_slot0..5` (shown as the tray fills), `machine`, `ripening_racks`, `heat_lamp` (emissive: its scale pulses) | Stepped open shelving, bunches green to yellow left to right, two heater rods on a brass reflector, a thermostat cabinet; Premium Bunches (gold band) in the tray |
| 2 | Smoothie Bottling Line (`fac_bottler`) | 4 × 2 | as #1 with `roller_0..8`, plus `bottle_line`, `filler_nozzle` (bobs 0.08 down from its rest height) | A glass blender jar, a brass manifold with three nozzles over a row of pink bottles; a coconut in the hopper |
| 3 | Scrap Press (`fac_scrappress`) | 3 × 2 | as #1 plus `press_ram` (bobs 0.22 down), `press_bed` | A hydraulic press with two brass gauges and a pump tank; rifle rounds and machined gears in the tray |
| 4 | Counterfeit Coupon Press (`fac_coupon`) | 3 × 2 | as #1 plus `printer_roller_0..1` (spin on x, on the generator's power), `coupon_stack`, `ink_tank` | Two printing rollers between cast cheeks, a green ink tank, a stack of banana coupons, a cable and plug for the generator |
| 5 | The Fence's roulette wheel (`fence_roulette`, shown as `fence_props/roulette_wheel`) | on the teller counter | `roulette_wheel` (the bowl), `roulette_top` (the rotor: spin it about y) | 37 pockets: 18 red, 18 black, 1 green, brass frets; 0.55 m across |
| 6 | The Fence's coin (`fence_coin`, shown as `fence_props/fence_coin`) | on the counter | `fence_coin` (origin at its centre) | Brass, 0.24 across and 0.05 thick, so it can stand on its edge; a banana on heads (+y), the bank's front on tails |
| 7 | Sealed lockboxes | item | none | `lockbox_fine`, `lockbox_uncommon`, `lockbox_rare`, `lockbox_epic`: a ground model and an icon each, tinted with the tier's colour, more fittings with each tier, a brass seal, the printed odds tag |
| 8 | New items | item | none | `paper`, `ink`, `premium_bunch`, `machine_parts`: a ground model and an icon each |

`FENCE_PROPS` in `home/factory-models.ts` holds where the wheel and the coin sit on the counter. Double or Nothing
plays on them (`home/fence-roll.ts`): the camera eases to the counter, `fence_coin` is tossed and lands on the rolled
face (or its edge), or `roulette_top` spins and a loose ball drops into a pocket of the rolled colour. The ball baked
into the rotor (pocket 8) is collapsed at load and replaced by that loose ball; pocket k is green for k = 0, red for
odd k, black for even k, at -k x 360/37 degrees about +y from pocket 0.

Audio (ElevenLabs, research/audio/QUEUE.md): coinFlip / coinLand, rouletteSpin, lockboxOpen, stingWin / stingLose /
stingReview (home/econ-ui.ts), and a hum loop per line (facRipen, facBottler, facScrappress, facCoupon) that the
vault plays near a running line (home/bunker.ts humFactories).
