// SPDX-License-Identifier: BSD-2-Clause

// Each print is cut from flat shapes on the same 1000 × 500 sheet.
type Cut = readonly [x: number, y: number, width: number, height: number, color: number];
type Note = { at: [number, number]; heading: string; lines: [string, string] };

export type Plate = {
  title: string;
  time: string;
  light: string;
  caption: [string, string];
  notes: [Note, Note];
  paper: number;
  inks: number[];
  cuts: Cut[];
};

// Horizontal cuts keep curves portable without a texture, shader or SVG.
function disc(cx: number, cy: number, radius: number, color: number): Cut[] {
  const dy = 4;
  const cuts: Cut[] = [];
  for (let y = -radius; y < radius; y += dy) {
    const half = Math.round(Math.sqrt(radius ** 2 - (y + dy / 2) ** 2));
    cuts.push([cx - half, cy + y, half * 2, dy, color]);
  }
  return cuts;
}

export const plates: Plate[] = [
  {
    title: 'Sun court', time: '16:40', light: 'Afternoon',
    caption: ['A cool arch and a sunlit stair', 'share an empty courtyard.'],
    notes: [
      { at: [153, 265], heading: 'An arch in shade', lines: ['A second, deeper red sits just', 'inside the opening.'] },
      { at: [728, 372], heading: 'The western stair', lines: ['Each tread catches a thin edge', 'of the afternoon sun.'] },
    ],
    paper: 0xe9ae87ff, inks: [0xffe3b0ff, 0xdf8858ff, 0xb35c40ff, 0x61332fff],
    cuts: [
      ...disc(685, 118, 70, 0xffe3b0ff),
      [378, 260, 622, 99, 0xcb805cff], [760, 223, 240, 136, 0xcb805cff],
      [0, 348, 1000, 152, 0xe8b17bff],
      [0, 79, 325, 306, 0xdf8858ff], [325, 79, 66, 306, 0xaa583fff],
      ...disc(157, 244, 84, 0x61332fff), [73, 244, 168, 141, 0x61332fff],
      [73, 269, 38, 116, 0x884636ff], [0, 385, 391, 16, 0xcf8c63ff],
      ...Array.from({ length: 7 }, (_, i): Cut[] => {
        const x = 424 + 84 * i, y = 464 - 35 * i;
        return [[x, y, 1000 - x, 500 - y, 0xb35c40ff], [x, y, 1000 - x, 7, 0xf2b576ff]];
      }).flat(),
    ],
  },
  {
    title: 'Sea bath', time: '07:15', light: 'First light',
    caption: ['Beyond the last diving board,', 'the pool gives way to open sea.'],
    notes: [
      { at: [395, 181], heading: 'The cantilever', lines: ['The upper board reaches past', 'its pillar into open sky.'] },
      { at: [726, 384], heading: 'Two waterlines', lines: ['A narrow strip of concrete divides', 'the still pool from the tide.'] },
    ],
    paper: 0xb8d5cfff, inks: [0xe2d7b6ff, 0x86b4abff, 0x417e80ff, 0x224d55ff],
    cuts: [
      [0, 240, 1000, 260, 0x79a9a5ff], [0, 238, 1000, 5, 0xe4e2c8ff],
      [687, 268, 201, 5, 0x9bc4b8ff], [813, 285, 187, 5, 0x9bc4b8ff],
      [0, 355, 1000, 33, 0xd6c9a7ff], [0, 379, 1000, 13, 0x385e60ff],
      [0, 392, 1000, 108, 0x417e80ff], [560, 422, 143, 5, 0x78aaa0ff], [641, 442, 236, 6, 0x78aaa0ff],
      [219, 135, 70, 221, 0xe2d7b6ff], [265, 135, 24, 221, 0x7f9991ff],
      [191, 125, 286, 15, 0xe2d7b6ff], [191, 140, 286, 9, 0x526f6eff],
      [221, 231, 164, 11, 0xe2d7b6ff], [221, 242, 164, 7, 0x526f6eff],
      [0, 323, 255, 36, 0xb0b3a0ff], [0, 349, 255, 10, 0x516e6bff],
      [0, 456, 312, 44, 0x224d55ff], [0, 441, 237, 17, 0x567b78ff],
    ],
  },
  {
    title: 'Last platform', time: '20:55', light: 'Blue hour',
    caption: ['The last strip of evening light', 'hangs over an empty platform.'],
    notes: [
      { at: [319, 174], heading: 'Under the canopy', lines: ['A single lamp draws a warm line', 'under the dark station roof.'] },
      { at: [775, 330], heading: 'Across the tracks', lines: ['Five lit windows pick out the', 'opposite platform in the dusk.'] },
    ],
    paper: 0x858aabff, inks: [0xf4c98eff, 0x858aabff, 0x4d5573ff, 0x202c42ff],
    cuts: [
      ...disc(806, 97, 40, 0xe9d8bfff),
      [0, 214, 1000, 186, 0x686e8dff], [559, 163, 75, 65, 0x686e8dff], [669, 185, 141, 53, 0x686e8dff],
      [0, 267, 1000, 118, 0x4d5573ff], [0, 352, 1000, 148, 0x38475fff],
      ...Array.from({ length: 5 }, (_, i): Cut => [589 + i * 78, 286, 52, 25, 0xf4c98eff]),
      [0, 77, 533, 35, 0x29364cff], [0, 112, 503, 16, 0x202c42ff],
      [226, 128, 202, 7, 0xf4c98eff], [127, 128, 33, 259, 0x202c42ff], [160, 128, 9, 259, 0x45506aff],
      [0, 384, 1000, 42, 0x77738aff], [0, 417, 1000, 9, 0xdeac7fff],
      [0, 426, 1000, 74, 0x202c42ff], [0, 475, 1000, 6, 0x48516bff],
    ],
  },
];
