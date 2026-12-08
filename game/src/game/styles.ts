// Every stylesheet the game page loads, in cascade order (a later rule wins at equal specificity). main.ts loads this
// module first, so this list decides the order, not the order the game's modules happen to load in. Modules still
// name their own CSS (the review pages load them on their own); a stylesheet named twice keeps its first place. The
// order is master d047cbb's (code-health C); ui/hud.css is linked by game.html itself, between payout6 and the fonts.
// A new stylesheet goes where its rules should win.
import "./ui/survival.css";
import "@fontsource/nunito/900.css";
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/700.css";
import "./ui/rarity.css";
import "./ui/ui3.css";
import "./ui/v6.css";
import "./ui/hud6.css";
import "./ui/reticle.css";
import "./ui/menu6.css";
import "./ui/loot6.css";
import "./story/talk6.css";
import "./story/joblog6.css";
import "./ui/map.css";
import "./home/econ.css";
import "./home/station6.css";
import "./home/vault6.css";
import "./ui/creator6.css";
import "./ui/payout6.css";
import "@fontsource/lilita-one";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/800.css";
import "./ui/interface-layout.css";
import "./ui/pause.css";
import "./story/story.css";
// a conversation one thing at a time (after talk6.css and story.css, whose layout it restages)
import "./story/talk-stage.css";
// last: how every control answers the pointer (research/ux/AFFORDANCE_AUDIT.md section 5)
import "./ui/afford.css";
