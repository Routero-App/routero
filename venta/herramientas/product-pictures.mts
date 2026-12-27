/*
  venta/herramientas/product-pictures.mts — The pictures of the sample products in the website's screenshots, drawn here so they show
  no real brand. The app gives them the same treatment as a photo that a company uploads (07-photos.js): a square image, 60 KB at most.
  screenshots.mts uses it. The seed picks which products appear; if it changes and one has no drawing, the tool stops and says which.
*/
import type { Page } from "playwright";

/** Runs inside the page: { "P-demo-agua": "data:image/png;base64,…" }, by product id or, when a flavor looks different, by variant id. */
export async function drawPictures(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const SIDE = 192;
    const INK = "#33404f";
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const c = canvas.getContext("2d")!;

    const shape = (color: string, path: string) => {
      const p = new Path2D(path);
      c.fillStyle = color;
      c.fill(p);
      c.stroke(p);
    };
    const line = (path: string, color = INK, width = 2.6) => {
      c.save();
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke(new Path2D(path));
      c.restore();
    };
    const dot = (color: string, x: number, y: number, r: number) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    };

    // every picture is drawn on a 100 × 100 square
    const bottle = (x: number, liquid: string, cap: string, label: string) => {
      const at = (s: string) => s.replace(/(-?\d+(?:\.\d+)?),/g, (_, n) => Number(n) + x + ",");
      shape(cap, at("M-6,10 L6,10 L6,19 L-6,19 Z"));
      shape(
        liquid,
        at("M-5,19 L5,19 C5,29 14,30 14,41 L14,85 Q14,91 8,91 L-8,91 Q-14,91 -14,85 L-14,41 C-14,30 -5,29 -5,19 Z")
      );
      shape(label, at("M-14,50 L14,50 L14,70 L-14,70 Z"));
    };
    const bag = (body: string, band: string) => {
      shape(body, "M25,16 L75,16 L73,24 Q80,55 75,90 L25,90 Q20,55 27,24 Z");
      line("M28,24 L72,24");
      shape(band, "M23,44 L77,44 L77.5,70 L22.5,70 Z");
    };

    const DRAWINGS: Record<string, [background: string, draw: () => void]> = {
      "P-demo-agua": [
        "#e3f1fb",
        () => {
          bottle(34, "#b9e0f7", "#2f7fc1", "#ffffff");
          bottle(66, "#b9e0f7", "#2f7fc1", "#ffffff");
          for (const x of [34, 66])
            shape("#5fb0e5", `M${x},53 C${x + 8},62 ${x + 4},67 ${x},67 C${x - 4},67 ${x - 8},62 ${x},53 Z`);
        },
      ],
      "P-demo-limonada": [
        "#fdf6d2",
        () => {
          bottle(34, "#f7e27a", "#5b9f4a", "#ffffff");
          bottle(66, "#f7e27a", "#5b9f4a", "#ffffff");
          for (const x of [34, 66]) shape("#f2c531", `M${x - 9},60 Q${x},51 ${x + 9},60 Q${x},69 ${x - 9},60 Z`);
        },
      ],
      "P-demo-brownies": [
        "#f6e8dc",
        () => {
          shape("#d5dbe2", "M12,40 L88,40 L82,78 L18,78 Z");
          for (const x of [20, 41, 62]) {
            shape("#7a4a2e", `M${x},28 L${x + 18},28 L${x + 18},45 L${x},45 Z`);
            shape("#6a3d25", `M${x},48 L${x + 18},48 L${x + 18},66 L${x},66 Z`);
            for (const y of [35, 56]) (dot("#c99a6b", x + 6, y, 1.9), dot("#c99a6b", x + 13, y + 4, 1.9));
          }
        },
      ],
      "V-demo-croissant-1": ["#fdf0dc", () => croissant(false)],
      "V-demo-croissant-2": ["#f6e8dc", () => croissant(true)],
      "P-demo-cafe": [
        "#efe6dd",
        () => {
          bag("#7b5237", "#f3e4cf");
          shape("#5a3822", "M50,47 C62,47 62,67 50,67 C38,67 38,47 50,47 Z");
          line("M51,48 C45,54 56,60 49,66", "#f3e4cf");
        },
      ],
      "P-demo-mani": [
        "#fdeedd",
        () => {
          bag("#d9583b", "#fff3dc");
          shape("#d9a55c", "M37,58 C37,49 47,51 50,54 C54,49 64,50 64,57 C64,65 54,65 50,61 C46,66 37,66 37,58 Z");
        },
      ],
      "P-demo-arroz": [
        "#e9f3ea",
        () => {
          bag("#fbfbf6", "#3f8f5f");
          for (const [x, y, r] of [
            [38, 55, -0.5],
            [49, 61, 0.4],
            [60, 54, -0.2],
            [44, 50, 0.7],
            [62, 63, 0.6],
          ]) {
            c.save();
            c.translate(x, y);
            c.rotate(r);
            c.fillStyle = "#ffffff";
            c.beginPath();
            c.ellipse(0, 0, 5, 2.2, 0, 0, Math.PI * 2);
            c.fill();
            c.restore();
          }
        },
      ],
      "P-demo-servilletas": [
        "#e8f4f3",
        () => {
          for (let k = 0; k < 4; k++)
            shape("#ffffff", `M16,${72 - k * 7} L50,${86 - k * 7} L84,${72 - k * 7} L50,${58 - k * 7} Z`);
          shape("#7fcac5", "M43,40 L57,34 L57,68.5 L50,65 L43,68 Z");
        },
      ],
    };
    function croissant(chocolate: boolean) {
      const crust = chocolate ? "#b9713a" : "#e2a24d";
      shape(
        crust,
        "M10,68 C10,38 30,24 50,24 C70,24 90,38 90,68 C84,76 76,74 72,66 C66,54 58,51 50,51 C42,51 34,54 28,66 C24,74 16,76 10,68 Z"
      );
      line("M35,28 C31,38 32,47 36,54");
      line("M65,28 C69,38 68,47 64,54");
      line("M19,45 C21,54 25,60 29,63");
      line("M81,45 C79,54 75,60 71,63");
      if (chocolate) line("M22,42 L30,50 L36,33 L44,45 L51,29 L57,45 L65,33 L71,50 L79,43", "#4a2b1a", 4);
    }

    const pictures: Record<string, string> = {};
    for (const [id, [background, draw]] of Object.entries(DRAWINGS)) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = background;
      c.fillRect(0, 0, SIDE, SIDE);
      c.scale(SIDE / 100, SIDE / 100);
      c.lineJoin = c.lineCap = "round";
      c.lineWidth = 2.6;
      c.strokeStyle = INK;
      draw();
      pictures[id] = canvas.toDataURL("image/png");
    }
    return pictures;
  });
}
