// All boxes are in block-local coordinates [0,1] and use [x0,y0,z0,x1,y1,z1].
// They are deliberately simpler than vanilla block models: this is a construction
// preview, not a replacement block renderer.
const full = [0, 0, 0, 1, 1, 1];
const slabBottom = [0, 0, 0, 1, 0.5, 1];
const slabTop = [0, 0.5, 0, 1, 1, 1];
const thickness = 3 / 16;

function halfBoxes(facing, topY, bottomY) {
  if (facing === "north") return [0, bottomY, 0, 1, topY, 0.5];
  if (facing === "south") return [0, bottomY, 0.5, 1, topY, 1];
  if (facing === "west") return [0, bottomY, 0, 0.5, topY, 1];
  return [0.5, bottomY, 0, 1, topY, 1];
}

const DIRECTION_AXIS = Object.freeze({
  north: ["z", -1], south: ["z", 1], west: ["x", -1], east: ["x", 1]
});
const RIGHT_OF = Object.freeze({ north: "east", east: "south", south: "west", west: "north" });
const LEFT_OF = Object.freeze({ north: "west", west: "south", south: "east", east: "north" });
const OPPOSITE = Object.freeze({ north: "south", south: "north", east: "west", west: "east" });

function sideInterval(axis, sign) {
  const range = sign > 0 ? [0.5, 1] : [0, 0.5];
  return axis === "x" ? [range, [0, 1]] : [[0, 1], range];
}

function intersectSides(a, b) {
  return [
    [Math.max(a[0][0], b[0][0]), Math.min(a[0][1], b[0][1])],
    [Math.max(a[1][0], b[1][0]), Math.min(a[1][1], b[1][1])]
  ];
}

function sideBox(facing, topY, bottomY) {
  const [axis, sign] = DIRECTION_AXIS[facing];
  const range = sign > 0 ? [0.5, 1] : [0, 0.5];
  return axis === "x" ? [range[0], bottomY, 0, range[1], topY, 1] : [0, bottomY, range[0], 1, topY, range[1]];
}

function quarterBox(facing, lateral, topY, bottomY) {
  const [fa, fs] = DIRECTION_AXIS[facing];
  const [la, ls] = DIRECTION_AXIS[RIGHT_OF[facing] === lateral ? RIGHT_OF[facing] : lateral];
  const sides = intersectSides(sideInterval(fa, fs), sideInterval(la, ls));
  return [sides[0][0], bottomY, sides[1][0], sides[0][1], topY, sides[1][1]];
}

