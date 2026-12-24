export type Season = "spring" | "summer" | "autumn" | "winter";
type Pen = CanvasRenderingContext2D;

// Desktop sends its own skin IDs. Imported skins and future IDs stay plain.
export function seasonForDesktopSkin(skinId: string): Season | undefined {
  switch (skinId) {
    case "default": return "autumn";
    case "mist": return "summer";
    case "ocean": return "winter";
    case "violet": return "spring";
  }
}

// Paint the small shapes just once per theme. Draw all sprites in a 24 x 24
// square centered at the origin, with headroom for large crystals on Retina.
function sprite(draw: (ctx: Pen) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(4, 0, 0, 4, 48, 48);
    ctx.lineCap = ctx.lineJoin = "round";
    draw(ctx);
  }
  return canvas;
}

export function stamp(ctx: Pen, image: HTMLCanvasElement, x: number, y: number,
  radius: number, rotation = 0, squash = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.drawImage(image, -radius, -radius * squash, 2 * radius, 2 * radius * squash);
  ctx.restore();
}

function disc(ctx: Pen, radius: number, fill: string | CanvasGradient) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
}

function path(ctx: Pen, d: string, fill: string | CanvasGradient, edge: string, width = 0.75) {
  const shape = new Path2D(d);
  ctx.fillStyle = fill;
  ctx.fill(shape);
  ctx.strokeStyle = edge;
  ctx.lineWidth = width;
  ctx.stroke(shape);
}

function crystal(ctx: Pen, dark: boolean) {
  // A two-tone outline stays readable when the host wallpaper changes.
  const arm = new Path2D("M0 0V-10 M-3 -7L0 -4L3 -7 M-2 -9L0 -7L2 -9 M0 -2L1.73 -1");
  for (const width of [2.55, 1.28]) {
    ctx.strokeStyle = width > 2 ? dark ? "#4c9fdb" : "#ffffffed" : dark ? "#f1fdff" : "#367dce";
    ctx.lineWidth = width;
    for (let i = 0; i < 6; i++) {
      ctx.stroke(arm);
      ctx.rotate(Math.PI / 3);
    }
  }
  disc(ctx, 1.15, "white");
}

function snow(ctx: Pen, dark: boolean) {
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 12);
  glow.addColorStop(0, dark ? "#a2dbffdd" : "#468fd6cc");
  glow.addColorStop(1, "#8dcaff00");
  disc(ctx, 12, glow);
  disc(ctx, 5.7, dark ? "#effcff" : "#4d98e4");
  ctx.translate(-1, -1.1);
  disc(ctx, 3.2, "white");
}

function blossom(ctx: Pen, dark: boolean) {
  const tone = ctx.createRadialGradient(0, 0, 0.4, 0, 0, 10);
  tone.addColorStop(0, "#d4366d");
  tone.addColorStop(0.58, dark ? "#ff96b9" : "#ff87ae");
  tone.addColorStop(1, "#ffe4f1");
  for (let i = 0; i < 5; i++) {
    path(ctx, "M0 0Q-6 -7 -1.6 -10.6L0 -9L1.6 -10.6Q6 -7 0 0Z", tone, dark ? "#ffc1d7" : "#d85683", 0.55);
    ctx.fillStyle = "#ffef9e";
    ctx.fillRect(-0.45, -4, 0.9, 3.5);
    ctx.rotate(2 * Math.PI / 5);
  }
  disc(ctx, 1.85, "#fff5be");
}

function petal(ctx: Pen, deep: boolean) {
  const tone = ctx.createLinearGradient(-4, -8, 4, 8);
  tone.addColorStop(0, deep ? "#ffabcb" : "#fff2f6");
  tone.addColorStop(0.55, deep ? "#f25b91" : "#ff98b7");
  tone.addColorStop(1, deep ? "#d72d67" : "#e14d8c");
  path(ctx, "M0 10C-6 5 -10 -6 -2 -10L0 -7L3 -10C10 -4 6 6 0 10Z", tone, "#cc3b72", 0.85);
  path(ctx, "M-3 -7Q-6 0 0 8Q-4 0 -3 -7Z", "#ffe8f3b8", "transparent");
}

function maple(ctx: Pen, scarlet: boolean) {
  const tone = ctx.createLinearGradient(-5, -9, 6, 7);
  tone.addColorStop(0, scarlet ? "#ffb25e" : "#ffe789");
  tone.addColorStop(0.53, scarlet ? "#f55b35" : "#ffb12f");
  tone.addColorStop(1, scarlet ? "#bc3623" : "#e06920");
  path(ctx, "M0 -11L2 -5L4 -6L3 -1L8 -6L8 -3L11 -3L9 0L10 1L5 4L6 6L1 5L0 10L-1 5L-6 6L-5 4L-10 1L-9 0L-11 -3L-8 -3L-8 -6L-3 -1L-4 -6L-2 -5Z",
    tone, scarlet ? "#b43822" : "#d07a19", 0.6);
  ctx.strokeStyle = "#fff1b8da";
  ctx.lineWidth = 0.7;
  ctx.stroke(new Path2D("M0 5V-7M-6 -2L0 3L6 -2"));
}

function leaf(ctx: Pen, summer: boolean) {
  const tone = ctx.createLinearGradient(-6, 0, 5, 0);
  tone.addColorStop(0, summer ? "#bcdf67" : "#ffda58");
  tone.addColorStop(1, summer ? "#349467" : "#ea6726");
  path(ctx, "M0 -11Q13 2 0 9Q-12 2 0 -11Z", tone, summer ? "#388956" : "#c8631e");
  ctx.lineWidth = 0.85;
  ctx.strokeStyle = summer ? "#e7ffb4" : "#fff2a9";
  ctx.stroke(new Path2D("M0 -7V10M-3 -1L0 2L3 -1"));
}

function firefly(ctx: Pen, dark: boolean, winged: boolean) {
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 12);
  glow.addColorStop(0, "#fff992");
  glow.addColorStop(0.26, dark ? "#cbff37ab" : "#fff847bb");
  glow.addColorStop(0.58, dark ? "#8cf94e44" : "#94ce433d");
  glow.addColorStop(1, "#85dc5600");
  disc(ctx, 12, glow);
  if (winged) {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      path(ctx, "M0 0C-1 -7 -8 -7 -5 -3Q-3 -1 0 0Z", "#ffffffe0", "#54833c", 0.4);
      ctx.restore();
    }
    disc(ctx, 1.52, "#315f44");
    ctx.translate(0, 1.7);
  }
  disc(ctx, 1.85, dark ? "#caff78" : "#63861d");
  disc(ctx, 1.25, "#ffffbd");
}

export function seasonArt(season: Season, dark: boolean) {
  switch (season) {
    case "spring":
      return { small: sprite(ctx => petal(ctx, false)), medium: sprite(ctx => petal(ctx, true)),
        accent: sprite(ctx => blossom(ctx, dark)) };
    case "autumn":
      return { small: sprite(ctx => leaf(ctx, false)), medium: sprite(ctx => maple(ctx, false)),
        accent: sprite(ctx => maple(ctx, true)) };
    case "summer":
      return { small: sprite(ctx => firefly(ctx, dark, false)), medium: sprite(ctx => firefly(ctx, dark, true)),
        accent: sprite(ctx => leaf(ctx, true)) };
    case "winter": {
      const flake = sprite(ctx => crystal(ctx, dark));
      return { small: sprite(ctx => snow(ctx, dark)), medium: flake, accent: flake };
    }
  }
}
