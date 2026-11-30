"""Assemble the G1.5 council packet from the capture runs: picks one or two frames per item, renames them by section
and re-saves them as optimised PNG (lossless). Sources are the /tmp capture folders written by tools/g15/council.mjs,
tools/g15/video.mjs and the existing drivers run with --shots under tools/g15/vp1080.mjs.
    python3 tools/g15/package.py [/tmp/bv-g15] [research/look/G1_5_council]"""
import os, shutil, sys
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else "/tmp/bv-g15"
DST = sys.argv[2] if len(sys.argv) > 2 else "research/look/G1_5_council"
S, X = f"{SRC}/shots", f"{SRC}/s1080"
PICK = {
    "gameplay": [
        ("g00_exile_beach_first_seconds", f"{S}/area_00_beach_spawn_as_landed.png"),
        ("g01_exile_beach", f"{S}/area_01_exile_beach.png"),
        ("g02_palm_edge_checkpoint", f"{S}/area_02_palm_edge_checkpoint.png"),
        ("g03_lookout_bend", f"{S}/area_03_lookout_bend.png"),
        ("g04_peel_gang_camp", f"{S}/area_04_peel_gang_camp.png"),
        ("g05_old_plantation_yard", f"{S}/area_05_plantation_yard.png"),
        ("g06_farmhouse_interior_roof_cut", f"{S}/area_06_farmhouse_interior.png"),
        ("g07_barn_with_r1", f"{S}/area_07_barn_r1.png"),
        ("g08_foremans_yard", f"{S}/area_08_foremans_yard.png"),
        ("g09_mangrove_boardwalk", f"{S}/area_09_mangrove_boardwalk.png"),
        ("g09b_mangrove_croc_bite", f"{S}/area_09c_mangrove_croc_1.png"),
        ("g10_smugglers_cove_boat", f"{S}/area_10_smugglers_cove_boat.png"),
        ("g11_grotto_mouth", f"{S}/area_11_grotto_mouth.png"),
        ("g12_grotto_smugglers_hall", f"{S}/area_12_grotto_smugglers_hall.png"),
        ("g13_grotto_root_chamber", f"{S}/area_13_grotto_root_chamber.png"),
    ],
    "combat": [
        ("c01_wild_monkey_fires_tracer", f"{S}/combat_01_wild_monkey_fires_0.png"),
        ("c01b_wild_monkey_tracer_hits", f"{S}/combat_01_wild_monkey_fires_0b.png"),
        ("c02_hired_guns_pair_flank", f"{S}/combat_02_hired_guns_1.png"),
        ("c02b_hired_guns_pair_later", f"{S}/combat_02_hired_guns_7.png"),
        ("c03_pirate_landing", f"{S}/combat_03_pirate_landing_0.png"),
        ("c03b_pirates_advance", f"{S}/combat_03_pirate_landing_2.png"),
        ("c04_boar_windup", f"{S}/combat_04_boar_windup.png"),
        ("c04b_boar_charge", f"{S}/combat_04_boar_charge_1.png"),
        ("c05_boss_fight_escorts", f"{S}/combat_05_boss_fight_3.png"),
        ("c05b_boss_slam_mid_reload", f"{S}/combat_05_boss_fight_7.png"),
        ("c06_headshot_crit", f"{S}/combat_06_headshot_crit_0.png"),
        ("c07_reload_ring_and_bar", f"{S}/combat_07_reload_ring_bar.png"),
        ("c08_dash_ghosts", f"{S}/combat_08_dash_ghosts_1.png"),
        ("c09_long_gun_in_hand", f"{S}/combat_09_long_gun_in_hand.png"),
        ("c09b_long_gun_aimed", f"{S}/combat_09b_long_gun_ads.png"),
    ],
    "ui": [
        ("u01_hud_raid", f"{S}/ui_01_hud_raid.png"),
        ("u01b_minimap_and_tracker_crop", f"{S}/ui_01b_hud_minimap_crop.png"),
        ("u01c_hud_bottom_bar_crop", f"{S}/ui_01c_hud_bottom_crop.png"),
        ("u02_tab_pack", f"{S}/ui_02_tab_pack.png"),
        ("u03_loot_body_mid_search", f"{S}/ui_03_loot_mid_search.png"),
        ("u03b_loot_body_revealed", f"{S}/ui_03b_loot_revealed.png"),
        ("u03c_loot_crate_mid_search", f"{S}/ui_03c_crate_mid_search.png"),
        ("u04_settings", f"{S}/ui_04_settings.png"),
        ("u05_map_surface", f"{S}/ui_05_map_surface.png"),
        ("u06_map_markers_placed", f"{S}/ui_06_map_markers.png"),
        ("u07_map_underground_blueprint", f"{S}/ui_07_map_underground.png"),
        ("u08_tune_panel", f"{S}/ui_08_tune_panel.png"),
    ],
    "vault": [
        ("v01_vault_empty", f"{S}/vault_01_empty.png"),
        ("v01b_vault_empty_corner", f"{S}/vault_01b_empty_open_corner.png"),
        ("v02_build_mode_empty", f"{S}/vault_02_build_mode_empty.png"),
        ("v03_vault_built_up", f"{S}/vault_03_built_spawn.png"),
        ("v03b_vault_built_fence_desk", f"{S}/vault_03b_built_fence_desk.png"),
        ("v03c_vault_built_bench", f"{S}/vault_03c_built_bench_machines.png"),
        ("v03d_vault_built_sal_med", f"{S}/vault_03d_built_sal_med.png"),
        ("v04_build_mode_built", f"{S}/vault_04_build_mode_built.png"),
        ("v04b_build_ghost", f"{X}/econ/02-build-ripen-ghost.png"),
        ("v05_banana_express_board", f"{S}/vault_05_banana_express_board.png"),
        ("v06_payout_slip_double_or_nothing", f"{X}/econ/06-slip.png"),
        ("v07_coin_mid_flip", f"{X}/econ/07b-coin-high.png"),
        ("v07b_coin_landed", f"{X}/econ/07d-coin-landed.png"),
        ("v08_roulette_spinning", f"{X}/econ/16b-wheel-chase.png"),
        ("v08b_roulette_settled", f"{X}/econ/16d-ball-settled.png"),
        ("v09_performance_review", f"{X}/econ/10-performance-review.png"),
        ("v10_factory_lines_running", f"{X}/factory/ingame_floor.png"),
        ("v10b_factory_line_panel", f"{X}/econ/11-line-panel.png"),
        ("v11_npc_barney", f"{X}/tut/t00-barney-greets.png"),
        ("v12_npc_sal", f"{X}/story/s07-sal-dialogue-shop.png"),
        ("v13_npc_fence", f"{X}/story/s08-fence-dialogue.png"),
        ("v14_npc_dial", f"{X}/story/s06-radio-dialogue.png"),
        ("v15_barney_hint_vault", f"{X}/tut/t01-legs-hint.png"),
        ("v15b_barney_hint_raid", f"{X}/tut/t07-fight-hint.png"),
        ("v16_character_creator", f"{S}/creator_01.png"),
        ("v16b_character_creator_turned", f"{S}/creator_02_turned.png"),
    ],
    "story": [
        ("s01_intro_ferry", f"{X}/story/s01-intro-ferry.png"),
        ("s02_intro_thrown", f"{X}/story/s02-intro-thrown.png"),
        ("s03_intro_beach", f"{X}/story/s03-intro-beach.png"),
        ("s04_intro_hatch", f"{X}/story/s04-intro-hatch.png"),
        ("s05_note_read", f"{X}/story/s14-note-read.png"),
        ("s06_keeper_wren_trader", f"{X}/story/s11-keeper-dialogue.png"),
    ],
}
missing = []
for sec, items in PICK.items():
    os.makedirs(f"{DST}/{sec}", exist_ok=True)
    for name, src in items:
        if not os.path.exists(src):
            missing.append(src); continue
        im = Image.open(src)
        assert im.size in ((1920, 1080),) or "crop" in name, (src, im.size)
        im.convert("RGB").save(f"{DST}/{sec}/{name}.png", optimize=True)
os.makedirs(f"{DST}/video", exist_ok=True)
for f in ["g15_raid_segment.webm", "g15_raid_segment_sheet.jpg", "g15_dash_reload.webm", "g15_dash_reload_sheet.jpg"]:
    if os.path.exists(f"{SRC}/video/{f}"): shutil.copy(f"{SRC}/video/{f}", f"{DST}/video/{f}")
    else: missing.append(f)
print("missing:", missing)