export function boxesForShape(shape) {
  const kind = shape && typeof shape.kind === "string" ? shape.kind : "cube";
  const facing = ["north", "south", "east", "west"].includes(shape?.facing) ? shape.facing : "north";
  switch (kind) {
    case "cube": return [full.slice()];
    case "slab": {
      if (typeof shape.height === "number" && shape.height > 0 && shape.height < 1) {
        if (shape.half === "top") return [[0, 1 - shape.height, 0, 1, 1, 1]];
        return [[0, 0, 0, 1, shape.height, 1]];
      }
      return [shape.half === "top" ? slabTop.slice() : slabBottom.slice()];
    }
    case "stairs": {
      const inverted = shape.half === "top";
      const bottomY = inverted ? 0 : 0.5, topY = inverted ? 0.5 : 1;
      const boxes = [inverted ? slabTop.slice() : slabBottom.slice()];
      const stairShape = typeof shape.shape === "string" ? shape.shape : "straight";
      if (stairShape === "outer_left" || stairShape === "outer_right") {
        boxes.push(quarterBox(facing, stairShape === "outer_left" ? LEFT_OF[facing] : RIGHT_OF[facing], topY, bottomY));
      } else if (stairShape === "inner_left" || stairShape === "inner_right") {
        // Inner corner: regular facing half plus the quarter on the opposite
        // (back) side and the requested lateral side.
        boxes.push(halfBoxes(facing, topY, bottomY));
        boxes.push(quarterBox(OPPOSITE[facing], stairShape === "inner_left" ? LEFT_OF[facing] : RIGHT_OF[facing], topY, bottomY));
      } else {
        boxes.push(halfBoxes(facing, topY, bottomY));
      }
      return boxes;
    }
    case "door": {
      const open = !!shape.open;
      let box;
      if (!open) {
        if (facing === "north") box = [0, 0, 0, 1, 1, thickness];
        else if (facing === "south") box = [0, 0, 1 - thickness, 1, 1, 1];
        else if (facing === "west") box = [0, 0, 0, thickness, 1, 1];
        else box = [1 - thickness, 0, 0, 1, 1, 1];
      } else {
        // Swing the plane by 90 degrees and move it to the hinge side. This is an
        // approximation that keeps open/closed and cardinal direction visible.
        const right = shape.hinge === "right";
        if (facing === "north") box = right ? [1 - thickness, 0, 0, 1, 1, 1] : [0, 0, 0, thickness, 1, 1];
        else if (facing === "south") box = right ? [0, 0, 0, thickness, 1, 1] : [1 - thickness, 0, 0, 1, 1, 1];
        else if (facing === "west") box = right ? [0, 0, 1 - thickness, 1, 1, 1] : [0, 0, 0, 1, 1, thickness];
        else box = right ? [0, 0, 0, 1, 1, thickness] : [0, 0, 1 - thickness, 1, 1, 1];
      }
      return [box];
    }
    case "trapdoor": {
      if (!shape.open) {
        return [shape.half === "top" ? [0, 1 - thickness, 0, 1, 1, 1] : [0, 0, 0, 1, thickness, 1]];
      }
      if (facing === "north") return [[0, 0, 0, 1, 1, thickness]];
      if (facing === "south") return [[0, 0, 1 - thickness, 1, 1, 1]];
      if (facing === "west") return [[0, 0, 0, thickness, 1, 1]];
      return [[1 - thickness, 0, 0, 1, 1, 1]];
    }
    case "pane": return [[7 / 16, 0, 0, 9 / 16, 1, 1], [0, 0, 7 / 16, 1, 1, 9 / 16]];
    case "chain": {
      // One continuous thin core keeps the chain connected through the whole
      // block. Four overlapping link sleeves alternate 90 degrees around it
      // (X-wide then Z-wide), giving a readable interlocked chain silhouette
      // without gaps. Supports axis x/y/z.
      const axis = ["x", "y", "z"].includes(shape.axis) ? shape.axis : "y";
      const r0 = 7 / 16, r1 = 9 / 16, w0 = 5 / 16, w1 = 11 / 16;
      let boxes;
      if (axis === "y") boxes = [[r0, 0, r0, r1, 1, r1]];
      else if (axis === "x") boxes = [[0, r0, r0, 1, r1, r1]];
      else boxes = [[r0, r0, 0, r1, r1, 1]];
      for (let i = 0; i < 4; i++) {
        const lo = i * 0.25 + 0.04, hi = (i + 1) * 0.25 - 0.04;
        const wide = i % 2 === 0;
        if (axis === "y") {
          // Even links protrude on X, odd links on Z; both fully contain the
          // core cross-section, making a continuous interlocked collar.
          boxes.push(wide ? [w0, lo, r0, w1, hi, r1] : [r0, lo, w0, r1, hi, w1]);
        } else if (axis === "x") {
          boxes.push(wide ? [lo, w0, r0, hi, w1, r1] : [lo, r0, w0, hi, r1, w1]);
        } else {
          boxes.push(wide ? [w0, r0, lo, w1, r1, hi] : [r0, w0, lo, r1, w1, hi]);
        }
      }
      return boxes;
    }
    case "rod": {
      const dir = ["up", "down", "north", "south", "east", "west"].includes(shape.facing) ? shape.facing : "up";
      const r0 = 7 / 16, r1 = 9 / 16, cap0 = 6 / 16, cap1 = 10 / 16;
      if (dir === "up") return [[r0, 0, r0, r1, 1, r1], [cap0, 0, cap0, cap1, 2 / 16, cap1]];
      if (dir === "down") return [[r0, 0, r0, r1, 1, r1], [cap0, 14 / 16, cap0, cap1, 1, cap1]];
      if (dir === "east") return [[0, r0, r0, 1, r1, r1], [14 / 16, cap0, cap0, 1, cap1, cap1]];
      if (dir === "west") return [[0, r0, r0, 1, r1, r1], [0, cap0, cap0, 2 / 16, cap1, cap1]];
      if (dir === "south") return [[r0, r0, 0, r1, r1, 1], [cap0, cap0, 14 / 16, cap1, cap1, 1]];
      return [[r0, r0, 0, r1, r1, 1], [cap0, cap0, 0, cap1, cap1, 2 / 16]];
    }
    case "lantern": {
      const hanging = shape.hanging === true;
      if (hanging) {
        return [[7 / 16, 13 / 16, 7 / 16, 9 / 16, 1, 9 / 16], [6 / 16, 8 / 16, 6 / 16, 10 / 16, 13 / 16, 10 / 16], [5 / 16, 0, 5 / 16, 11 / 16, 8 / 16, 11 / 16]];
      }
      return [[6 / 16, 8 / 16, 6 / 16, 10 / 16, 10 / 16, 10 / 16], [5 / 16, 0, 5 / 16, 11 / 16, 8 / 16, 11 / 16]];
    }
    case "portal": {
      const axis = shape.axis === "x" ? "x" : "z";
      // Nether portal is a very thin full-height pane perpendicular to its axis.
      return axis === "x" ? [[0, 0, 7 / 16, 1, 1, 9 / 16]] : [[7 / 16, 0, 0, 9 / 16, 1, 1]];
    }
    case "fence": return [[6 / 16, 0, 6 / 16, 10 / 16, 1, 10 / 16], [0, 6 / 16, 6 / 16, 1, 10 / 16, 10 / 16]];
    case "wall": return [[4 / 16, 0, 4 / 16, 12 / 16, 1, 12 / 16]];
    case "carpet": return [[0, 0, 0, 1, 1 / 16, 1]];
    case "pressure_plate": return [[1 / 16, 0, 1 / 16, 15 / 16, 1 / 16, 15 / 16]];
    case "button": return [[5 / 16, 6 / 16, 0, 11 / 16, 10 / 16, 2 / 16]];
    case "torch": {
      if (shape.wall === true || shape.facing && shape.facing !== "up") {
        // Approximate a wall torch: move the short post toward the supporting wall.
        if (facing === "north") return [[7 / 16, 4 / 16, 10 / 16, 9 / 16, 14 / 16, 1]];
        if (facing === "south") return [[7 / 16, 4 / 16, 0, 9 / 16, 14 / 16, 6 / 16]];
        if (facing === "west") return [[10 / 16, 4 / 16, 7 / 16, 1, 14 / 16, 9 / 16]];
        return [[0, 4 / 16, 7 / 16, 6 / 16, 14 / 16, 9 / 16]];
      }
      return [[7 / 16, 0, 7 / 16, 9 / 16, 10 / 16, 9 / 16]];
    }
    case "sign": return [[7 / 16, 0, 7 / 16, 9 / 16, 1, 9 / 16]];
    default: return [full.slice()];
  }
}

export function shapeIsApproximate(shape) {
  return !shape || shape.kind !== "cube";
}
