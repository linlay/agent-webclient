import React, { useContext, useEffect, useState } from "react";
import { composerDecorationDataUrl, COMPOSER_SVG_PREFIX, type COMPOSER_DECORATION_SLOTS } from "@/shared/contracts/generated/agentWebclientBridge";
import { SkinVisualContext } from "@/shared/ui/SkinVisual";
import { ComposerParticles } from "./ComposerParticles";
import styles from "./ComposerDecoration.module.css";

type Slot = typeof COMPOSER_DECORATION_SLOTS[number];
type Artwork = { slot: Slot; animated: string; still: string; tile?: { width: number; height: number } };

// The validated viewBox defines a tile in CSS pixels. Resizing the composer
// reveals or crops the artwork horizontally without rescaling its motion.
function topTile(still: string) {
  const source = atob(still.slice(COMPOSER_SVG_PREFIX.length));
  const box = /viewBox="([^"]+)"/.exec(source)?.[1].split(" ").map(Number);
  return box && { width: box[2], height: box[3] };
}

// An isolated image keeps authored SVG outside the editor DOM. SMIL inside an
// image cannot be paused with CSS, so swap to its animation-free representation.
export function ComposerDecoration({ draftLength }: { draftLength: number }) {
  const context = useContext(SkinVisualContext);
  const [loaded, setLoaded] = useState<{ context: typeof context; art: Artwork[] }>();
  const [play, setPlay] = useState(false);
  useEffect(() => {
    if (!context?.decorations?.length && !context?.hasParticle) {
      setLoaded(undefined);
      return;
    }
    let active = true;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPlay(!document.hidden && !preference.matches);
    update();
    preference.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    void Promise.all((context.decorations ?? []).map(async slot => {
      const animated = await context.getAsset(slot).catch(() => null);
      const still = composerDecorationDataUrl(animated, true);
      if (!animated || !still) return null;
      const art: Artwork = { slot, animated, still };
      if (slot === "composer.top") art.tile = topTile(still);
      return art;
    })).then(items => {
      if (active) setLoaded({ context, art: items.filter((item): item is Artwork => item !== null) });
    });
    return () => {
      active = false;
      preference.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [context]);
  const art = loaded && loaded.context === context ? loaded.art : [];
  const particles = play && context?.hasParticle;
  if (!art.length && !particles) return null;
  const image = (item: Artwork) => (
    <img key={item.slot} data-composer-decoration={item.slot} alt="" draggable={false}
      src={play ? item.animated : item.still} onLoad={event => { event.currentTarget.hidden = false; }}
      onError={event => { event.currentTarget.hidden = true; }} />
  );
  const top = art.find(item => item.slot === "composer.top");
  return (
    <div aria-hidden="true" className={styles.layer} data-writing={draftLength > 0 || undefined}>
      {top?.tile && (
        <div data-composer-decoration={top.slot} className={styles.top} style={{
          height: top.tile.height,
          backgroundSize: `${top.tile.width}px 100%`,
          backgroundImage: `url("${play ? top.animated : top.still}")`,
        }} />
      )}
      {particles && <ComposerParticles key={context.identity} getAsset={context.getAsset} draftLength={draftLength} />}
      <div className={styles.corners}>{art.filter(item => item !== top).map(image)}</div>
    </div>
  );
}
