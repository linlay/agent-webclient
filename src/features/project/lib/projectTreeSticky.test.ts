import {
  PROJECT_TREE_ROW_HEIGHT,
  PROJECT_TREE_STICKY_MAX_ITEMS,
  isSameStickyResult,
  resolveProjectStickyDirectories,
  resolveStickyMaxItems,
  type StickyDirectoryMetric,
} from "./projectTreeSticky";

const row = (path: string, depth: number, top: number, bottom: number): StickyDirectoryMetric => ({
  path,
  depth,
  top,
  bottom,
});

describe("projectTreeSticky", () => {
  it("computes max sticky items from viewport height with floor and cap guards", () => {
    expect(resolveStickyMaxItems(0)).toBe(0);
    expect(resolveStickyMaxItems(PROJECT_TREE_ROW_HEIGHT * 2)).toBe(0);
    expect(resolveStickyMaxItems(PROJECT_TREE_ROW_HEIGHT * 3)).toBe(1);
    expect(resolveStickyMaxItems(300)).toBe(Math.floor((300 * 0.4) / PROJECT_TREE_ROW_HEIGHT));
    expect(resolveStickyMaxItems(2000)).toBe(PROJECT_TREE_STICKY_MAX_ITEMS);
  });

  it("returns empty when scrollTop is at or above zero", () => {
    const metrics = [row("src", 0, 0, 270)];
    expect(resolveProjectStickyDirectories({ metrics, scrollTop: 0, viewportHeight: 400 })).toEqual({
      items: [],
      height: 0,
    });
    expect(resolveProjectStickyDirectories({ metrics, scrollTop: -10, viewportHeight: 400 })).toEqual({
      items: [],
      height: 0,
    });
  });

  it("sticks nested parent directories in depth order", () => {
    const metrics = [
      row("src", 0, 0, 405),
      row("src/main", 1, 27, 324),
      row("src/main/modules", 2, 54, 243),
    ];
    const result = resolveProjectStickyDirectories({
      metrics,
      scrollTop: 100,
      viewportHeight: 600,
    });
    expect(result).toEqual({
      height: 81,
      items: [
        { path: "src", depth: 0, top: 0, originTop: 0 },
        { path: "src/main", depth: 1, top: 27, originTop: 27 },
        { path: "src/main/modules", depth: 2, top: 54, originTop: 54 },
      ],
    });
  });

  it("skips empty expanded directories", () => {
    const metrics = [
      row("empty", 0, 0, 27),
      row("src", 0, 27, 300),
    ];
    const result = resolveProjectStickyDirectories({
      metrics,
      scrollTop: 40,
      viewportHeight: 400,
    });
    expect(result.items.map((item) => item.path)).toEqual(["src"]);
  });

  it("pushes out the deepest sticky directory smoothly and pops it past its bottom", () => {
    const metrics = [
      row("src", 0, 0, 400),
      row("src/main", 1, 27, 150),
    ];
    // scrollTop=106 -> slotBottom for depth=1 is 106+54=160 -> pushOffset = 150-160 = -10
    const pushing = resolveProjectStickyDirectories({
      metrics,
      scrollTop: 106,
      viewportHeight: 600,
    });
    expect(pushing).toEqual({
      height: 44,
      items: [
        { path: "src", depth: 0, top: 0, originTop: 0 },
        { path: "src/main", depth: 1, top: 17, originTop: 27 },
      ],
    });

    // scrollTop=124 -> slotTop for depth=1 is 124+27=151 > bottom(150) -> src/main popped
    const popped = resolveProjectStickyDirectories({
      metrics,
      scrollTop: 124,
      viewportHeight: 600,
    });
    expect(popped).toEqual({
      height: 27,
      items: [{ path: "src", depth: 0, top: 0, originTop: 0 }],
    });
  });

  it("does not chain an unrelated sibling subtree under the active parent", () => {
    const metrics = [
      row("src", 0, 0, 200),
      row("other", 0, 200, 400),
      row("other/nested", 1, 227, 380),
    ];
    const result = resolveProjectStickyDirectories({
      metrics,
      scrollTop: 150,
      viewportHeight: 600,
    });
    expect(result.items.map((item) => item.path)).toEqual(["src"]);
  });

  it("caps sticky stack depth when viewport is short or nesting exceeds maxItems", () => {
    const metrics = Array.from({ length: 10 }, (_, depth) => row(
      Array.from({ length: depth + 1 }, (__, i) => `d${i}`).join("/"),
      depth,
      depth * 27,
      1000,
    ));

    expect(resolveProjectStickyDirectories({
      metrics,
      scrollTop: 300,
      viewportHeight: PROJECT_TREE_ROW_HEIGHT * 2,
    })).toEqual({ items: [], height: 0 });

    const capped = resolveProjectStickyDirectories({
      metrics,
      scrollTop: 300,
      viewportHeight: 2000,
    });
    expect(capped.items).toHaveLength(PROJECT_TREE_STICKY_MAX_ITEMS);
  });

  it("compares sticky results accurately", () => {
    const base = {
      height: 54,
      items: [
        { path: "src", depth: 0, top: 0, originTop: 0 },
        { path: "src/main", depth: 1, top: 27, originTop: 27 },
      ],
    };
    expect(isSameStickyResult(base, { height: 54, items: base.items.map((item) => ({ ...item })) })).toBe(true);
    expect(isSameStickyResult(base, { ...base, height: 50 })).toBe(false);
    expect(isSameStickyResult(base, {
      height: 54,
      items: [base.items[0], { ...base.items[1], top: 25 }],
    })).toBe(false);
    expect(isSameStickyResult(base, { height: 27, items: [base.items[0]] })).toBe(false);
  });
});
