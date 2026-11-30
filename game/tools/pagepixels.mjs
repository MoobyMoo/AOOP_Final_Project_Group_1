// Comparing what a page shows from one moment to the next (tools/seethroughshots.mjs): captures of a page region are
// kept in the page itself (window.__st), where a canvas can read their pixels, and compared there.

/** keep a capture of a page region in the page as `window.__st[slot]`, for changed() */
export async function keep(page, slot, clip) {
  const png = (await page.screenshot({ type: "png", clip })).toString("base64");
  await page.evaluate(
    async ([slot, data]) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext("2d");
      x.drawImage(img, 0, 0);
      (window.__st ??= {})[slot] = x.getImageData(0, 0, c.width, c.height);
    },
    [slot, png],
  );
}
/** the share of two kept captures' pixels that differ by more than 48 in a channel, skipping a box (image px) */
export function changed(page, a, b, skip = null) {
  return page.evaluate(
    ([a, b, skip]) => {
      const A = window.__st[a];
      const B = window.__st[b];
      let n = 0;
      let all = 0;
      for (let y = 0; y < A.height; y++) {
        for (let x = 0; x < A.width; x++) {
          if (skip && x >= skip[0] && x < skip[2] && y >= skip[1] && y < skip[3]) continue;
          const i = (y * A.width + x) * 4;
          const d = Math.max(
            Math.abs(A.data[i] - B.data[i]),
            Math.abs(A.data[i + 1] - B.data[i + 1]),
            Math.abs(A.data[i + 2] - B.data[i + 2]),
          );
          all++;
          if (d > 48) n++;
        }
      }
      return n / all;
    },
    [a, b, skip],
  );
}
/** run `step(i)` n times under a still camera and return each step's changed share of the page region `clip` */
export async function sweep(page, clip, n, step) {
  const shares = [];
  await keep(page, "prev", clip);
  for (let i = 0; i < n; i++) {
    await step(i);
    await page.waitForTimeout(60);
    await keep(page, "now", clip);
    shares.push(await changed(page, "prev", "now"));
    await page.evaluate(() => (window.__st.prev = window.__st.now));
  }
  return shares;
}
